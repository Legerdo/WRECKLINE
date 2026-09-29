import { M, MATERIALS, brittleClass, type MaterialDef } from '../data/materials';
import {
  LOCOS, ballastStats, bumperStats, carMass, cryoStats, magnetStats, relayStats, rocketStats,
  teslaStats, tankerStats, tntStats, type CarKind,
} from '../data/trains';
import type { StageDef } from '../data/stageTypes';
import { Builder } from './builder';
import { RNG } from './rng';
import type { Cause, RunInput, RunResult, SimEvent } from './types';

// ---------------------------------------------------------------------------
// 상수 (단위: 칸, 초)
// ---------------------------------------------------------------------------
export const TICK_HZ = 60;
export const DT = 1 / TICK_HZ;
const G = 55;
const ES = 16; // 운동에너지 → 체력 단위 환산
const FRICTION = 5;
export const LOCO_LEN = 3;
export const CAR_LEN = 2.5;
export const GAP = 0.3;
export const HALF_H = 0.75;
const HEAD = 1.2;
export const START_X = -7;
const WIND_TICKS = 16;
const MAX_TICKS = TICK_HZ * 48;
/** 구조물 오른쪽 끝에 있는 종점 완충벽까지의 거리 (0 = 마지막 열 바로 뒤) */
export const CLIFF_GAP = 0;

export const F_FROZEN = 1;
export const F_FILM = 2;
export const F_BURN = 4;
export const F_OVERLOAD = 8;

const CLIFF = -2;
const GROUND = -3;

export type Phase = 'wind' | 'approach' | 'drill' | 'sequence' | 'done';

export interface SimCar {
  ci: number;
  kind: CarKind;
  level: number;
  mass: number;
  attached: boolean;
  off: number;
  targetOff: number;
  fired: number;
}

export interface Driller {
  id: number;
  kind: 'loco' | 'rocket' | 'weight' | 'drill';
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
  pen: number;
  budget: number;
  alive: boolean;
  stopped: boolean;
  hw: number;
  hh: number;
  r: number;
  power: number;
  life: number;
  face: number;
  lastRow: number;
  ricochet: number;
  carKind?: CarKind;
}

export interface Chunk {
  id: number;
  cols: number[];
  rows: number[];
  mats: number[];
  hps: number[];
  flg: number[];
  vis: number[];
  dy: number;
  vy: number;
  land: number;
  landVer: number;
  landings: number;
  size: number;
}

type Job =
  | { k: 'blast'; x: number; y: number; r: number; p: number; kind: BlastKind; depth: number }
  | { k: 'dmg'; i: number; d: number; cause: Cause; depth: number }
  | { k: 'ignite'; i: number; depth: number }
  | { k: 'overload'; i: number; x: number; y: number; depth: number }
  | { k: 'arc'; id: number; x: number; y: number; p: number; jumps: number; range: number; surge: number; depth: number }
  | { k: 'trigger'; car: number; round: number }
  | { k: 'reignite' }
  | { k: 'melt'; x: number; y: number; r0: number; r1: number };

type BlastKind = 'tnt' | 'fuel' | 'core' | 'shock' | 'rocket' | 'tanker' | 'overload' | 'meltdown' | 'bounce' | 'weight';

/** 스테이지 정의로 초기 그리드를 만든다 */
export function buildStageGrid(stage: StageDef): Uint8Array {
  const b = new Builder(stage.W, stage.H);
  stage.build(b);
  return b.mat;
}

export class Sim {
  readonly stage: StageDef;
  readonly input: RunInput;
  readonly W: number;
  readonly H: number;
  readonly N: number;
  readonly mat: Uint8Array;
  readonly hp: Float32Array;
  readonly flags: Uint8Array;
  readonly burnT: Uint8Array;
  readonly vis: Uint8Array;
  private baseLoad: Float32Array;

  tick = 0;
  phase: Phase = 'wind';
  events: SimEvent[] = [];
  gridVersion = 0;
  private dirty = true;
  private loadTimer = 0;
  private overloaded: number[] = [];
  private rng: RNG;

  readonly railY: number; // 선로 윗면(위에서부터 칸)
  loco: Driller;
  cars: SimCar[] = [];
  projectiles: Driller[] = [];
  chunks: Chunk[] = [];
  private nextId = 1;

  // 경로 (기관차 앞머리 궤적)
  px: number[] = [];
  py: number[] = [];
  ps: number[] = [];
  sLoco = 0;

  // 고철 조각
  pkX: number[] = [];
  pkY: number[] = [];
  pkVy: number[] = [];
  pkV: number[] = [];
  pkState: number[] = []; // 0 낙하, 1 정지, 2 회수됨

  private jobs = new Map<number, Job[]>();
  private jobCount = 0;
  burning: number[] = [];
  private arcVisited = new Map<number, Set<number>>();

  // 진행 상태
  round = 1;
  firstContact = false;
  redline = false;
  redlineUsed = false;
  gauge = 0;
  readonly threshold: number;
  private idle = 0;
  private drive = 0;
  private driveSpeed = 0;
  private bounceCount = 0;
  private lastIgniteEvt = -99;

  // 통계
  total = 0;
  destroyed = 0;
  coreLeft = 0;
  heartLeft = 0;
  coreDestroyed = false;
  heartDestroyed = false;
  rareFound = false;
  chainMax = 0;
  reactions = 0;
  collectedCars = 0;
  collectedDrones = 0;
  private reactionMark = 0;

  // 파생 수치
  readonly v0: number;
  private readonly chip: Set<string>;
  private readonly blastBonus: number;
  private readonly bumperR: number;
  private readonly bumperP: number;

  constructor(stage: StageDef, input: RunInput) {
    this.stage = stage;
    this.input = input;
    this.W = stage.W;
    this.H = stage.H;
    this.N = this.W * this.H;
    this.rng = new RNG(input.seed);
    this.mat = new Uint8Array(this.N);
    this.hp = new Float32Array(this.N);
    this.flags = new Uint8Array(this.N);
    this.burnT = new Uint8Array(this.N);
    this.vis = new Uint8Array(this.N);
    this.baseLoad = new Float32Array(this.N);

    if (input.grid) {
      for (let i = 0; i < this.N; i++) {
        this.mat[i] = input.grid.mat[i] ?? 0;
        this.hp[i] = input.grid.hp[i] ?? MATERIALS[this.mat[i]].hp;
      }
    } else {
      const g = buildStageGrid(stage);
      for (let i = 0; i < this.N; i++) {
        this.mat[i] = g[i];
        this.hp[i] = MATERIALS[g[i]].hp;
      }
    }
    if (input.rareCell >= 0 && input.rareCell < this.N && this.mat[input.rareCell] !== M.EMPTY && this.mat[input.rareCell] !== M.CORE && this.mat[input.rareCell] !== M.HEART) {
      this.mat[input.rareCell] = M.RARE;
      this.hp[input.rareCell] = MATERIALS[M.RARE].hp;
    }
    let heartSum = 0;
    for (let i = 0; i < this.N; i++) {
      this.vis[i] = ((i * 2654435761) >>> 28) & 3;
      const m = this.mat[i];
      if (m !== M.EMPTY && !MATERIALS[m].indestructible) this.total++;
      if (m === M.CORE) this.coreLeft++;
      if (m === M.HEART) {
        this.heartLeft++;
        heartSum += this.hp[i];
      }
    }
    // 코어는 셀들이 체력 하나를 공유한다
    this.corePool = this.coreLeft > 0 ? stage.coreHp ?? this.coreLeft * MATERIALS[M.CORE].hp : 0;
    this.heartPool = heartSum;
    this.corePool0 = this.corePool;
    this.coreCarry = Math.max(0, Math.min(0.9, input.coreCarry ?? 0));
    this.corePool *= 1 - this.coreCarry;
    this.coreCrack = Math.ceil((1 - this.coreCarry) * 10);
    // 지속 구조물은 원래 심장 전체 체력(4x4)을 기준으로 비율을 계산한다
    this.heartPool0 = this.heartLeft > 0 ? Math.max(heartSum, 16 * MATERIALS[M.HEART].hp) : 0;

    const t = input.train;
    this.chip = new Set(t.chips);
    this.blastBonus = this.chip.has('blastcore') ? 0.8 : 0;
    let thr = this.stage.redline ?? 1e9;
    thr *= 1 - 0.1 * t.redlineLevel;
    if (this.stage.persistent) thr *= 0.8;
    // 이번 출발에서 REDLINE을 보장하지 않도록: 과열은 게이지로만 판단
    if (this.chip.has('redboiler')) thr *= 0.7;
    this.threshold = Math.max(40, thr);

    const locoDef = LOCOS[t.loco];
    this.v0 = (26 + 1.6 * t.engineLevel) * (this.chip.has('turbo') ? 1.18 : 1);

    let bumperLv = 0;
    let ric = locoDef.ricochet;
    t.cars.forEach((c, ci) => {
      this.cars.push({ ci, kind: c.kind, level: c.level, mass: carMass(c.kind, c.level), attached: true, off: 0, targetOff: 0, fired: 0 });
      if (c.kind === 'bumper') {
        ric += bumperStats(c.level).ricochet;
        bumperLv = Math.max(bumperLv, c.level);
      }
    });
    this.bumperR = bumperLv ? bumperStats(bumperLv).r : 1.2;
    this.bumperP = (bumperLv ? bumperStats(bumperLv).power : 4) * locoDef.bounceShockMult;

    const entryY = stage.entries[Math.max(0, Math.min(stage.entries.length - 1, input.entry))];
    this.railY = this.H - entryY;
    const y0 = this.railY - HALF_H;
    this.loco = {
      id: this.nextId++, kind: 'loco', x: START_X, y: y0, vx: 0, vy: 0,
      mass: locoDef.mass, pen: locoDef.pen, budget: 0, alive: true, stopped: true,
      hw: HEAD / 2, hh: HALF_H, r: 0, power: 0, life: 0, face: 1, lastRow: -1, ricochet: ric,
    };
    this.layoutCars(false);
    for (const c of this.cars) c.off = c.targetOff;
    // 초기 경로: 왼쪽 먼 곳에서 출발점까지 직선
    this.addPathPoint(START_X - 60, y0, true);
    this.addPathPoint(START_X, y0, true);

    this.computeBaseLoad();
    this.dirty = true;
  }

  corePool = 0;
  corePool0 = 0;
  coreCarry = 0;
  heartPool = 0;
  heartPool0 = 0;
  private coreCrack = 10;
  private heartCrack = 10;

  // -------------------------------------------------------------------------
  // 공개 API
  // -------------------------------------------------------------------------
  get done(): boolean {
    return this.phase === 'done';
  }

  trainMass(): number {
    let m = this.loco.mass;
    for (const c of this.cars) if (c.attached) m += c.mass;
    return m;
  }

  step(): void {
    if (this.phase === 'done') return;
    this.tick++;
    const list = this.jobs.get(this.tick);
    if (list) {
      this.jobs.delete(this.tick);
      for (let k = 0; k < list.length; k++) {
        this.jobCount--;
        this.runJob(list[k]);
      }
    }
    this.updateLoco();
    this.updateCars();
    for (const p of this.projectiles) if (p.alive) this.updateProjectile(p);
    if (this.projectiles.length > 24) this.projectiles = this.projectiles.filter((p) => p.alive);
    this.updateFire();
    this.updateStructure();
    this.updateChunks();
    this.updatePickups();
    this.checkRedline();
    this.checkEnd();
  }

  /** 헤드리스로 끝까지 진행 */
  runToEnd(): RunResult {
    while (!this.done) {
      this.step();
      this.events.length = 0;
    }
    return this.result();
  }

  /** 남은 코어(최종은 심장) 내구도 비율 */
  coreRatio(): number {
    if (this.heartPool0 > 0) return Math.max(0, this.heartPool / this.heartPool0);
    if (this.corePool0 > 0) return Math.max(0, this.corePool / this.corePool0);
    return 0;
  }

  result(): RunResult {
    const pct = this.total > 0 ? this.destroyed / this.total : 0;
    const scrap = Math.round(this.collectedCars + this.collectedDrones);
    const res: RunResult = {
      scrap,
      collectedByCars: Math.round(this.collectedCars),
      collectedByDrones: Math.round(this.collectedDrones),
      destroyed: this.destroyed,
      total: this.total,
      pct,
      coreDestroyed: this.coreDestroyed,
      heartDestroyed: this.heartDestroyed,
      rareFound: this.rareFound,
      perfect: pct >= 0.9,
      chainMax: this.chainMax,
      reactions: Math.floor(this.reactions),
      redline: this.redlineUsed,
      ticks: this.tick,
      coreLeft: this.coreRatio(),
      gaugeRatio: this.gauge / this.threshold,
      gauge: this.gauge,
      showScore: Math.floor(this.reactions) * 2 + this.destroyed * 0.3 + (this.redlineUsed ? 60 : 0) + (this.coreDestroyed ? 40 : 0),
    };
    if (this.stage.persistent) {
      // 심장 셀마다 공유 체력을 균등 분배해 저장
      let hc = 0;
      for (let i = 0; i < this.N; i++) if (this.mat[i] === M.HEART) hc++;
      if (hc > 0) for (let i = 0; i < this.N; i++) if (this.mat[i] === M.HEART) this.hp[i] = Math.max(1, this.heartPool / hc);
      res.finalMat = Array.from(this.mat);
      res.finalHp = Array.from(this.hp, (v) => Math.round(v * 10) / 10);
    }
    return res;
  }

  /** 좌표 → 셀 인덱스 (범위 밖이면 -1) */
  cellAt(x: number, y: number): number {
    const c = Math.floor(x);
    const r = Math.floor(y);
    if (c < 0 || r < 0 || c >= this.W || r >= this.H) return -1;
    return r * this.W + c;
  }

  /** 경로상 거리 s의 좌표 */
  pathPoint(s: number): [number, number] {
    const ps = this.ps;
    const n = ps.length;
    if (s <= ps[0]) return [this.px[0] - (ps[0] - s), this.py[0]];
    if (s >= ps[n - 1]) return [this.px[n - 1], this.py[n - 1]];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ps[mid] <= s) lo = mid;
      else hi = mid;
    }
    const t = (s - ps[lo]) / Math.max(1e-6, ps[hi] - ps[lo]);
    return [this.px[lo] + (this.px[hi] - this.px[lo]) * t, this.py[lo] + (this.py[hi] - this.py[lo]) * t];
  }

  /** 객차 자세: 앞점, 뒷점, 중심 */
  carPose(c: SimCar): { fx: number; fy: number; rx: number; ry: number; cx: number; cy: number } {
    const s = this.sLoco - c.off;
    const [fx, fy] = this.pathPoint(s);
    const [rx, ry] = this.pathPoint(s - CAR_LEN);
    return { fx, fy, rx, ry, cx: (fx + rx) / 2, cy: (fy + ry) / 2 };
  }

  locoPose(): { fx: number; fy: number; rx: number; ry: number } {
    const [rx, ry] = this.pathPoint(this.sLoco - LOCO_LEN);
    return { fx: this.loco.x, fy: this.loco.y, rx, ry };
  }

  // -------------------------------------------------------------------------
  // 기관차
  // -------------------------------------------------------------------------
  private addPathPoint(x: number, y: number, force = false): void {
    const n = this.px.length;
    if (n > 0) {
      const dx = x - this.px[n - 1];
      const dy = y - this.py[n - 1];
      const d = Math.hypot(dx, dy);
      if (!force && d < 0.08) return;
      this.px.push(x);
      this.py.push(y);
      this.ps.push(this.ps[n - 1] + d);
    } else {
      this.px.push(x);
      this.py.push(y);
      this.ps.push(0);
    }
    this.sLoco = this.ps[this.ps.length - 1];
  }

  private layoutCars(compress: boolean): void {
    let off = LOCO_LEN + GAP;
    const gap = compress ? 0.06 : GAP;
    for (const c of this.cars) {
      if (!c.attached) continue;
      c.targetOff = off;
      off += CAR_LEN + gap;
    }
  }

  private onRail(L: Driller): boolean {
    return L.x - LOCO_LEN < 0.2 && Math.abs(L.y + HALF_H - this.railY) < 0.05;
  }

  private headX(L: Driller, x: number): [number, number] {
    return L.face >= 0 ? [x - HEAD, x] : [x, x + HEAD];
  }

  private supported(L: Driller): boolean {
    if (this.onRail(L)) return true;
    const bottom = L.y + HALF_H;
    if (bottom >= this.H - 0.01) return true;
    const r = Math.floor(bottom + 0.05);
    if (r < 0 || r >= this.H) return false;
    const [x0, x1] = this.headX(L, L.x);
    const c0 = Math.floor(x0 + 0.02);
    const c1 = Math.floor(x1 - 0.02);
    for (let c = c0; c <= c1; c++) {
      if (c < 0 || c >= this.W) continue;
      if (this.mat[r * this.W + c] !== M.EMPTY) return true;
    }
    return false;
  }

  private springBelow(L: Driller): number {
    const r = Math.floor(L.y + HALF_H + 0.05);
    if (r < 0 || r >= this.H) return -1;
    const [x0, x1] = this.headX(L, L.x);
    for (let c = Math.floor(x0 + 0.02); c <= Math.floor(x1 - 0.02); c++) {
      if (c < 0 || c >= this.W) continue;
      const i = r * this.W + c;
      if (MATERIALS[this.mat[i]].spring) return i;
    }
    return -1;
  }

  private energyX(d: Driller): number {
    return (0.5 * this.trainMassFor(d) * d.vx * d.vx) / ES;
  }
  private energyY(d: Driller): number {
    return (0.5 * this.trainMassFor(d) * d.vy * d.vy) / ES;
  }
  private trainMassFor(d: Driller): number {
    return d.kind === 'loco' ? this.trainMass() : d.mass;
  }
  private velFromE(d: Driller, E: number): number {
    return Math.sqrt(Math.max(0, (2 * E * ES) / this.trainMassFor(d)));
  }
  private locoPen(): number {
    return this.loco.pen + (this.redline ? 0.15 : 0);
  }

  private updateLoco(): void {
    const L = this.loco;
    if (this.phase === 'wind') {
      if (this.tick === 1) this.events.push({ t: 'launch' });
      if (this.tick >= WIND_TICKS) {
        this.phase = 'approach';
        L.stopped = false;
        this.drive = 1;
        this.driveSpeed = this.v0;
        this.events.push({ t: 'depart' });
      } else return;
    }
    if (L.stopped) {
      // 밑이 무너지면 다시 떨어진다
      if (this.phase === 'sequence' && this.tick % 3 === 0 && !this.supported(L)) {
        L.stopped = false;
        this.drive = 0;
      } else return;
    }

    // 구동
    if (this.drive > 0) {
      const acc = (this.driveSpeed * this.driveSpeed) / (2 * 6.2);
      const sp = Math.abs(L.vx);
      if (sp < this.driveSpeed) L.vx = L.face * Math.min(this.driveSpeed, sp + acc * DT);
      if (this.phase === 'approach') {
        if (L.x >= 0) this.drive = 0;
      } else this.drive--;
    }
    if (this.phase === 'approach' && L.x >= 0.5) this.phase = 'drill';

    if (this.charge > 0) {
      // REDLINE 돌격: 속도 유지, 중력 무시
      this.charge--;
      const sp = Math.hypot(L.vx, L.vy);
      const want = this.v0 * 1.2;
      if (sp > 0.5 && sp < want) {
        L.vx *= want / sp;
        L.vy *= want / sp;
      }
      const n = Math.max(1, Math.ceil((Math.max(sp, want) * DT) / 0.2));
      const hadX = L.vx !== 0;
      for (let k = 0; k < n && !L.stopped; k++) {
        if (L.vx !== 0) this.locoStepX(L, L.x + (L.vx * DT) / n);
        if (L.vy !== 0) this.locoStepY(L, L.y + (L.vy * DT) / n);
      }
      if (L.vx !== 0) L.face = Math.sign(L.vx);
      this.addPathPoint(L.x, L.y);
      // 앞이 막히면 돌격 종료 (위로 솟구쳐 나가지 않게)
      if (Math.hypot(L.vx, L.vy) < 1 || (hadX && L.vx === 0) || L.y < 0.5) {
        this.charge = 0;
        if (L.vy < 0) L.vy = 0;
      }
      return;
    }
    const sup = this.supported(L);
    if (sup && L.vy >= 0 && this.phase !== 'approach') {
      const sc = this.springBelow(L);
      if (sc >= 0) {
        L.vy = -34;
        L.vx = L.face * Math.max(Math.abs(L.vx), 10);
        this.damageCell(sc, 1, 'train', 0);
        this.events.push({ t: 'spring', x: (sc % this.W) + 0.5, y: Math.floor(sc / this.W) });
        this.gauge += 3;
      }
    }
    if (sup && L.vy >= 0) {
      L.vy = 0;
      if (this.drive <= 0 && this.phase !== 'approach') {
        const sp = Math.abs(L.vx);
        const nsp = Math.max(0, sp - FRICTION * DT);
        L.vx = Math.sign(L.vx) * nsp;
      }
    } else {
      L.vy = Math.min(70, L.vy + G * DT);
    }

    const dist = Math.hypot(L.vx, L.vy) * DT;
    const n = Math.max(1, Math.ceil(dist / 0.2));
    for (let k = 0; k < n && !L.stopped; k++) {
      if (L.vx !== 0) this.locoStepX(L, L.x + (L.vx * DT) / n);
      if (L.vy !== 0) this.locoStepY(L, L.y + (L.vy * DT) / n);
      if (this.chip.has('frosthead') && this.phase !== 'approach' && (this.tick + k) % 2 === 0) this.frostHead(L);
    }
    if (L.vx !== 0) L.face = Math.sign(L.vx);
    this.addPathPoint(L.x, L.y);

    // 왼쪽 선로로 되밀려 나가면 정지
    if (L.x < -1.5 && L.vx < 0) {
      L.vx = 0;
    }
    // 안전장치: 완충벽 너머로 나가지 않는다
    const maxX = this.W + CLIFF_GAP - (L.face >= 0 ? 0.001 : HEAD);
    if (L.x > maxX) {
      L.x = maxX;
      if (L.vx > 0) L.vx = 0;
    }
    if (L.y > this.H - HALF_H) L.y = this.H - HALF_H;
    if (L.y < -12) L.y = -12;

    const sup2 = this.supported(L);
    if (this.phase !== 'approach' && sup2 && Math.abs(L.vx) < 1.2 && Math.abs(L.vy) < 0.5 && this.drive <= 0) {
      this.stopLoco();
    }
  }

  private solidInBox(x0: number, x1: number, y0: number, y1: number, out: number[]): number[] {
    out.length = 0;
    const c0 = Math.floor(x0);
    const c1 = Math.floor(x1 - 1e-6);
    const r0 = Math.floor(y0);
    const r1 = Math.floor(y1 - 1e-6);
    for (let r = r0; r <= r1; r++) {
      if (r >= this.H) {
        out.push(GROUND);
        continue;
      }
      if (r < 0) continue;
      for (let c = c0; c <= c1; c++) {
        if (c >= this.W + CLIFF_GAP) {
          out.push(CLIFF);
          continue;
        }
        if (c < 0 || c >= this.W) continue;
        const i = r * this.W + c;
        if (this.mat[i] !== M.EMPTY) out.push(i);
      }
    }
    return out;
  }

  private tmpCells: number[] = [];

  private locoStepX(L: Driller, nx: number): void {
    const dir = Math.sign(nx - L.x) || L.face;
    const [x0, x1] = dir >= 0 ? [nx - HEAD, nx] : [nx, nx + HEAD];
    const cells = this.solidInBox(x0, x1, L.y - HALF_H + 0.03, L.y + HALF_H - 0.03, this.tmpCells).slice();
    if (cells.length === 0) {
      L.x = nx;
      return;
    }
    cells.sort((a, b) => this.cellOrderX(a, dir) - this.cellOrderX(b, dir));
    if (!this.firstContact) this.doFirstContact(L, cells[0]);
    if (L.stopped) return;
    for (const c of cells) {
      if (c === CLIFF || c === GROUND) {
        this.locoBlockedX(L, c, 0);
        return;
      }
      if (this.mat[c] === M.EMPTY) continue;
      const def = MATERIALS[this.mat[c]];
      if (def.indestructible) {
        this.locoBlockedX(L, c, 0);
        return;
      }
      if (def.bounce || def.spring) {
        this.rubberBounceX(L, c);
        return;
      }
      const pen = this.locoPen();
      const cost = this.effHp(c, 'train') * (1 - pen);
      let E = this.energyX(L);
      if (E > cost) {
        this.destroyCell(c, 'train', 0, dir, 0);
        E -= cost;
        L.vx = dir * this.velFromE(L, E);
      } else {
        this.damageCell(c, E / Math.max(0.3, 1 - pen), 'train', 0);
        this.locoBlockedX(L, c, E);
        return;
      }
    }
    L.x = nx;
  }

  private cellOrderX(c: number, dir: number): number {
    if (c < 0) return 1e6;
    const col = c % this.W;
    return dir >= 0 ? col : -col;
  }

  private locoBlockedX(L: Driller, c: number, _E: number): void {
    const sp = Math.abs(L.vx);
    if (L.ricochet > 0 && sp > 4) {
      L.ricochet--;
      this.bounceCount++;
      const up = this.bounceCount % 3 !== 0;
      L.vx = -Math.sign(L.vx) * sp * 0.5;
      L.vy = up ? -sp * 0.8 : sp * 0.35;
      const [cx, cy] = this.cellCenter(c, L.x + L.face * 0.5, L.y);
      this.events.push({ t: 'bounce', x: cx, y: cy });
      this.blast(cx, cy, this.bumperR, this.bumperP, 'bounce', 1);
      return;
    }
    L.vx = 0;
  }

  private rubberBounceX(L: Driller, c: number): void {
    const sp = Math.abs(L.vx);
    L.vx = -Math.sign(L.vx) * sp * 0.86;
    L.vy = Math.min(L.vy, -sp * 0.28);
    this.damageCell(c, 2, 'train', 0);
    const [cx, cy] = this.cellCenter(c, L.x, L.y);
    this.events.push({ t: 'bounce', x: cx, y: cy });
    this.bounceCount++;
    this.gauge += 2;
    this.blast(cx, cy, this.bumperR * 0.8, this.bumperP * 0.7, 'bounce', 1);
    // 뒤로 크게 튕겨 선로 밖으로 나가지 않게: 입구 근처에서는 위로 튕긴다
    if (L.x < 4 && L.vx < 0) {
      L.vx = Math.abs(L.vx) * 0.3;
      L.vy = -sp * 0.7;
    }
  }

  private locoStepY(L: Driller, ny: number): void {
    const dir = Math.sign(ny - L.y);
    const [hx0, hx1] = this.headX(L, L.x);
    const cells = this.solidInBox(hx0 + 0.03, hx1 - 0.03, ny - HALF_H, ny + HALF_H, this.tmpCells).filter((c) => c !== CLIFF);
    // 선로 위에 있을 때 선로가 바닥 역할
    if (dir > 0 && this.onRailAt(L, ny)) {
      L.y = this.railY - HALF_H;
      L.vy = 0;
      return;
    }
    if (cells.length === 0) {
      L.y = ny;
      return;
    }
    const rowOf = (c: number) => (c === GROUND ? this.H : c === CLIFF ? 1e6 : Math.floor(c / this.W));
    cells.sort((a, b) => (dir > 0 ? rowOf(a) - rowOf(b) : rowOf(b) - rowOf(a)));
    if (!this.firstContact && dir < 0) this.doFirstContact(L, cells[0]);
    let E = this.energyY(L);
    const pen = this.locoPen();
    for (const c of cells) {
      if (c === GROUND || c === CLIFF || (c >= 0 && MATERIALS[this.mat[c]].indestructible)) {
        this.landLoco(L, c === GROUND ? this.H : rowOf(c), dir);
        return;
      }
      if (this.mat[c] === M.EMPTY) continue;
      const def = MATERIALS[this.mat[c]];
      if (dir > 0 && def.spring) {
        L.vy = -34;
        L.vx = L.face * Math.max(Math.abs(L.vx), 10);
        this.damageCell(c, 1, 'train', 0);
        const [cx, cy] = this.cellCenter(c, L.x, L.y);
        this.events.push({ t: 'spring', x: cx, y: cy });
        this.gauge += 3;
        return;
      }
      if (def.bounce) {
        if (Math.abs(L.vy) > 7) {
          L.vy = -L.vy * 0.72;
          const [cx, cy] = this.cellCenter(c, L.x, L.y);
          this.events.push({ t: 'bounce', x: cx, y: cy });
          this.damageCell(c, 2, 'train', 0);
          return;
        }
        this.landLoco(L, rowOf(c), dir);
        return;
      }
      const cost = this.effHp(c, 'train') * (1 - pen) * (dir > 0 ? 1.4 : 1);
      if (Math.abs(L.vy) > 11 && E > cost) {
        this.destroyCell(c, 'train', 0, 0, dir);
        E -= cost;
        L.vy = dir * this.velFromE(L, E);
      } else {
        if (Math.abs(L.vy) > 6) this.damageCell(c, E * 0.8, 'impact', 0);
        this.landLoco(L, rowOf(c), dir);
        return;
      }
    }
    L.y = ny;
  }

  private onRailAt(L: Driller, ny: number): boolean {
    return L.x - LOCO_LEN < 0.2 && ny + HALF_H >= this.railY && L.y + HALF_H <= this.railY + 0.01;
  }

  private landLoco(L: Driller, row: number, dir: number): void {
    if (dir > 0) {
      const sp = L.vy;
      L.y = row - HALF_H;
      L.vy = 0;
      if (sp > 9) {
        this.events.push({ t: 'chunkLand', id: 0, x: L.x - 0.6, y: row, size: 6, speed: sp });
        this.gauge += 2;
      }
    } else {
      L.y = row + 1 + HALF_H;
      L.vy = 0;
    }
  }

  private doFirstContact(L: Driller, c: number): void {
    this.firstContact = true;
    if (this.phase === 'approach') this.phase = 'drill';
    this.drive = 0;
    const def = LOCOS[this.input.train.loco];
    void c;
    this.events.push({ t: 'firstContact', x: L.x, y: L.y, power: this.energyX(L) });
    if (def.shock.r > 0) {
      this.blast(L.x + 0.6, L.y, def.shock.r, def.shock.power, 'shock', 0);
      if (def.shock.energyLoss > 0) L.vx *= Math.sqrt(1 - def.shock.energyLoss);
    }
    // 로켓 분리
    for (const car of this.cars) {
      if (car.attached && car.kind === 'rocket') this.detachRocket(car);
    }
    // 충돌 신관: 첫 객차 즉시 발동
    if (this.chip.has('fuse')) {
      const order = this.triggerOrder();
      if (order.length > 0) this.schedule(3, { k: 'trigger', car: order[0].ci, round: this.round });
    }
    if (this.chip.has('leap')) {
      L.vy = -Math.abs(L.vx) * 0.62;
    }
  }

  private stopLoco(): void {
    const L = this.loco;
    L.stopped = true;
    L.vx = 0;
    L.vy = 0;
    if (this.phase === 'approach' || this.phase === 'drill') this.phase = 'sequence';
    this.events.push({ t: 'stop', x: L.x, y: L.y });
    this.layoutCars(true);
    const order = this.triggerOrder().filter((c) => c.fired < this.round);
    const base = this.redline ? 0.7 : 1;
    const stepT = Math.max(4, Math.round((13 - order.length) * base));
    order.forEach((c, k) => this.schedule(Math.round(14 * base) + k * stepT, { k: 'trigger', car: c.ci, round: this.round }));
  }

  private triggerOrder(): SimCar[] {
    const list = this.cars.filter((c) => c.attached);
    if (this.chip.has('reverse')) list.reverse();
    return list;
  }

  private frostHead(L: Driller): void {
    const [x0, x1] = this.headX(L, L.x);
    const c0 = Math.floor(x0 - 1);
    const c1 = Math.floor(x1 + 1);
    const r0 = Math.floor(L.y - HALF_H - 1);
    const r1 = Math.floor(L.y + HALF_H + 1);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        if (c < 0 || r < 0 || c >= this.W || r >= this.H) continue;
        const i = r * this.W + c;
        if (this.mat[i] !== M.EMPTY && !MATERIALS[this.mat[i]].indestructible) this.flags[i] |= F_FROZEN;
      }
  }

  // -------------------------------------------------------------------------
  // 객차
  // -------------------------------------------------------------------------
  private updateCars(): void {
    for (const c of this.cars) {
      if (!c.attached) continue;
      c.off += (c.targetOff - c.off) * 0.25;
    }
    const moving = !this.loco.stopped && this.phase !== 'wind';
    if (!moving && this.tick % 4 !== 0) return;
    const magcoil = this.chip.has('magcoil');
    for (const c of this.cars) {
      if (!c.attached) continue;
      if (c.kind === 'tanker' && moving && this.tick % 2 === 0 && this.firstContact) {
        const p = this.carPose(c);
        this.markFilm(p.cx, p.cy, 0.9);
      }
      let rad = 0;
      let bonus = 1;
      if (c.kind === 'magnet') {
        const st = magnetStats(c.level);
        rad = st.passive * (magcoil ? 1.5 : 1);
        bonus = st.bonus;
      } else if (magcoil) {
        rad = 1.8;
      }
      if (rad > 0 && this.tick % 2 === 0) {
        const p = this.carPose(c);
        this.collectAround(p.cx, p.cy, rad, bonus, c.ci);
      }
    }
  }

  private detachRocket(car: SimCar): void {
    const p = this.carPose(car);
    const st = rocketStats(car.level);
    car.attached = false;
    car.fired = 99;
    this.layoutCars(false);
    const face = this.loco.face;
    this.spawnProjectile('rocket', p.cx, p.cy - 0.3, face * Math.cos(0.62) * 30, -Math.sin(0.62) * 30, st.energy, st.r, st.power, 'rocket');
    this.events.push({ t: 'detach', car: car.ci, kind: car.kind });
    this.reactions += 1;
  }

  private runTrigger(ci: number, round: number): void {
    const c = this.cars[ci];
    if (!c || c.fired >= round || !c.attached) return;
    c.fired = round;
    const p = this.carPose(c);
    const mult = this.redline ? 1.5 : 1;
    this.reactions += 1;
    if (c.kind === 'relay') {
      const rm = relayStats(c.level).mult;
      if (ci === 0) {
        this.events.push({ t: 'carTrigger', car: ci, kind: c.kind, x: p.cx, y: p.cy, round, copied: 'loco' });
        this.locoAbility(p.cx, p.cy, rm * mult);
      } else {
        const front = this.cars[ci - 1];
        this.events.push({ t: 'carTrigger', car: ci, kind: c.kind, x: p.cx, y: p.cy, round, copied: front.kind });
        if (front.kind === 'relay') {
          // 연결기 연쇄: 더 앞 칸을 찾아 복제
          let k = ci - 1;
          while (k >= 0 && this.cars[k].kind === 'relay') k--;
          if (k < 0) this.locoAbility(p.cx, p.cy, rm * rm * mult);
          else this.ability(this.cars[k].kind, this.cars[k].level, p.cx, p.cy, rm * rm * mult, ci);
        } else {
          this.ability(front.kind, front.level, p.cx, p.cy, rm * mult, ci);
        }
      }
      return;
    }
    this.events.push({ t: 'carTrigger', car: ci, kind: c.kind, x: p.cx, y: p.cy, round });
    this.ability(c.kind, c.level, p.cx, p.cy, mult, ci);
  }

  private locoAbility(x: number, y: number, mult: number): void {
    const def = LOCOS[this.input.train.loco];
    if (def.shock.r > 0) this.blast(x, y, def.shock.r, def.shock.power * mult, 'shock', 1);
    else this.spawnProjectile('drill', x, y, this.loco.face * 26, 0, 70 * mult, 1.6, 10 * mult);
  }

  private ability(kind: CarKind, lv: number, x: number, y: number, mult: number, ci: number): void {
    switch (kind) {
      case 'tnt': {
        const st = tntStats(lv);
        this.blast(x, y, st.r, st.power * mult, 'tnt', 1);
        this.tunnelJet(x, y, st.power * mult * 0.9, st.jet);
        break;
      }
      case 'ballast': {
        const st = ballastStats(lv);
        this.spawnProjectile('weight', x, y + 0.4, 0, 6, st.energy * mult, st.r, st.power * mult);
        this.events.push({ t: 'weightDrop', x, y });
        break;
      }
      case 'magnet': {
        const st = magnetStats(lv);
        const r = st.pulse * (this.chip.has('magcoil') ? 1.5 : 1);
        this.events.push({ t: 'pulse', x, y, r });
        this.collectAround(x, y, r, st.bonus, ci);
        this.tear(x, y, 2.6, st.tear * mult);
        break;
      }
      case 'tanker': {
        const st = tankerStats(lv);
        this.blast(x, y, st.r, st.power * mult, 'tanker', 1);
        this.markFilm(x, y, 1.8);
        this.igniteAround(x, y, 2.2);
        break;
      }
      case 'rocket': {
        const st = rocketStats(lv);
        const face = this.loco.face;
        this.spawnProjectile('rocket', x, y - 0.3, face * Math.cos(0.62) * 30, -Math.sin(0.62) * 30, st.energy * mult, st.r, st.power * mult, 'rocket');
        break;
      }
      case 'tesla': {
        const st = teslaStats(lv);
        const jumps = st.jumps + (this.chip.has('conductor') ? 2 : 0) + (this.redline ? 2 : 0);
        this.arcStart(x, y, st.power * mult, jumps, st.range, st.surge, 1);
        break;
      }
      case 'bumper': {
        const st = bumperStats(lv);
        this.blast(x, y, st.r + 0.5, st.power * mult, 'bounce', 1);
        break;
      }
      case 'cryo': {
        const st = cryoStats(lv);
        this.freeze(x, y, st.r * Math.min(1.4, mult));
        break;
      }
      case 'relay':
        break;
    }
  }

  // -------------------------------------------------------------------------
  // 투사체 (로켓, 쇠추, 드릴)
  // -------------------------------------------------------------------------
  private spawnProjectile(kind: Driller['kind'], x: number, y: number, vx: number, vy: number, budget: number, r: number, power: number, carKind?: CarKind): void {
    this.projectiles.push({
      id: this.nextId++, kind, x, y, vx, vy, mass: 1, pen: 0, budget, alive: true, stopped: false,
      hw: kind === 'weight' ? 0.7 : 0.55, hh: 0.55, r, power, life: 0,
      face: Math.sign(vx) || 1, lastRow: Math.floor(y), ricochet: 0, carKind,
    });
  }

  private updateProjectile(p: Driller): void {
    p.life++;
    if (p.kind === 'weight') p.vy = Math.min(60, p.vy + G * DT);
    const sp = Math.hypot(p.vx, p.vy);
    const n = Math.max(1, Math.ceil((sp * DT) / 0.2));
    for (let k = 0; k < n; k++) {
      const nx = p.x + (p.vx * DT) / n;
      const ny = p.y + (p.vy * DT) / n;
      const cells = this.solidInBox(nx - p.hw, nx + p.hw, ny - p.hh, ny + p.hh, this.tmpCells).slice();
      for (const c of cells) {
        if (c === CLIFF || c === GROUND || MATERIALS[this.mat[c]].indestructible) {
          this.explodeProjectile(p);
          return;
        }
        if (this.mat[c] === M.EMPTY) continue;
        const def = MATERIALS[this.mat[c]];
        if (def.bounce && p.kind === 'rocket') {
          // 고무에 맞은 로켓은 반사
          const col = c % this.W;
          const row = Math.floor(c / this.W);
          if (Math.abs(col + 0.5 - nx) > Math.abs(row + 0.5 - ny)) p.vx = -p.vx;
          else p.vy = -p.vy;
          p.budget -= 6;
          this.events.push({ t: 'bounce', x: nx, y: ny });
          if (p.budget <= 0) {
            this.explodeProjectile(p);
          }
          return;
        }
        const cost = this.effHp(c, 'train');
        if (p.budget > cost) {
          const row = Math.floor(c / this.W);
          this.destroyCell(c, 'train', 1, Math.sign(p.vx), Math.sign(p.vy));
          p.budget -= cost;
          if (p.kind === 'weight' && row !== p.lastRow) {
            p.lastRow = row;
            this.events.push({ t: 'chunkLand', id: -1, x: nx, y: row, size: 3, speed: p.vy });
          }
        } else {
          this.damageCell(c, p.budget, 'train', 1);
          this.explodeProjectile(p);
          return;
        }
      }
      p.x = nx;
      p.y = ny;
    }
    // 열차 뒤쪽(음수 x)에서 출발한 투사체도 구조물까지 날아가게 한다
    if ((p.x < -3 && p.vx <= 0) || p.x < -48 || p.x > this.W + CLIFF_GAP || p.y < -10 || p.life > 200) this.explodeProjectile(p);
  }

  private explodeProjectile(p: Driller): void {
    if (!p.alive) return;
    p.alive = false;
    const kind: BlastKind = p.kind === 'weight' ? 'weight' : p.kind === 'drill' ? 'shock' : 'rocket';
    this.blast(p.x, p.y, p.r, p.power, kind, 1);
  }

  // -------------------------------------------------------------------------
  // 피해 / 파괴
  // -------------------------------------------------------------------------
  private causeMult(def: MaterialDef, cause: Cause): number {
    switch (cause) {
      case 'train':
      case 'impact':
      case 'load':
        return def.impact;
      case 'blast':
        return def.blast;
      case 'meltdown':
        return 10;
      case 'fire':
        return def.fire;
      case 'arc':
        if (def.conductive) return Math.max(def.elec, 0.001);
        return this.chip.has('conductor') ? 0.5 : def.elec;
      case 'shatter':
        return 1;
      case 'tear':
        return def.conductive ? 1.5 : 0;
    }
  }

  effHp(i: number, cause: Cause): number {
    const m = this.mat[i];
    const def = MATERIALS[m];
    let mult = this.causeMult(def, cause);
    if (this.flags[i] & F_FROZEN) mult *= 2.5;
    if (mult <= 0) return 1e9;
    const hp = m === M.CORE ? this.corePool : m === M.HEART ? this.heartPool : this.hp[i];
    return hp / mult;
  }

  /** 코어/심장 공유 체력에 피해 */
  private damagePool(m: number, amount: number, depth: number, x: number, y: number): void {
    if (m === M.CORE) {
      if (this.coreDestroyed) return;
      this.corePool -= amount;
      const b = Math.max(0, Math.ceil((this.corePool / Math.max(1, this.corePool0)) * 10));
      if (b < this.coreCrack) {
        this.coreCrack = b;
        this.events.push({ t: 'crack', i: -2, ratio: Math.max(0, this.corePool / Math.max(1, this.corePool0)) });
        this.gauge += 1;
      }
      if (this.corePool <= 0) this.breakCore(M.CORE, depth, x, y);
    } else {
      if (this.heartDestroyed) return;
      this.heartPool -= amount;
      const b = Math.max(0, Math.ceil((this.heartPool / Math.max(1, this.heartPool0)) * 20));
      if (b < this.heartCrack) {
        this.heartCrack = b;
        this.events.push({ t: 'crack', i: -3, ratio: Math.max(0, this.heartPool / Math.max(1, this.heartPool0)) });
        this.gauge += 2;
      }
      if (this.heartPool <= 0) this.breakCore(M.HEART, depth, x, y);
    }
  }

  /** 코어 셀 전체 파괴 (정적 셀 + 낙하 중 셀) */
  private breakCore(m: number, depth: number, x: number, y: number): void {
    if (m === M.CORE) {
      if (this.coreDestroyed) return;
      this.coreDestroyed = true;
      this.corePool = 0;
      this.reactions += 3;
      this.chainEvent(x, y);
      this.schedule(6, { k: 'blast', x, y, r: 3.8, p: 32, kind: 'core', depth: depth + 1 });
    } else {
      if (this.heartDestroyed) return;
      this.heartDestroyed = true;
      this.coreDestroyed = true;
      this.heartPool = 0;
      this.redline = true;
      this.reactions += 10;
      this.events.push({ t: 'meltdown', x, y });
      for (let w = 0; w < 30; w++) this.schedule(10 + w * 4, { k: 'melt', x, y, r0: w * 1.6, r1: (w + 1) * 1.6 });
    }
    for (let i = 0; i < this.N; i++) if (this.mat[i] === m) this.destroyCell(i, 'meltdown', depth + 1);
    for (const ch of this.chunks) {
      for (let k = 0; k < ch.mats.length; k++) {
        if (ch.mats[k] !== m) continue;
        ch.mats[k] = M.EMPTY;
        const cx = ch.cols[k] + 0.5;
        const cy = ch.rows[k] + Math.round(ch.dy) + 0.5;
        this.destroyed++;
        this.events.push({ t: 'destroy', i: -1, m, cause: 'meltdown', x: cx, y: cy, dx: 0, dy: -1 });
        this.spawnPickup(cx, cy, MATERIALS[m].scrap * this.stage.scrapMult);
      }
    }
  }

  damageCell(i: number, dmg: number, cause: Cause, depth: number, dx = 0, dy = 0): boolean {
    const m = this.mat[i];
    if (m === M.EMPTY) return false;
    const def = MATERIALS[m];
    if (def.indestructible) return false;
    let mult = this.causeMult(def, cause);
    if (mult <= 0) {
      if (cause === 'arc' && def.overload) this.scheduleOverload(i, depth);
      return false;
    }
    const frozen = (this.flags[i] & F_FROZEN) !== 0;
    if (frozen && cause !== 'fire') mult *= 2.5;
    if (frozen && cause === 'fire') {
      this.flags[i] &= ~F_FROZEN;
      return false;
    }
    if (m === M.CORE || m === M.HEART) {
      this.damagePool(m, dmg * mult, depth, (i % this.W) + 0.5, Math.floor(i / this.W) + 0.5);
      return this.mat[i] === M.EMPTY;
    }
    const before = this.hp[i];
    this.hp[i] -= dmg * mult;
    if (this.hp[i] <= 0) {
      this.destroyCell(i, cause, depth, dx, dy);
      return true;
    }
    if (cause === 'arc' && def.overload) this.scheduleOverload(i, depth);
    if ((cause === 'blast' || cause === 'fire') && def.flammable && dmg * mult > 1.5) this.ignite(i, depth);
    if (def.fireConduit && (cause === 'blast' || cause === 'fire') && dmg * mult > 2) this.schedule(1, { k: 'ignite', i, depth: depth + 1 });
    const mh = def.hp;
    const b0 = Math.floor((before / mh) * 3);
    const b1 = Math.floor((this.hp[i] / mh) * 3);
    if (b1 < b0) this.events.push({ t: 'crack', i, ratio: this.hp[i] / mh });
    return false;
  }

  destroyCell(i: number, cause: Cause, depth: number, dx = 0, dy = 0): void {
    const m = this.mat[i];
    if (m === M.EMPTY) return;
    const def = MATERIALS[m];
    const fl = this.flags[i];
    this.mat[i] = M.EMPTY;
    this.hp[i] = 0;
    this.flags[i] = fl & F_FILM;
    this.burnT[i] = 0;
    this.gridVersion++;
    this.dirty = true;
    this.destroyed++;
    if (depth > this.chainMax) this.chainMax = depth;
    const col = i % this.W;
    const row = Math.floor(i / this.W);
    const x = col + 0.5;
    const y = row + 0.5;
    this.events.push({ t: 'destroy', i, m, cause, x, y, dx, dy });
    this.gauge += cause === 'train' || m === M.GLASS ? 0.15 : 0.35;
    if (cause === 'shatter' || cause === 'fire') this.reactions += 0.2;
    this.spawnPickup(x, y, def.scrap * this.stage.scrapMult);
    this.react(m, fl, x, y, col, row, depth);
  }

  private react(m: number, fl: number, x: number, y: number, col: number, row: number, depth: number): void {
    const def = MATERIALS[m];
    if (def.explosive) {
      this.schedule(this.chainDelay(depth), { k: 'blast', x, y, r: def.explosive.r, p: def.explosive.power, kind: 'fuel', depth: depth + 1 });
    }
    if (def.fireConduit) {
      this.startBurn(row * this.W + col, 18);
      this.forN4(col, row, (n) => this.schedule(4, { k: 'ignite', i: n, depth: depth + 1 }));
    }
    if (def.overload && !(fl & F_OVERLOAD)) {
      this.schedule(8, { k: 'overload', i: -1, x, y, depth: depth + 1 });
    }
    const bc = brittleClass(m);
    const frozen = (fl & F_FROZEN) !== 0;
    if (bc > 0 || frozen) {
      const pow = (frozen ? 10 : def.shatter ?? 0) * Math.max(0.3, 1 - 0.07 * depth);
      this.forN4(col, row, (n) => {
        const nm = this.mat[n];
        if (nm === M.EMPTY) return;
        if ((bc > 0 && brittleClass(nm) === bc) || (frozen && this.flags[n] & F_FROZEN)) {
          this.schedule(2 + (depth > 12 ? 0 : 1), { k: 'dmg', i: n, d: pow, cause: 'shatter', depth: depth + 1 });
        }
      });
    }
    if (m === M.CORE) {
      this.events.push({ t: 'core', x, y });
      if (!this.coreDestroyed) this.breakCore(M.CORE, depth, x, y);
    }
    if (m === M.RARE) {
      this.rareFound = true;
      this.events.push({ t: 'rare', x, y });
    }
    if (m === M.HEART) {
      this.events.push({ t: 'heart', x, y });
      if (!this.heartDestroyed) this.breakCore(M.HEART, depth, x, y);
    }
  }

  private chainDelay(depth: number): number {
    return Math.max(2, 7 - Math.floor(depth / 3)) + this.rng.int(2);
  }

  private forN4(col: number, row: number, fn: (n: number) => void): void {
    if (col > 0) fn(row * this.W + col - 1);
    if (col < this.W - 1) fn(row * this.W + col + 1);
    if (row > 0) fn((row - 1) * this.W + col);
    if (row < this.H - 1) fn((row + 1) * this.W + col);
  }

  private cellCenter(c: number, fx: number, fy: number): [number, number] {
    if (c < 0) return [fx, fy];
    return [(c % this.W) + 0.5, Math.floor(c / this.W) + 0.5];
  }

  // -------------------------------------------------------------------------
  // 폭발
  // -------------------------------------------------------------------------
  blast(x: number, y: number, r: number, p: number, kind: BlastKind, depth: number): void {
    r += this.blastBonus + (this.redline ? 0.6 : 0);
    if (this.redline) p *= 1.3;
    this.events.push({ t: 'blast', x, y, r, power: p, kind, depth });
    this.gauge += kind === 'bounce' || kind === 'shock' ? 1 : kind === 'tnt' || kind === 'rocket' || kind === 'weight' ? 2 : 5;
    if (kind === 'fuel' || kind === 'core' || kind === 'tanker' || kind === 'overload') {
      this.reactions += 1;
      this.chainEvent(x, y);
    }
    const c0 = Math.max(0, Math.floor(x - r));
    const c1 = Math.min(this.W - 1, Math.floor(x + r));
    const r0 = Math.max(0, Math.floor(y - r));
    const r1 = Math.min(this.H - 1, Math.floor(y + r));
    // 코어/심장은 폭발 하나당 한 번만 (가장 가까운 셀 기준) 피해를 받는다
    let coreHit = 0;
    let coreIdx = -1;
    let heartHit = 0;
    let heartIdx = -1;
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const i = row * this.W + col;
        const cx = col + 0.5 - x;
        const cy = row + 0.5 - y;
        const d = Math.hypot(cx, cy);
        if (d > r) continue;
        const m = this.mat[i];
        if (m === M.EMPTY) {
          if (this.flags[i] & F_FILM && d < r * 0.9) this.ignite(i, depth);
          continue;
        }
        const q = d / r;
        const dmg = p * (1 - 0.55 * q * q);
        if (m === M.CORE) {
          if (dmg > coreHit) {
            coreHit = dmg;
            coreIdx = i;
          }
          continue;
        }
        if (m === M.HEART) {
          if (dmg > heartHit) {
            heartHit = dmg;
            heartIdx = i;
          }
          continue;
        }
        const inv = d > 0.01 ? 1 / d : 0;
        this.damageCell(i, dmg, 'blast', depth, cx * inv, cy * inv);
      }
    }
    // 코어 셀이 여러 개 걸리면 약간 가산 (최대 1.6배)
    if (coreIdx >= 0 && this.mat[coreIdx] === M.CORE) this.damageCell(coreIdx, coreHit * 1.3, 'blast', depth);
    if (heartIdx >= 0 && this.mat[heartIdx] === M.HEART) this.damageCell(heartIdx, heartHit * 1.3, 'blast', depth);
    // 폭발에 닿은 연료차는 즉시 터진다
    for (const c of this.cars) {
      if (!c.attached || c.kind !== 'tanker' || c.fired >= this.round) continue;
      const ps = this.carPose(c);
      if (Math.hypot(ps.cx - x, ps.cy - y) < r + 0.8) {
        this.schedule(3, { k: 'trigger', car: c.ci, round: this.round });
      }
    }
  }

  /**
   * 터널 폭풍: 폭발 압력이 빈 터널을 따라 퍼지며 막힌 벽을 때린다.
   * 빈칸을 BFS로 따라가며 인접한 고체 셀에 거리 감쇠 피해를 예약한다.
   */
  private tunnelJet(x: number, y: number, p: number, range: number): void {
    const start = this.cellAt(x, y);
    if (start < 0) return;
    const dist = new Map<number, number>();
    const q: number[] = [];
    const push = (i: number, d: number) => {
      if (dist.has(i)) return;
      dist.set(i, d);
      q.push(i);
    };
    // 시작 셀이 막혀 있으면 가까운 빈칸에서 시작
    if (this.mat[start] === M.EMPTY) push(start, 0);
    else {
      const col = start % this.W;
      const row = Math.floor(start / this.W);
      this.forN4(col, row, (n) => {
        if (this.mat[n] === M.EMPTY) push(n, 1);
      });
    }
    const hit = new Map<number, number>();
    const cells: number[] = [];
    let head = 0;
    while (head < q.length && q.length < 260) {
      const cur = q[head++];
      const d = dist.get(cur)!;
      cells.push(cur, d);
      const col = cur % this.W;
      const row = Math.floor(cur / this.W);
      this.forN4(col, row, (n) => {
        if (this.mat[n] === M.EMPTY) {
          if (d + 1 <= range) push(n, d + 1);
        } else if (!hit.has(n)) hit.set(n, d);
      });
    }
    this.events.push({ t: 'jet', cells });
    let coreBest = 0;
    let coreIdx = -1;
    let heartBest = 0;
    let heartIdx = -1;
    for (const [n, d] of hit) {
      const f = Math.sqrt(Math.max(0, 1 - d / (range + 1)));
      const dmg = p * f * 0.75;
      const m = this.mat[n];
      if (m === M.CORE) {
        if (dmg > coreBest) {
          coreBest = dmg;
          coreIdx = n;
        }
        continue;
      }
      if (m === M.HEART) {
        if (dmg > heartBest) {
          heartBest = dmg;
          heartIdx = n;
        }
        continue;
      }
      this.schedule(1 + (d >> 1), { k: 'dmg', i: n, d: dmg, cause: 'blast', depth: 2 });
    }
    if (coreIdx >= 0) this.schedule(2, { k: 'dmg', i: coreIdx, d: coreBest * 1.3, cause: 'blast', depth: 2 });
    if (heartIdx >= 0) this.schedule(2, { k: 'dmg', i: heartIdx, d: heartBest * 1.3, cause: 'blast', depth: 2 });
    this.gauge += 2;
  }

  private chainEvent(x: number, y: number): void {
    const n = Math.floor(this.reactions);
    if (n > this.reactionMark) {
      this.reactionMark = n;
      this.events.push({ t: 'chain', n, x, y });
    }
  }

  // -------------------------------------------------------------------------
  // 전기
  // -------------------------------------------------------------------------
  private arcStart(x: number, y: number, p: number, jumps: number, range: number, surge: number, depth: number): void {
    const id = this.nextId++;
    this.arcVisited.set(id, new Set());
    this.schedule(1, { k: 'arc', id, x, y, p, jumps, range, surge, depth });
  }

  private runArc(j: Extract<Job, { k: 'arc' }>): void {
    const visited = this.arcVisited.get(j.id) ?? new Set<number>();
    const conductorChip = this.chip.has('conductor');
    let best = -1;
    let bestD = 1e9;
    let bestAny = -1;
    let bestAnyD = 1e9;
    const c0 = Math.max(0, Math.floor(j.x - j.range));
    const c1 = Math.min(this.W - 1, Math.floor(j.x + j.range));
    const r0 = Math.max(0, Math.floor(j.y - j.range));
    const r1 = Math.min(this.H - 1, Math.floor(j.y + j.range));
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        const i = row * this.W + col;
        const m = this.mat[i];
        if (m === M.EMPTY || visited.has(i)) continue;
        const def = MATERIALS[m];
        if (def.indestructible) continue;
        const d = Math.hypot(col + 0.5 - j.x, row + 0.5 - j.y);
        if (d > j.range) continue;
        if (def.conductive) {
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        } else if (conductorChip && d < bestAnyD) {
          bestAnyD = d;
          bestAny = i;
        }
      }
    if (best < 0) best = bestAny;
    if (best < 0) {
      this.arcVisited.delete(j.id);
      return;
    }
    const tx = (best % this.W) + 0.5;
    const ty = Math.floor(best / this.W) + 0.5;
    this.events.push({ t: 'arc', pts: [j.x, j.y, tx, ty], power: j.p });
    this.gauge += 1.2;
    this.reactions += 0.5;
    this.chainEvent(tx, ty);
    visited.add(best);
    // 전도망 서지
    const surgeCells: number[] = [best];
    if (MATERIALS[this.mat[best]].conductive) {
      const q = [best];
      let head = 0;
      while (head < q.length && surgeCells.length < j.surge) {
        const cur = q[head++];
        const col = cur % this.W;
        const row = Math.floor(cur / this.W);
        this.forN4(col, row, (n) => {
          if (surgeCells.length >= j.surge) return;
          if (visited.has(n)) return;
          const m = this.mat[n];
          if (m === M.EMPTY || !MATERIALS[m].conductive) return;
          visited.add(n);
          surgeCells.push(n);
          q.push(n);
        });
      }
    }
    this.events.push({ t: 'surge', cells: surgeCells.slice() });
    let far = best;
    let farD = -1;
    for (const c of surgeCells) {
      const cx = (c % this.W) + 0.5;
      const cy = Math.floor(c / this.W) + 0.5;
      const d = Math.hypot(cx - j.x, cy - j.y);
      if (d > farD) {
        farD = d;
        far = c;
      }
    }
    this.damageCell(best, j.p, 'arc', j.depth);
    for (let k = 1; k < surgeCells.length; k++) this.damageCell(surgeCells[k], j.p * 0.3, 'arc', j.depth);
    if (j.jumps > 1) {
      const fx = (far % this.W) + 0.5;
      const fy = Math.floor(far / this.W) + 0.5;
      this.schedule(4, { ...j, x: fx, y: fy, jumps: j.jumps - 1, depth: j.depth + 1 });
    } else {
      this.arcVisited.delete(j.id);
    }
  }

  private scheduleOverload(i: number, depth: number): void {
    if (this.flags[i] & F_OVERLOAD) return;
    this.flags[i] |= F_OVERLOAD;
    const x = (i % this.W) + 0.5;
    const y = Math.floor(i / this.W) + 0.5;
    this.schedule(10, { k: 'overload', i, x, y, depth: depth + 1 });
  }

  private runOverload(j: Extract<Job, { k: 'overload' }>): void {
    if (j.i >= 0 && this.mat[j.i] === M.TRANSFORMER) {
      this.destroyCell(j.i, 'arc', j.depth);
    }
    this.blast(j.x, j.y, 3, 22, 'overload', j.depth);
    this.arcStart(j.x, j.y, 12 * (this.redline ? 1.4 : 1), 3 + (this.redline ? 1 : 0), 5.5, 18, j.depth + 1);
  }

  // -------------------------------------------------------------------------
  // 화염 / 냉각
  // -------------------------------------------------------------------------
  private markFilm(x: number, y: number, r: number): void {
    const c0 = Math.max(0, Math.floor(x - r));
    const c1 = Math.min(this.W - 1, Math.floor(x + r));
    const r0 = Math.max(0, Math.floor(y - r));
    const r1 = Math.min(this.H - 1, Math.floor(y + r));
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        const i = row * this.W + col;
        if (this.mat[i] === M.EMPTY && !(this.flags[i] & F_FROZEN)) this.flags[i] |= F_FILM;
      }
  }

  private igniteAround(x: number, y: number, r: number): void {
    const c0 = Math.max(0, Math.floor(x - r));
    const c1 = Math.min(this.W - 1, Math.floor(x + r));
    const r0 = Math.max(0, Math.floor(y - r));
    const r1 = Math.min(this.H - 1, Math.floor(y + r));
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) this.ignite(row * this.W + col, 1);
  }

  private ignite(i: number, depth: number): void {
    const m = this.mat[i];
    const fl = this.flags[i];
    if (fl & F_FROZEN) {
      if (m !== M.EMPTY) this.flags[i] &= ~F_FROZEN;
      return;
    }
    if (m === M.EMPTY) {
      if (fl & F_FILM && !(fl & F_BURN)) this.startBurn(i, 42);
      return;
    }
    const def = MATERIALS[m];
    if (def.explosive || def.fireConduit) {
      this.destroyCell(i, 'fire', depth);
      return;
    }
    if (def.flammable && !(fl & F_BURN)) this.startBurn(i, 60);
  }

  private startBurn(i: number, t: number): void {
    if (this.flags[i] & F_BURN) {
      this.burnT[i] = Math.max(this.burnT[i], t);
      return;
    }
    this.flags[i] |= F_BURN;
    this.burnT[i] = t;
    this.burning.push(i);
    if (this.tick - this.lastIgniteEvt > 4) {
      this.lastIgniteEvt = this.tick;
      this.events.push({ t: 'ignite', x: (i % this.W) + 0.5, y: Math.floor(i / this.W) + 0.5 });
    }
  }

  private updateFire(): void {
    if (this.burning.length === 0) return;
    const fireMult = this.redline ? 1.5 : 1;
    let removed = false;
    const list = this.burning;
    const len = list.length;
    for (let k = 0; k < len; k++) {
      const i = list[k];
      if (!(this.flags[i] & F_BURN)) {
        removed = true;
        continue;
      }
      if ((i + this.tick) % 3 !== 0) continue;
      const col = i % this.W;
      const row = Math.floor(i / this.W);
      // 연료 자국을 따라 번짐 (8방향)
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const c = col + dc;
          const r = row + dr;
          if (c < 0 || r < 0 || c >= this.W || r >= this.H) continue;
          const n = r * this.W + c;
          const f = this.flags[n];
          if (this.mat[n] === M.EMPTY && f & F_FILM && !(f & F_BURN) && !(f & F_FROZEN)) this.startBurn(n, 42);
        }
      this.forN4(col, row, (n) => {
        if (this.mat[n] !== M.EMPTY) this.damageCell(n, 1.6 * fireMult, 'fire', 2);
      });
      if (this.mat[i] !== M.EMPTY) this.damageCell(i, 1.6 * fireMult, 'fire', 2);
      const t = this.burnT[i] - 3;
      if (t <= 0) {
        this.burnT[i] = 0;
        this.flags[i] &= ~(F_BURN | F_FILM);
        removed = true;
      } else this.burnT[i] = t;
    }
    if (removed) this.burning = this.burning.filter((i) => (this.flags[i] & F_BURN) !== 0);
  }

  private freeze(x: number, y: number, r: number): void {
    this.events.push({ t: 'freeze', x, y, r });
    const c0 = Math.max(0, Math.floor(x - r));
    const c1 = Math.min(this.W - 1, Math.floor(x + r));
    const r0 = Math.max(0, Math.floor(y - r));
    const r1 = Math.min(this.H - 1, Math.floor(y + r));
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        if (Math.hypot(col + 0.5 - x, row + 0.5 - y) > r) continue;
        const i = row * this.W + col;
        const m = this.mat[i];
        if (m === M.EMPTY) {
          this.flags[i] &= ~(F_FILM | F_BURN);
          continue;
        }
        if (MATERIALS[m].indestructible) continue;
        this.flags[i] = (this.flags[i] | F_FROZEN) & ~F_BURN;
      }
    this.gauge += 4;
  }

  private tear(x: number, y: number, r: number, p: number): void {
    const c0 = Math.max(0, Math.floor(x - r));
    const c1 = Math.min(this.W - 1, Math.floor(x + r));
    const r0 = Math.max(0, Math.floor(y - r));
    const r1 = Math.min(this.H - 1, Math.floor(y + r));
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) {
        const d = Math.hypot(col + 0.5 - x, row + 0.5 - y);
        if (d > r) continue;
        const i = row * this.W + col;
        if (this.mat[i] !== M.EMPTY) this.damageCell(i, p, 'tear', 1, (x - col - 0.5) / (d || 1), (y - row - 0.5) / (d || 1));
      }
  }

  // -------------------------------------------------------------------------
  // 구조 안정성: 지지 연결 + 하중
  // -------------------------------------------------------------------------
  private computeComponents(): { comp: Int32Array; stats: { mass: number; sup: number; cells: number[] }[] } {
    const W = this.W;
    const H = this.H;
    const comp = new Int32Array(this.N).fill(-1);
    const stats: { mass: number; sup: number; cells: number[] }[] = [];
    const q: number[] = [];
    for (let i = 0; i < this.N; i++) {
      if (this.mat[i] === M.EMPTY || comp[i] >= 0) continue;
      const id = stats.length;
      const st = { mass: 0, sup: 0, cells: [] as number[] };
      stats.push(st);
      comp[i] = id;
      q.length = 0;
      q.push(i);
      let head = 0;
      while (head < q.length) {
        const cur = q[head++];
        const m = this.mat[cur];
        const def = MATERIALS[m];
        st.cells.push(cur);
        st.mass += def.weight;
        const row = Math.floor(cur / W);
        const col = cur % W;
        if (def.indestructible) st.sup += 4;
        else if (row === H - 1) st.sup += 1;
        if (col > 0) this.visitComp(cur - 1, id, comp, q);
        if (col < W - 1) this.visitComp(cur + 1, id, comp, q);
        if (row > 0) this.visitComp(cur - W, id, comp, q);
        if (row < H - 1) this.visitComp(cur + W, id, comp, q);
      }
    }
    return { comp, stats };
  }

  private visitComp(n: number, id: number, comp: Int32Array, q: number[]): void {
    if (comp[n] >= 0 || this.mat[n] === M.EMPTY) return;
    comp[n] = id;
    q.push(n);
  }

  private computeBaseLoad(): void {
    const { stats } = this.computeComponents();
    for (const st of stats) {
      const ratio = st.sup > 0 ? st.mass / st.sup : 0;
      for (const c of st.cells) this.baseLoad[c] = ratio;
    }
  }

  private updateStructure(): void {
    this.loadTimer++;
    if (!this.dirty) {
      if (this.overloaded.length && this.loadTimer % 8 === 0) this.applyOverload();
      return;
    }
    this.dirty = false;
    const { stats } = this.computeComponents();
    this.overloaded.length = 0;
    for (const st of stats) {
      if (st.sup <= 0) {
        this.makeChunk(st.cells);
        continue;
      }
      // 하중 검사: 원래 설계보다 크게 약해진 구조는 지지 셀이 서서히 부서진다
      let base = 0;
      for (const c of st.cells) if (this.baseLoad[c] > base) base = this.baseLoad[c];
      const limit = Math.max(20, base * 1.9);
      const ratio = st.mass / st.sup;
      if (ratio > limit) {
        const sev = ratio / limit - 1;
        for (const c of st.cells) {
          if (Math.floor(c / this.W) === this.H - 1 && !MATERIALS[this.mat[c]].indestructible) this.overloaded.push(c, sev);
        }
      }
    }
    if (this.overloaded.length && this.loadTimer % 8 === 0) this.applyOverload();
  }

  private applyOverload(): void {
    const list = this.overloaded.slice();
    this.overloaded.length = 0;
    for (let k = 0; k < list.length; k += 2) {
      const c = list[k];
      const sev = list[k + 1];
      if (this.mat[c] === M.EMPTY) continue;
      this.damageCell(c, 1.5 + sev * 5, 'load', 1);
      if (this.mat[c] !== M.EMPTY) this.overloaded.push(c, sev);
    }
  }

  private makeChunk(cells: number[]): void {
    const ch: Chunk = {
      id: this.nextId++, cols: [], rows: [], mats: [], hps: [], flg: [], vis: [], dy: 0, vy: 0, land: 0, landVer: -1, landings: 0, size: cells.length,
    };
    for (const c of cells) {
      ch.cols.push(c % this.W);
      ch.rows.push(Math.floor(c / this.W));
      ch.mats.push(this.mat[c]);
      ch.hps.push(this.hp[c]);
      ch.flg.push(this.flags[c] & F_FROZEN);
      ch.vis.push(this.vis[c]);
      this.mat[c] = M.EMPTY;
      this.hp[c] = 0;
      this.flags[c] &= F_FILM;
      this.burnT[c] = 0;
    }
    this.gridVersion++;
    this.chunks.push(ch);
    this.events.push({ t: 'chunkFall', id: ch.id, size: ch.size });
  }

  private chunkLandOffset(ch: Chunk): number {
    const base = Math.floor(ch.dy + 1e-6);
    // 같은 청크 셀 집합 (열,행)
    const key = new Set<number>();
    for (let k = 0; k < ch.cols.length; k++) if (ch.mats[k] !== M.EMPTY) key.add(ch.rows[k] * 4096 + ch.cols[k]);
    let best = 1e9;
    for (let k = 0; k < ch.cols.length; k++) {
      if (ch.mats[k] === M.EMPTY) continue;
      const col = ch.cols[k];
      const row = ch.rows[k];
      if (key.has((row + 1) * 4096 + col)) continue;
      let r = row + base + 1;
      while (r < this.H && this.mat[r * this.W + col] === M.EMPTY) r++;
      const off = r - row - 1;
      if (off < best) best = off;
    }
    return best;
  }

  private updateChunks(): void {
    if (this.chunks.length === 0) return;
    const keep: Chunk[] = [];
    for (const ch of this.chunks) {
      if (ch.landVer !== this.gridVersion) {
        ch.land = this.chunkLandOffset(ch);
        ch.landVer = this.gridVersion;
      }
      if (ch.land > this.H + 2) continue; // 살아있는 셀이 없는 청크는 버린다
      ch.vy = Math.min(60, ch.vy + G * DT);
      ch.dy += ch.vy * DT;
      if (ch.dy >= ch.land) {
        ch.dy = ch.land;
        if (this.landChunk(ch)) continue;
      }
      keep.push(ch);
    }
    this.chunks = keep;
  }

  /** 착지 처리. 병합되면 true */
  private landChunk(ch: Chunk): boolean {
    const off = Math.round(ch.dy);
    const speed = ch.vy;
    ch.landings++;
    const live = ch.mats.filter((m) => m !== M.EMPTY).length;
    if (live === 0) return true;
    const key = new Set<number>();
    for (let k = 0; k < ch.cols.length; k++) if (ch.mats[k] !== M.EMPTY) key.add(ch.rows[k] * 4096 + ch.cols[k]);
    if (speed > 5 && ch.landings < 8) {
      const comp = this.chip.has('compactor') ? 1.6 : 1;
      const dmg = 0.42 * speed * (1 + Math.log2(1 + live / 6)) * comp;
      let sx = 0;
      let cnt = 0;
      let by = 0;
      for (let k = 0; k < ch.cols.length; k++) {
        if (ch.mats[k] === M.EMPTY) continue;
        const col = ch.cols[k];
        const row = ch.rows[k];
        if (key.has((row + 1) * 4096 + col)) continue;
        const br = row + off + 1;
        if (br >= this.H) {
          this.damageChunkCell(ch, k, dmg * 0.55, off);
          sx += col;
          cnt++;
          by = br;
          continue;
        }
        const bi = br * this.W + col;
        if (this.mat[bi] !== M.EMPTY) {
          this.damageCell(bi, dmg, 'impact', 2, 0, 1);
          this.damageChunkCell(ch, k, dmg * 0.5, off);
          sx += col;
          cnt++;
          by = br;
        }
      }
      // 큰 낙하는 덩어리 전체를 뒤흔든다
      if (speed > 12 && cnt > 0) {
        for (let k = 0; k < ch.cols.length; k++) {
          if (ch.mats[k] === M.EMPTY) continue;
          if (!key.has((ch.rows[k] + 1) * 4096 + ch.cols[k])) continue;
          this.damageChunkCell(ch, k, dmg * 0.12, off);
        }
      }
      if (cnt > 0 && live >= 2) {
        this.events.push({ t: 'chunkLand', id: ch.id, x: sx / cnt + 0.5, y: by, size: live, speed });
        this.gauge += (live >= 4 ? 3 + Math.min(6, live / 15) : 0.5) * (this.chip.has('compactor') ? 2 : 1);
        if (live >= 4) {
          this.reactions += 1;
          this.chainEvent(sx / cnt + 0.5, by);
        }
      }
      // 지지가 부서졌으면 계속 낙하
      ch.landVer = -1;
      const nl = this.chunkLandOffset(ch);
      if (nl > off) {
        ch.land = nl;
        ch.landVer = this.gridVersion;
        ch.vy = speed * 0.5;
        return false;
      }
    }
    // 병합
    for (let k = 0; k < ch.cols.length; k++) {
      const m = ch.mats[k];
      if (m === M.EMPTY) continue;
      const row = ch.rows[k] + off;
      const col = ch.cols[k];
      if (row < 0 || row >= this.H) continue;
      const i = row * this.W + col;
      if (this.mat[i] !== M.EMPTY) {
        // 겹친 자리: 바로 위 빈칸에 얹거나, 없으면 부서진다 (코어는 공유 체력에 피해만)
        const up = i - this.W;
        if (up >= 0 && this.mat[up] === M.EMPTY) {
          this.mat[up] = m;
          this.hp[up] = ch.hps[k];
          this.flags[up] = (this.flags[up] & F_FILM) | ch.flg[k];
          this.vis[up] = ch.vis[k];
          this.baseLoad[up] = 0;
          continue;
        }
        if (m === M.CORE || m === M.HEART) {
          this.damagePool(m, 20, 2, col + 0.5, row + 0.5);
          continue;
        }
        this.destroyed++;
        this.spawnPickup(col + 0.5, row + 0.5, MATERIALS[m].scrap * this.stage.scrapMult);
        continue;
      }
      this.mat[i] = m;
      this.hp[i] = ch.hps[k];
      this.flags[i] = (this.flags[i] & F_FILM) | ch.flg[k];
      this.vis[i] = ch.vis[k];
      this.baseLoad[i] = 0;
    }
    this.gridVersion++;
    this.dirty = true;
    this.checkCoreExists();
    return true;
  }

  /** 코어 셀이 전부 사라졌는데 체력이 남은 이상 상태를 막는다 */
  private checkCoreExists(): void {
    for (const m of [M.CORE, M.HEART]) {
      const alive = m === M.CORE ? !this.coreDestroyed && this.corePool0 > 0 : !this.heartDestroyed && this.heartPool0 > 0;
      if (!alive) continue;
      let found = false;
      for (let i = 0; i < this.N && !found; i++) if (this.mat[i] === m) found = true;
      for (const ch of this.chunks) if (!found) for (const cm of ch.mats) if (cm === m) found = true;
      if (!found) this.breakCore(m, 2, this.W / 2, this.H / 2);
    }
  }

  private damageChunkCell(ch: Chunk, k: number, dmg: number, off: number): void {
    const m = ch.mats[k];
    if (m === M.EMPTY) return;
    const def = MATERIALS[m];
    let mult = def.impact * (ch.flg[k] & F_FROZEN ? 2.5 : 1);
    if (def.indestructible) mult = 0;
    if (m === M.CORE || m === M.HEART) {
      this.damagePool(m, dmg * mult, 2, ch.cols[k] + 0.5, ch.rows[k] + off + 0.5);
      return;
    }
    ch.hps[k] -= dmg * mult;
    if (ch.hps[k] > 0) return;
    ch.mats[k] = M.EMPTY;
    const col = ch.cols[k];
    const row = ch.rows[k] + off;
    this.destroyed++;
    const x = col + 0.5;
    const y = row + 0.5;
    this.events.push({ t: 'destroy', i: -1, m, cause: 'impact', x, y, dx: 0, dy: -1 });
    this.gauge += 1;
    this.spawnPickup(x, y, def.scrap * this.stage.scrapMult);
    if (m === M.RARE) {
      this.rareFound = true;
      this.events.push({ t: 'rare', x, y });
    } else if (def.explosive) {
      this.schedule(3, { k: 'blast', x, y, r: def.explosive.r, p: def.explosive.power, kind: 'fuel', depth: 2 });
    }
  }

  // -------------------------------------------------------------------------
  // 고철 회수
  // -------------------------------------------------------------------------
  private spawnPickup(x: number, y: number, v: number): void {
    if (v <= 0) return;
    this.pkX.push(x);
    this.pkY.push(y);
    this.pkVy.push(-2 - (this.pkX.length % 5));
    this.pkV.push(v);
    this.pkState.push(0);
  }

  private updatePickups(): void {
    const n = this.pkX.length;
    const recheck = this.tick % 12 === 0;
    for (let k = 0; k < n; k++) {
      const st = this.pkState[k];
      if (st === 2) continue;
      if (st === 1) {
        if (!recheck) continue;
        const below = this.cellAt(this.pkX[k], this.pkY[k] + 0.45);
        if (this.pkY[k] < this.H - 0.35 && (below < 0 || this.mat[below] === M.EMPTY)) this.pkState[k] = 0;
        continue;
      }
      let vy = Math.min(40, this.pkVy[k] + G * DT);
      let y = this.pkY[k] + vy * DT;
      if (y >= this.H - 0.3) {
        y = this.H - 0.3;
        vy = 0;
        this.pkState[k] = 1;
      } else {
        const c = this.cellAt(this.pkX[k], y + 0.3);
        if (c >= 0 && this.mat[c] !== M.EMPTY && vy > 0) {
          y = Math.floor(y + 0.3) - 0.3;
          vy = 0;
          this.pkState[k] = 1;
        }
      }
      this.pkY[k] = y;
      this.pkVy[k] = vy;
    }
  }

  private collectAround(x: number, y: number, r: number, bonus: number, car: number): void {
    const r2 = r * r;
    const n = this.pkX.length;
    for (let k = 0; k < n; k++) {
      if (this.pkState[k] === 2) continue;
      const dx = this.pkX[k] - x;
      const dy = this.pkY[k] - y;
      if (dx * dx + dy * dy > r2) continue;
      this.pkState[k] = 2;
      const v = this.pkV[k] * bonus;
      this.collectedCars += v;
      this.events.push({ t: 'collect', x: this.pkX[k], y: this.pkY[k], tx: x, ty: y, v, car });
    }
  }

  // -------------------------------------------------------------------------
  // 작업 큐
  // -------------------------------------------------------------------------
  private schedule(delay: number, job: Job): void {
    const t = this.tick + Math.max(1, Math.round(delay));
    let list = this.jobs.get(t);
    if (!list) {
      list = [];
      this.jobs.set(t, list);
    }
    list.push(job);
    this.jobCount++;
  }

  private runJob(j: Job): void {
    switch (j.k) {
      case 'blast':
        this.blast(j.x, j.y, j.r, j.p, j.kind, j.depth);
        break;
      case 'dmg':
        this.damageCell(j.i, j.d, j.cause, j.depth);
        break;
      case 'ignite':
        this.ignite(j.i, j.depth);
        break;
      case 'overload':
        this.runOverload(j);
        break;
      case 'arc':
        this.runArc(j);
        break;
      case 'trigger':
        this.runTrigger(j.car, j.round);
        break;
      case 'reignite':
        this.reignite();
        break;
      case 'melt':
        this.runMelt(j);
        break;
    }
  }

  private runMelt(j: Extract<Job, { k: 'melt' }>): void {
    const { x, y, r0, r1 } = j;
    const c0 = Math.max(0, Math.floor(x - r1));
    const c1 = Math.min(this.W - 1, Math.floor(x + r1));
    const rr0 = Math.max(0, Math.floor(y - r1));
    const rr1 = Math.min(this.H - 1, Math.floor(y + r1));
    let any = false;
    for (let row = rr0; row <= rr1; row++)
      for (let col = c0; col <= c1; col++) {
        const d = Math.hypot(col + 0.5 - x, row + 0.5 - y);
        if (d < r0 || d >= r1) continue;
        const i = row * this.W + col;
        if (this.mat[i] === M.EMPTY || MATERIALS[this.mat[i]].indestructible) continue;
        any = true;
        this.destroyCell(i, 'meltdown', 3, (col + 0.5 - x) / (d || 1), (row + 0.5 - y) / (d || 1));
      }
    if (any || r0 < 6) this.events.push({ t: 'blast', x, y, r: r1, power: 99, kind: 'meltdown', depth: 3 });
  }

  // -------------------------------------------------------------------------
  // REDLINE
  // -------------------------------------------------------------------------
  private checkRedline(): void {
    if (this.redlineUsed || this.phase === 'wind' || this.phase === 'approach') return;
    if (this.gauge >= this.threshold) {
      this.redlineUsed = true;
      this.redline = true;
      this.events.push({ t: 'redline' });
      this.reactions += 2;
      this.schedule(40, { k: 'reignite' });
    }
  }

  /** REDLINE 돌격 목표: 코어(심장) 중심, 없으면 남은 구조의 무게중심 */
  redlineTarget(): [number, number] {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < this.N; i++) {
      const m = this.mat[i];
      if (m === M.CORE || m === M.HEART) {
        sx += (i % this.W) + 0.5;
        sy += Math.floor(i / this.W) + 0.5;
        n++;
      }
    }
    if (n === 0) {
      for (let i = 0; i < this.N; i++) {
        const m = this.mat[i];
        if (m !== M.EMPTY && !MATERIALS[m].indestructible) {
          sx += (i % this.W) + 0.5;
          sy += Math.floor(i / this.W) + 0.5;
          n++;
        }
      }
    }
    if (n === 0) return [this.loco.x + 5, this.loco.y];
    return [sx / n, sy / n];
  }

  private reignite(): void {
    const L = this.loco;
    this.round++;
    for (const c of this.cars) if (c.attached) c.fired = Math.min(c.fired, this.round - 1);
    const [tx, ty] = this.redlineTarget();
    let dx = tx - L.x;
    let dy = ty - L.y;
    const d = Math.hypot(dx, dy);
    if (d < 1.5) {
      dx = L.face;
      dy = 0;
    } else {
      dx /= d;
      dy /= d;
    }
    // 돌격 각도는 수평에서 40° 이내 (위로 곧추서서 매달리지 않게)
    const maxT = Math.tan((40 * Math.PI) / 180);
    if (Math.abs(dx) < 0.2) dx = L.face * 0.2;
    if (Math.abs(dy) > Math.abs(dx) * maxT) {
      dy = Math.sign(dy) * Math.abs(dx) * maxT;
      const n = Math.hypot(dx, dy);
      dx /= n;
      dy /= n;
    }
    const sp = this.v0 * 1.2;
    L.face = dx >= 0 ? 1 : -1;
    L.stopped = false;
    L.vx = dx * sp;
    L.vy = dy * sp;
    L.ricochet += 1;
    this.charge = 26;
    this.drive = 0;
    this.phase = 'drill';
    this.layoutCars(false);
    this.events.push({ t: 'reignite' });
  }

  /** REDLINE 돌격 중 남은 틱: 중력 없이 직선으로 파고든다 */
  charge = 0;

  get gaugeRatio(): number {
    return this.redlineUsed ? 1 : Math.min(1, this.gauge / this.threshold);
  }

  // -------------------------------------------------------------------------
  // 종료
  // -------------------------------------------------------------------------
  private checkEnd(): void {
    if (this.tick >= MAX_TICKS) {
      this.finish();
      return;
    }
    if (this.phase !== 'sequence') return;
    let active = this.jobCount > 0 || this.chunks.length > 0 || this.burning.length > 0 || !this.loco.stopped || this.overloaded.length > 0;
    if (!active) for (const p of this.projectiles) if (p.alive) active = true;
    if (!active && !this.redlineUsed && this.gauge >= this.threshold) active = true;
    if (active) this.idle = 0;
    else if (++this.idle >= 40) this.finish();
  }

  private finish(): void {
    const rate = this.input.train.recovery;
    let drone = 0;
    for (let k = 0; k < this.pkX.length; k++) {
      if (this.pkState[k] === 2) continue;
      drone += this.pkV[k] * rate;
    }
    this.collectedDrones = drone;
    this.events.push({ t: 'drones' });
    this.phase = 'done';
    this.events.push({ t: 'end' });
  }
}
