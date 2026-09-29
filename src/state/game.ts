// 게임 진행 상태와 행동. 렌더러와 무관하며 Node(밸런스 봇)에서도 그대로 돈다.
import { M, MATERIALS } from '../data/materials';
import { STAGES, stageById } from '../data/stages';
import type { StageDef } from '../data/stageTypes';
import { CARS, CHIP_ORDER, type CarKind, type ChipKind, type LocoKind } from '../data/trains';
import { RNG, hashSeed } from '../sim/rng';
import { Sim, buildStageGrid } from '../sim/sim';
import type { RunInput, RunResult, TrainConfig } from '../sim/types';
import {
  DRONE_COSTS, DRONE_RATES, FREIGHT_COSTS, FREIGHT_RATES, MAX_CAR_LEVEL, MAX_ENGINE, MAX_REDLINE,
  PERFECT_BONUS, REDLINE_COSTS, SCOPE_COST, carLevelCost, engineCost,
} from './economy';

export const SAVE_VERSION = 1;

export interface HighlightRec {
  id: number;
  input: RunInput;
  score: number;
  stageName: string;
  reactions: number;
  pct: number;
  redline: boolean;
  at: number;
}

export interface SaveData {
  version: number;
  createdAt: number;
  scrap: number;
  totalScrap: number;
  cars: CarKind[];
  carLevels: Partial<Record<CarKind, number>>;
  locos: LocoKind[];
  loco: LocoKind;
  consist: CarKind[];
  slots: number;
  chipSlots: number;
  chips: ChipKind[];
  equipped: ChipKind[];
  engineLevel: number;
  redlineLevel: number;
  droneLevel: number;
  freightLevel: number;
  scope: boolean;
  cleared: string[];
  current: string;
  lastEntry: Record<string, number>;
  bestScrap: Record<string, number>;
  attempts: Record<string, number>;
  runCounter: number;
  pity: number;
  nextSeed: number;
  nextRare: number;
  finalGrid?: { mat: number[]; hp: number[] };
  finalLaunches: number;
  /** 스테이지별 누적 코어 균열 */
  coreCarry: Record<string, number>;
  highlights: HighlightRec[];
  lastRun?: HighlightRec;
  stats: { launches: number; destroyed: number; bestReactions: number; redlines: number; playMs: number; perfects: number };
  ended: boolean;
  seenIntro: string[];
  tutorial: number;
}

export interface Storage {
  load(): string | null;
  save(s: string): void;
}

export interface LaunchOutcome {
  input: RunInput;
  result: RunResult;
  base: number;
  perfectBonus: number;
  freight: number;
  firstClearScrap: number;
  chip?: ChipKind;
  dupScrap: number;
  total: number;
  firstClear: boolean;
  unlockCars: CarKind[];
  unlockLocos: LocoKind[];
  carSlot: boolean;
  chipSlot: boolean;
  nextStage?: string;
  ending: boolean;
  heartLeftPct?: number;
  /** 최종 요새: 모체가 다시 쌓은 셀 인덱스 */
  regrown?: number[];
  carryBefore?: number;
  carryAfter?: number;
}

/** 실패한 출발의 코어 피해 중 다음 출발로 이어지는 비율 */
export const CARRY_RATE = 0.5;

/**
 * 모체 심장 주위에 반응성 껍데기를 다시 쌓는다.
 * 안쪽부터 얼음 → 변압기/연료 반응층 → 장갑. 심장이 약할수록 얇다.
 */
export function regrowShell(st: StageDef, g: { mat: number[]; hp: number[] }, heartRatio: number): number[] {
  const W = st.W;
  const H = st.H;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = 0; i < g.mat.length; i++) {
    if (g.mat[i] === M.HEART) {
      sx += (i % W) + 0.5;
      sy += Math.floor(i / W) + 0.5;
      n++;
    }
  }
  if (n === 0) return [];
  const cx = sx / n;
  const cy = sy / n;
  const R = 4.2 + 3.2 * Math.max(0, Math.min(1, heartRatio));
  const out: number[] = [];
  const hpOf: Record<number, number> = { [M.ICE]: 8, [M.TRANSFORMER]: 20, [M.FUEL]: 6, [M.ARMOR]: 70 };
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const i = r * W + c;
      if (g.mat[i] !== M.EMPTY) continue;
      const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy);
      if (d > R) continue;
      let m: number;
      if (d < 3.1) m = M.ICE;
      else if (d < 4.2) m = (c + r) % 3 === 0 ? M.TRANSFORMER : M.FUEL;
      else m = M.ARMOR;
      g.mat[i] = m;
      g.hp[i] = hpOf[m];
      out.push(i);
    }
  }
  return out;
}

export function freshSave(): SaveData {
  return {
    version: SAVE_VERSION,
    createdAt: Date.now(),
    scrap: 0,
    totalScrap: 0,
    cars: ['tnt'],
    carLevels: { tnt: 1 },
    locos: ['ironhorse'],
    loco: 'ironhorse',
    consist: ['tnt'],
    slots: 2,
    chipSlots: 1,
    chips: [],
    equipped: [],
    engineLevel: 0,
    redlineLevel: 0,
    droneLevel: 0,
    freightLevel: 0,
    scope: false,
    cleared: [],
    current: STAGES[0].id,
    lastEntry: {},
    bestScrap: {},
    attempts: {},
    runCounter: 0,
    pity: 0,
    nextSeed: 12345,
    nextRare: -1,
    finalLaunches: 0,
    coreCarry: {},
    highlights: [],
    stats: { launches: 0, destroyed: 0, bestReactions: 0, redlines: 0, playMs: 0, perfects: 0 },
    ended: false,
    seenIntro: [],
    tutorial: 0,
  };
}

/** 저장 데이터 이전: 누락 필드를 기본값으로 채운다 */
export function migrate(raw: unknown): SaveData {
  const base = freshSave();
  if (!raw || typeof raw !== 'object') return base;
  const d = raw as Partial<SaveData>;
  const out: SaveData = { ...base, ...d, stats: { ...base.stats, ...(d.stats ?? {}) } } as SaveData;
  out.version = SAVE_VERSION;
  // 안전 검사
  if (!STAGES.some((s) => s.id === out.current)) out.current = STAGES[0].id;
  out.cars = (out.cars ?? []).filter((c) => c in CARS);
  if (!out.cars.includes('tnt')) out.cars.unshift('tnt');
  out.consist = (out.consist ?? []).filter((c) => out.cars.includes(c)).slice(0, out.slots);
  out.equipped = (out.equipped ?? []).filter((c) => out.chips.includes(c)).slice(0, out.chipSlots);
  if (!out.locos.includes(out.loco)) out.loco = 'ironhorse';
  for (const c of out.cars) if (!out.carLevels[c]) out.carLevels[c] = 1;
  if (!Array.isArray(out.highlights)) out.highlights = [];
  if (!out.coreCarry || typeof out.coreCarry !== 'object') out.coreCarry = {};
  return out;
}

export class Game {
  data: SaveData;
  private storage?: Storage;
  lastSaveError: string | null = null;

  constructor(storage?: Storage, data?: SaveData) {
    this.storage = storage;
    if (data) this.data = data;
    else {
      let loaded: SaveData | null = null;
      try {
        const s = storage?.load();
        if (s) loaded = migrate(JSON.parse(s));
      } catch {
        loaded = null;
      }
      this.data = loaded ?? freshSave();
    }
    if (this.data.nextRare === -1 && this.data.runCounter === 0) this.rollNext();
  }

  save(): void {
    if (!this.storage) return;
    try {
      this.storage.save(JSON.stringify(this.data));
      this.lastSaveError = null;
    } catch (e) {
      this.lastSaveError = String(e);
    }
  }

  reset(): void {
    this.data = freshSave();
    this.rollNext();
    this.save();
  }

  // ------------------------------------------------------------------ 조회
  stage(): StageDef {
    return stageById(this.data.current);
  }

  stageIndex(id: string): number {
    return STAGES.findIndex((s) => s.id === id);
  }

  isCleared(id: string): boolean {
    return this.data.cleared.includes(id);
  }

  isUnlocked(id: string): boolean {
    const idx = this.stageIndex(id);
    if (idx <= 0) return true;
    return this.isCleared(STAGES[idx - 1].id) || this.isCleared(id);
  }

  /** 아직 깨지 않은 첫 스테이지 */
  frontier(): StageDef {
    return STAGES.find((s) => !this.isCleared(s.id)) ?? STAGES[STAGES.length - 1];
  }

  carLevel(k: CarKind): number {
    return this.data.carLevels[k] ?? 1;
  }

  trainConfig(): TrainConfig {
    const d = this.data;
    return {
      loco: d.loco,
      cars: d.consist.map((k) => ({ kind: k, level: this.carLevel(k) })),
      chips: d.equipped.slice(),
      engineLevel: d.engineLevel,
      redlineLevel: d.redlineLevel,
      recovery: DRONE_RATES[d.droneLevel],
    };
  }

  freightIncome(): number {
    const rate = FREIGHT_RATES[this.data.freightLevel];
    if (rate <= 0) return 0;
    let sum = 0;
    for (const id of this.data.cleared) {
      if (id === this.data.current) continue;
      sum += this.data.bestScrap[id] ?? 0;
    }
    return Math.round(sum * rate);
  }

  finalHeartPct(): number {
    const st = stageById('final');
    const g = this.data.finalGrid;
    const base = buildStageGrid(st);
    const full = MATERIALS[M.HEART].hp;
    let total = 0;
    let left = 0;
    for (let i = 0; i < base.length; i++) if (base[i] === M.HEART) total += full;
    if (!g) return 1;
    for (let i = 0; i < g.mat.length; i++) if (g.mat[i] === M.HEART) left += g.hp[i];
    return total > 0 ? Math.min(1, left / total) : 0;
  }

  // ------------------------------------------------------------------ 편성
  setStage(id: string): boolean {
    if (!this.isUnlocked(id)) return false;
    if (this.data.current !== id) {
      this.data.current = id;
      this.rollNext();
      this.save();
    }
    return true;
  }

  setLoco(k: LocoKind): void {
    if (!this.data.locos.includes(k)) return;
    this.data.loco = k;
    this.save();
  }

  setConsist(list: CarKind[]): void {
    const seen = new Set<CarKind>();
    const out: CarKind[] = [];
    for (const k of list) {
      if (!this.data.cars.includes(k) || seen.has(k)) continue;
      seen.add(k);
      out.push(k);
      if (out.length >= this.data.slots) break;
    }
    this.data.consist = out;
    this.save();
  }

  toggleCar(k: CarKind): void {
    const c = this.data.consist.slice();
    const i = c.indexOf(k);
    if (i >= 0) c.splice(i, 1);
    else if (c.length < this.data.slots) c.push(k);
    this.setConsist(c);
  }

  moveCar(from: number, to: number): void {
    const c = this.data.consist.slice();
    if (from < 0 || from >= c.length || to < 0 || to >= c.length) return;
    const [x] = c.splice(from, 1);
    c.splice(to, 0, x);
    this.setConsist(c);
  }

  toggleChip(k: ChipKind): void {
    const e = this.data.equipped.slice();
    const i = e.indexOf(k);
    if (i >= 0) e.splice(i, 1);
    else if (this.data.chips.includes(k) && e.length < this.data.chipSlots) e.push(k);
    this.data.equipped = e;
    this.save();
  }

  // ------------------------------------------------------------------ 구매
  private spend(cost: number): boolean {
    if (!isFinite(cost) || this.data.scrap < cost) return false;
    this.data.scrap -= cost;
    return true;
  }

  engineNextCost(): number {
    return this.data.engineLevel >= MAX_ENGINE ? Infinity : engineCost(this.data.engineLevel);
  }
  buyEngine(): boolean {
    if (!this.spend(this.engineNextCost())) return false;
    this.data.engineLevel++;
    this.save();
    return true;
  }

  carNextCost(k: CarKind): number {
    const lv = this.carLevel(k);
    return lv >= MAX_CAR_LEVEL ? Infinity : carLevelCost(k, lv);
  }
  buyCarLevel(k: CarKind): boolean {
    if (!this.data.cars.includes(k)) return false;
    if (!this.spend(this.carNextCost(k))) return false;
    this.data.carLevels[k] = this.carLevel(k) + 1;
    this.save();
    return true;
  }

  droneNextCost(): number {
    return DRONE_COSTS[this.data.droneLevel] ?? Infinity;
  }
  buyDrone(): boolean {
    if (!this.spend(this.droneNextCost())) return false;
    this.data.droneLevel++;
    this.save();
    return true;
  }

  freightAvailable(): boolean {
    return this.isCleared('y3');
  }
  freightNextCost(): number {
    if (!this.freightAvailable()) return Infinity;
    return FREIGHT_COSTS[this.data.freightLevel] ?? Infinity;
  }
  buyFreight(): boolean {
    if (!this.spend(this.freightNextCost())) return false;
    this.data.freightLevel++;
    this.save();
    return true;
  }

  redlineNextCost(): number {
    return this.data.redlineLevel >= MAX_REDLINE ? Infinity : REDLINE_COSTS[this.data.redlineLevel];
  }
  buyRedline(): boolean {
    if (!this.spend(this.redlineNextCost())) return false;
    this.data.redlineLevel++;
    this.save();
    return true;
  }

  scopeCost(): number {
    return this.data.scope || !this.isCleared('y1') ? Infinity : SCOPE_COST;
  }
  buyScope(): boolean {
    if (!this.spend(this.scopeCost())) return false;
    this.data.scope = true;
    this.save();
    return true;
  }

  // ------------------------------------------------------------------ 출발
  /** 다음 출발의 시드와 희귀 화물 위치를 정한다 */
  rollNext(): void {
    const d = this.data;
    const st = this.stage();
    d.nextSeed = hashSeed(d.createdAt, d.runCounter, st.id) || 1;
    const rng = new RNG(d.nextSeed ^ 0x5bd1e995);
    d.nextRare = -1;
    if (st.rareChance <= 0) return;
    const chance = st.rareChance + 0.25 * d.pity;
    if (rng.next() >= chance) return;
    const mat = st.persistent && d.finalGrid ? Uint8Array.from(d.finalGrid.mat) : buildStageGrid(st);
    const crates: number[] = [];
    const others: number[] = [];
    for (let i = 0; i < mat.length; i++) {
      if (mat[i] === M.CRATE) crates.push(i);
      else if (mat[i] === M.BRICK || mat[i] === M.CONCRETE || mat[i] === M.WOOD || mat[i] === M.ICE) others.push(i);
    }
    const pool = crates.length >= 3 ? crates : crates.concat(others);
    if (pool.length === 0) return;
    d.nextRare = pool[rng.int(pool.length)];
  }

  prepareInput(entry: number): RunInput {
    const st = this.stage();
    const d = this.data;
    const input: RunInput = {
      stageId: st.id,
      entry: Math.max(0, Math.min(st.entries.length - 1, entry)),
      train: this.trainConfig(),
      seed: d.nextSeed,
      rareCell: d.nextRare,
    };
    if (!st.persistent && !this.isCleared(st.id) && d.coreCarry[st.id]) input.coreCarry = d.coreCarry[st.id];
    if (st.persistent && d.finalGrid) input.grid = { mat: d.finalGrid.mat.slice(), hp: d.finalGrid.hp.slice() };
    return input;
  }

  /** 헤드리스로 결과를 계산하고 즉시 저장에 반영한다 (중간 종료해도 보상 중복/유실 없음) */
  launch(entry: number): LaunchOutcome {
    const st = this.stage();
    const d = this.data;
    const input = this.prepareInput(entry);
    const sim = new Sim(st, input);
    const result = sim.runToEnd();

    const base = result.scrap;
    const perfectBonus = result.perfect ? Math.round(base * PERFECT_BONUS) : 0;
    const freight = this.freightIncome();
    const firstClear = result.coreDestroyed && !this.isCleared(st.id);
    const out: LaunchOutcome = {
      input, result, base, perfectBonus, freight, firstClearScrap: 0, dupScrap: 0, total: 0, firstClear,
      unlockCars: [], unlockLocos: [], carSlot: false, chipSlot: false, ending: false,
    };

    // 코어 균열 누적: 구조물은 다시 세워지지만 코어 피해의 절반은 남는다
    if (!st.persistent && !result.coreDestroyed && !this.isCleared(st.id)) {
      const before = d.coreCarry[st.id] ?? 0;
      const dealt = Math.max(0, 1 - before - result.coreLeft);
      out.carryBefore = before;
      d.coreCarry[st.id] = Math.min(0.9, before + dealt * CARRY_RATE);
      out.carryAfter = d.coreCarry[st.id];
    }

    if (firstClear) {
      const fc = st.firstClear;
      d.cleared.push(st.id);
      delete d.coreCarry[st.id];
      out.firstClearScrap = fc.scrap;
      for (const k of fc.unlockCars ?? []) {
        if (!d.cars.includes(k)) {
          d.cars.push(k);
          d.carLevels[k] = d.carLevels[k] ?? 1;
          out.unlockCars.push(k);
          if (d.consist.length < d.slots) d.consist.push(k);
        }
      }
      for (const k of fc.unlockLocos ?? []) {
        if (!d.locos.includes(k)) {
          d.locos.push(k);
          out.unlockLocos.push(k);
        }
      }
      if (fc.carSlot) {
        d.slots = Math.min(7, d.slots + 1);
        out.carSlot = true;
      }
      if (fc.chipSlot) {
        d.chipSlots = Math.min(3, d.chipSlots + 1);
        out.chipSlot = true;
      }
      const idx = this.stageIndex(st.id);
      if (idx + 1 < STAGES.length) out.nextStage = STAGES[idx + 1].id;
    }

    if (result.rareFound) {
      const rng = new RNG(input.seed ^ 0x2545f491);
      const missing = CHIP_ORDER.filter((c) => !d.chips.includes(c));
      if (missing.length > 0) {
        // 앞쪽 칩일수록 먼저 나오도록 가중 (초반에 이해하기 쉬운 칩부터)
        const pick = missing[Math.min(missing.length - 1, Math.floor(rng.next() * Math.min(3, missing.length)))];
        d.chips.push(pick);
        out.chip = pick;
        if (d.equipped.length < d.chipSlots) d.equipped.push(pick);
      } else {
        out.dupScrap = Math.round(st.scrapMult * 250);
      }
      d.pity = 0;
    } else if (input.rareCell < 0) {
      d.pity++;
    }

    if (st.persistent) {
      if (result.finalMat && result.finalHp) {
        d.finalGrid = { mat: result.finalMat, hp: result.finalHp };
        if (!result.heartDestroyed) out.regrown = regrowShell(st, d.finalGrid, result.coreLeft);
      }
      d.finalLaunches++;
      if (result.heartDestroyed) {
        out.ending = true;
        d.ended = true;
        if (!d.cleared.includes(st.id)) d.cleared.push(st.id);
      }
      out.heartLeftPct = this.finalHeartPct();
    }

    out.total = base + perfectBonus + freight + out.firstClearScrap + out.dupScrap;
    d.scrap += out.total;
    d.totalScrap += out.total;
    d.bestScrap[st.id] = Math.max(d.bestScrap[st.id] ?? 0, base);
    d.attempts[st.id] = (d.attempts[st.id] ?? 0) + 1;
    d.lastEntry[st.id] = input.entry;
    d.stats.launches++;
    d.stats.destroyed += result.destroyed;
    d.stats.bestReactions = Math.max(d.stats.bestReactions, result.reactions);
    if (result.redline) d.stats.redlines++;
    if (result.perfect) d.stats.perfects++;

    // 하이라이트 기록
    const rec: HighlightRec = {
      id: d.runCounter,
      input,
      score: result.showScore,
      stageName: st.name,
      reactions: result.reactions,
      pct: result.pct,
      redline: result.redline,
      at: Date.now(),
    };
    d.lastRun = rec;
    const hl = d.highlights.filter((h) => h.id !== rec.id);
    hl.push(rec);
    hl.sort((a, b) => b.score - a.score);
    // 지속 구조물 기록은 크기가 크므로 최대 2개만
    let finals = 0;
    d.highlights = hl.filter((h) => {
      if (h.input.grid) {
        finals++;
        return finals <= 2;
      }
      return true;
    }).slice(0, 5);

    d.runCounter++;
    if (out.ending) {
      // 엔딩 후 최종 구조물은 다시 세워진다 (자유 선로)
      d.finalGrid = undefined;
    }
    this.rollNext();
    this.save();
    return out;
  }
}
