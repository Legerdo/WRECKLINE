// 월드 씬: 시뮬레이션 상태를 그대로 그리는 렌더러. 판정은 전부 Sim이 소유한다.
import Phaser from 'phaser';
import { M, MATERIALS, mat } from '../data/materials';
import { zone } from '../data/stages';
import type { StageDef } from '../data/stageTypes';
import { audio } from '../audio/audio';
import { CAR_LEN, DT, F_BURN, F_FILM, F_FROZEN, F_OVERLOAD, HALF_H, LOCO_LEN, Sim } from '../sim/sim';
import type { RunInput, SimEvent } from '../sim/types';
import type { Settings } from '../settings';
import { Director } from './director';
import { handleEvent } from './effects';
import { FxLayer } from './fx';
import { P } from './palette';
import { PK, Particles } from './particles';
import { BODY_TOP, CELL, CONN_DOT, CONN_H, CONN_V, CONN_X, TILE_KEY, UNIT_H, bgKey, ensureSky, generateTextures, tileFrame } from './textures';

export type Mode = 'none' | 'idle' | 'run' | 'post';

export interface PlayOpts {
  replay?: boolean;
  onEnd?: () => void;
}

interface Flyer {
  x: number;
  y: number;
  sx: number;
  sy: number;
  car: number;
  t: number;
  dur: number;
  v: number;
  img: Phaser.GameObjects.Image;
  toHud?: boolean;
}

interface RailVis {
  rail: Phaser.GameObjects.TileSprite;
  trestle?: Phaser.GameObjects.TileSprite;
  zone: Phaser.GameObjects.Zone;
  num: Phaser.GameObjects.Text;
  hint: Phaser.GameObjects.Text;
  y: number;
}

const FRAME = Array.from({ length: 19 * 12 }, (_, i) => String(i));
const TINT_FROZEN = 0xa8e8ff;
const TINT_BURN = 0xffb27a;

/** 화면 고정 레이어: 텍스처 생성도 여기서 먼저 한다 */
export class OverlayScene extends Phaser.Scene {
  constructor() {
    super({ key: 'overlay', active: true });
  }
  create(): void {
    generateTextures(this);
  }
}

export class WorldScene extends Phaser.Scene {
  stage!: StageDef;
  sim!: Sim;
  mode: Mode = 'none';
  replay = false;
  settings!: Settings;
  portrait = false;

  // 레이어
  particles!: Particles;
  fx!: FxLayer;
  dir!: Director;
  private sky!: Phaser.GameObjects.Image;
  private far0!: Phaser.GameObjects.TileSprite;
  private far1!: Phaser.GameObjects.TileSprite;
  private haze!: Phaser.GameObjects.Rectangle;
  private ground!: Phaser.GameObjects.TileSprite;
  private groundTop!: Phaser.GameObjects.TileSprite;
  private bedrock!: Phaser.GameObjects.TileSprite;
  private rails: RailVis[] = [];
  private overlay!: Phaser.GameObjects.Graphics;
  private previewG!: Phaser.GameObjects.Graphics;
  private cellImgs: Phaser.GameObjects.Image[] = [];
  private cellFrame = new Int16Array(0);
  private cellTint = new Uint32Array(0);
  private chunkImgs: Phaser.GameObjects.Image[] = [];
  private pickImgs: Phaser.GameObjects.Image[] = [];
  private flyers: Flyer[] = [];
  private flyPool: Phaser.GameObjects.Image[] = [];
  private locoSpr!: Phaser.GameObjects.Image;
  private carSprs: Phaser.GameObjects.Image[] = [];
  private projSprs = new Map<number, Phaser.GameObjects.Image>();
  private drones: Phaser.GameObjects.Image[] = [];
  chainText!: Phaser.GameObjects.Text;
  bannerText!: Phaser.GameObjects.Text;
  private bannerT = 9;
  private chainT = 9;
  private chainBase = 1;
  private tallyText!: Phaser.GameObjects.Text;
  private caption?: Phaser.GameObjects.Text;

  // 시간 제어
  private acc = 0;
  hitstop = 0;
  private slowT = 0;
  private slowF = 1;
  private quiet = 0;
  fast = false;
  private preRoll = 0;
  private postT = 0;
  private endFired = false;
  private playOpts: PlayOpts = {};
  entry = 0;
  jolt: number[] = [];
  joltDelay: number[] = [];
  locoFlash = 0;
  carFlash: number[] = [];
  /** 최근 사건 초점 (월드 px) */
  actX = 0;
  actY = 0;
  actW = 0;
  preview: { pts: number[]; stops: number[] } | null = null;
  destroyThisFrame = 0;
  private wheelDist = 0;
  private t = 0;

  // 콜백
  onEntry: (i: number) => void = () => {};
  onCollect: (v: number) => void = () => {};
  onGauge: (ratio: number, redline: boolean) => void = () => {};
  onSimEvent: (ev: SimEvent) => void = () => {};
  onReady: () => void = () => {};

  constructor() {
    super({ key: 'world', active: true });
  }

  create(): void {
    const ov = this.scene.get('overlay');
    this.scene.bringToTop('overlay');
    this.sky = this.add.image(0, 0, ensureSky(this, 'yard', 640, 360)).setOrigin(0).setScrollFactor(0).setDepth(0);
    this.far0 = this.add.tileSprite(0, 0, 640, 150, bgKey('yard', 'far0')).setOrigin(0).setScrollFactor(0).setDepth(1);
    this.haze = this.add.rectangle(0, 0, 640, 40, P.white, 0.15).setOrigin(0).setScrollFactor(0).setDepth(2);
    this.far1 = this.add.tileSprite(0, 0, 640, 150, bgKey('yard', 'far1')).setOrigin(0).setScrollFactor(0).setDepth(3);
    this.ground = this.add.tileSprite(0, 0, 10, 10, bgKey('yard', 'ground')).setOrigin(0).setDepth(10);
    this.groundTop = this.add.tileSprite(0, 0, 10, 8, bgKey('yard', 'gtop')).setOrigin(0).setDepth(10);
    this.bedrock = this.add.tileSprite(0, 0, 10, 10, 'bedrock').setOrigin(0).setDepth(12);
    this.overlay = this.add.graphics().setDepth(22);
    this.previewG = this.add.graphics().setDepth(70);
    this.particles = new Particles(this, 4500, 50);
    this.fx = new FxLayer(this, 60);
    this.dir = new Director(this, ov);
    this.locoSpr = this.add.image(0, 0, 'loco_ironhorse_0').setDepth(41).setOrigin(0.5, (BODY_TOP + 6) / UNIT_H);
    this.chainText = ov.add
      .text(0, 0, '', { fontFamily: 'Galmuri11', fontSize: '12px', color: '#ffffff', fontStyle: 'bold' })
      .setOrigin(0.5, 0).setDepth(150).setStroke('#181425', 4).setAlpha(0);
    this.bannerText = ov.add
      .text(0, 0, '', { fontFamily: 'Galmuri11', fontSize: '24px', color: '#ffffff', fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(151).setStroke('#181425', 5).setAlpha(0);
    this.tallyText = ov.add
      .text(0, 0, '', { fontFamily: 'Galmuri11', fontSize: '24px', color: '#fee761', fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(152).setStroke('#181425', 5).setAlpha(0);
    this.caption = ov.add
      .text(0, 0, '', { fontFamily: 'Galmuri11', fontSize: '12px', color: '#c0cbdc', align: 'center' })
      .setOrigin(0.5).setDepth(149).setStroke('#181425', 3).setVisible(false);
    this.scale.on('resize', () => this.layoutScreen());
    this.layoutScreen();
    this.onReady();
  }

  applySettings(s: Settings): void {
    this.settings = s;
    if (!this.dir) return;
    this.dir.shakeScale = s.reducedMotion ? 0 : s.shake;
    this.dir.flashScale = s.flash;
    this.dir.reduced = s.reducedMotion;
    this.particles.density = s.particles;
    this.fx.enabledLabels = s.labels;
  }

  // ------------------------------------------------------------------ 화면 배치
  private layoutScreen(): void {
    const cam = this.cameras.main;
    const w = this.scale.gameSize.width;
    const h = this.scale.gameSize.height;
    cam.setSize(w, h);
    this.dir?.resize();
    this.sky.setTexture(ensureSky(this, this.stage?.zone ?? 'yard', w, h)).setDisplaySize(w, h);
    this.far0.setSize(w, 150);
    this.far1.setSize(w, 150);
    this.haze.setSize(w, 40);
    if (this.portrait) {
      this.chainText.setPosition(w / 2, h * 0.68);
      this.bannerText.setPosition(w / 2, h * 0.22);
      this.tallyText.setPosition(w / 2, h * 0.8);
    } else {
      this.chainText.setPosition(w / 2, 34);
      this.bannerText.setPosition(w / 2, h * 0.36);
      this.tallyText.setPosition(w / 2, h * 0.5);
    }
    this.caption?.setPosition(w / 2, h * 0.92).setVisible(this.portrait && this.replay);
  }

  setPortrait(on: boolean): void {
    if (this.portrait === on) return;
    this.portrait = on;
    this.scale.setGameSize(on ? 360 : 640, on ? 640 : 360);
    this.layoutScreen();
    this.applyZoom();
    if (this.stage) this.dir.snap(...this.idleFocus());
  }

  private get camW(): number {
    return this.cameras.main.width;
  }
  private get camH(): number {
    return this.cameras.main.height;
  }
  /** 월드 기준 화면 크기 (배율 반영) */
  private get viewW(): number {
    return this.cameras.main.width / (this.dir?.baseZoom ?? 1);
  }
  private get viewH(): number {
    return this.cameras.main.height / (this.dir?.baseZoom ?? 1);
  }

  // ------------------------------------------------------------------ 구조물
  /** 대기 상태로 스테이지와 열차를 보여준다 */
  showStage(stage: StageDef, input: RunInput, opts: { preview?: boolean; grown?: number[] } = {}): void {
    const newStage = !this.stage || this.stage.id !== stage.id || this.cellImgs.length !== stage.W * stage.H;
    this.stage = stage;
    this.mode = 'idle';
    this.replay = false;
    this.fast = false;
    this.endFired = false;
    this.entry = input.entry;
    this.sim = new Sim(stage, input);
    if (newStage) this.buildStage();
    this.clearRunVisuals();
    this.syncGrid(true);
    this.syncTrain(0);
    this.updateRails();
    this.preview = opts.preview ? this.computePreview(input) : null;
    this.drawPreview();
    if (opts.grown?.length) {
      this.fx.cells(opts.grown, stage.W, P.hot, 1.2);
      this.fx.label((stage.W * CELL) / 2, 30, '모체가 껍데기를 재생했다', P.pink, { key: 'regrow', dur: 1.6 });
    }
    this.dir.redline(false);
    this.chainText.setAlpha(0);
    this.tallyText.setAlpha(0);
    audio.intensity = 0;
    audio.zone = stage.zone;
    const [fx, fy] = this.idleFocus();
    if (newStage) this.dir.snap(fx, fy);
    else this.dir.focus(fx, fy);
    this.dir.follow = 3;
    this.onGauge(0, false);
  }

  /** 편성/선로만 바뀐 경우 */
  refreshIdle(input: RunInput, previewOn: boolean): void {
    if (this.mode !== 'idle') return;
    this.entry = input.entry;
    this.sim = new Sim(this.stage, input);
    this.syncGrid(true);
    this.syncTrain(0);
    this.updateRails();
    this.preview = previewOn ? this.computePreview(input) : null;
    this.drawPreview();
  }

  private buildStage(): void {
    const st = this.stage;
    for (const im of this.cellImgs) im.destroy();
    for (const r of this.rails) {
      r.rail.destroy();
      r.trestle?.destroy();
      r.zone.destroy();
      r.num.destroy();
      r.hint.destroy();
    }
    this.rails = [];
    const N = st.W * st.H;
    this.cellImgs = new Array(N);
    this.cellFrame = new Int16Array(N).fill(-1);
    this.cellTint = new Uint32Array(N).fill(0xffffff);
    for (let i = 0; i < N; i++) {
      const im = this.add.image((i % st.W) * CELL, Math.floor(i / st.W) * CELL, TILE_KEY, FRAME[0]).setOrigin(0).setDepth(20).setVisible(false);
      this.cellImgs[i] = im;
    }
    const z = zone(st.zone);
    this.sky.setTexture(ensureSky(this, z.id, this.camW, this.camH)).setDisplaySize(this.camW, this.camH);
    this.far0.setTexture(bgKey(z.id, 'far0'));
    this.far1.setTexture(bgKey(z.id, 'far1'));
    this.haze.setFillStyle(z.palette.haze, 0.16);
    const gy = st.H * CELL;
    const left = -90 * CELL;
    this.groundTop.setTexture(bgKey(z.id, 'gtop')).setPosition(left, gy).setSize((st.W + 130) * CELL, 8);
    this.ground.setTexture(bgKey(z.id, 'ground')).setPosition(left, gy + 8).setSize((st.W + 130) * CELL, 400);
    // 종점 완충벽: 구조물 오른쪽 끝을 막는 강철 격벽
    this.bedrock.setPosition(st.W * CELL, -6 * CELL).setSize(20, gy + 6 * CELL);
    this.particles.groundY = gy;
    this.particles.solidAt = (x, y) => {
      const c = Math.floor(x / CELL);
      const r = Math.floor(y / CELL);
      if (c < 0 || r < 0 || c >= st.W || r >= st.H) return false;
      return this.sim.mat[r * st.W + c] !== M.EMPTY;
    };
    // 작은 구조물은 정수 2배로 가까이 보여준다
    this.applyZoom();
    st.entries.forEach((e, i) => {
      const ry = (st.H - e) * CELL;
      let trestle: Phaser.GameObjects.TileSprite | undefined;
      if (e > 0) trestle = this.add.tileSprite(left, ry + 4, -left, gy - ry - 4, 'trestle').setOrigin(0).setDepth(9);
      const rail = this.add.tileSprite(left, ry, -left, 6, 'rail').setOrigin(0).setDepth(11);
      const zoneObj = this.add.zone(-40 * CELL, ry - 18, 40 * CELL, 24).setOrigin(0).setInteractive({ useHandCursor: true });
      zoneObj.on('pointerdown', () => {
        if (this.mode === 'idle') this.onEntry(i);
      });
      zoneObj.on('pointerover', () => {
        if (this.mode === 'idle') rail.setTint(P.yellow);
      });
      zoneObj.on('pointerout', () => this.updateRails());
      const num = this.add.text(-3, ry - 9, String(i + 1), { fontFamily: 'Galmuri11', fontSize: '12px', color: '#fee761', fontStyle: 'bold' })
        .setOrigin(1, 0.5).setDepth(72).setStroke('#181425', 3);
      const hint = this.add.text(-14, ry - 26, '', { fontFamily: 'Galmuri11', fontSize: '12px', color: '#ffffff' })
        .setOrigin(1, 0.5).setDepth(72).setStroke('#181425', 3);
      this.rails.push({ rail, trestle, zone: zoneObj, num, hint, y: ry });
    });
    this.applyZoom();
  }

  /** 작은 구조물은 정수 2배로 가까이 보여준다 (픽셀 크기 균일 유지) */
  private applyZoom(): void {
    const st = this.stage;
    if (!st) return;
    const fits2 = this.portrait
      ? st.W * CELL * 2 <= this.camW * 1.12 && st.H * CELL * 2 + 70 <= this.camH
      : st.W * CELL * 2 + 16 * CELL * 2 <= this.camW && st.H * CELL * 2 + 70 <= this.camH;
    const z = fits2 ? 2 : 1;
    this.dir.baseZoom = z;
    this.fx.labelScale = 1 / z;
    for (const r of this.rails) {
      r.num.setScale(1 / z);
      r.hint.setScale(1 / z);
    }
  }

  /** 진입 선로에서 처음 부딪힐 재질 */
  firstHit(e: number): string {
    const st = this.stage;
    const railY = st.H - st.entries[e];
    const r0 = Math.max(0, Math.floor(railY - HALF_H * 2 + 0.03));
    const r1 = Math.min(st.H - 1, Math.floor(railY - 0.03));
    for (let c = 0; c < st.W; c++)
      for (let r = r1; r >= r0; r--) {
        const m = this.sim.mat[r * st.W + c];
        if (m !== M.EMPTY) return mat(m).name;
      }
    return '빈 선로';
  }

  private updateRails(): void {
    const idle = this.mode === 'idle' && !this.replay;
    this.rails.forEach((r, i) => {
      const sel = i === this.entry;
      r.rail.setTint(sel ? 0xffffff : 0x8b9bb4).setAlpha(sel ? 1 : 0.75);
      r.trestle?.setAlpha(sel ? 1 : 0.55);
      r.num.setVisible(idle).setColor(sel ? '#fee761' : '#8b9bb4');
      r.hint.setVisible(idle && sel).setText(sel ? `첫 충돌: ${this.firstHit(i)}` : '');
    });
  }

  idleFocus(): [number, number] {
    const st = this.stage;
    const sw = st.W * CELL;
    const gy = st.H * CELL;
    let fx: number;
    let fy: number;
    if (this.portrait) {
      // 첫 프레임에 열차 머리와 구조물이 함께 보이도록
      fx = Math.min(sw / 2 - 10, this.viewW / 2 - 70);
      // 지면이 화면 62% 높이에 오도록: 위쪽 절반에 구조물, 아래에 자막 공간
      fy = gy - this.viewH * 0.12;
    } else {
      fx = Math.min(sw / 2 - 70, sw + 20 - this.viewW / 2);
      fx = Math.max(fx, sw + 30 - this.viewW / 2);
      fy = Math.min(gy - this.viewH / 2 + 44 / this.dir.baseZoom + 8, gy / 2 + 10);
    }
    return [fx, fy];
  }

  // ------------------------------------------------------------------ 동기화
  private connVariant(i: number, m: number): number {
    const W = this.stage.W;
    const col = i % W;
    const g = this.sim.mat;
    const h = (col > 0 && g[i - 1] === m) || (col < W - 1 && g[i + 1] === m);
    const v = (i >= W && g[i - W] === m) || (i + W < g.length && g[i + W] === m);
    return h && v ? CONN_X : h ? CONN_H : v ? CONN_V : CONN_DOT;
  }

  private frameFor(i: number, m: number, hp: number): number {
    let v: number;
    let crack: number;
    if (m === M.CORE || m === M.HEART) {
      v = Math.floor(this.t * 6 + i) % 4;
      const r = this.sim.coreRatio();
      crack = r > 0.66 ? 0 : r > 0.33 ? 1 : 2;
    } else {
      v = m === M.PIPE || m === M.CABLE ? this.connVariant(i, m) : this.sim.vis[i];
      const r = hp / MATERIALS[m].hp;
      crack = r > 0.66 ? 0 : r > 0.33 ? 1 : 2;
    }
    return tileFrame(m, v, crack);
  }

  syncGrid(force = false): void {
    const s = this.sim;
    const N = s.N;
    const flick = Math.floor(this.t * 12) % 2 === 0;
    for (let i = 0; i < N; i++) {
      const m = s.mat[i];
      const im = this.cellImgs[i];
      if (m === M.EMPTY) {
        if (this.cellFrame[i] !== -1) {
          im.setVisible(false);
          this.cellFrame[i] = -1;
        }
        continue;
      }
      const f = this.frameFor(i, m, s.hp[i]);
      if (f !== this.cellFrame[i] || force) {
        if (this.cellFrame[i] === -1) im.setVisible(true);
        im.setFrame(FRAME[f]);
        this.cellFrame[i] = f;
      }
      const fl = s.flags[i];
      let tint = 0xffffff;
      if (fl & F_FROZEN) tint = TINT_FROZEN;
      else if (fl & F_BURN) tint = flick ? TINT_BURN : 0xffd9b0;
      else if (fl & F_OVERLOAD) tint = flick ? 0xb8ffff : 0xffffff;
      if (tint !== this.cellTint[i]) {
        if (tint === 0xffffff) im.clearTint();
        else im.setTint(tint);
        this.cellTint[i] = tint;
      }
    }
    // 낙하 덩어리
    let n = 0;
    for (const ch of s.chunks) {
      const dy = ch.dy * CELL;
      for (let k = 0; k < ch.mats.length; k++) {
        const m = ch.mats[k];
        if (m === M.EMPTY) continue;
        let im = this.chunkImgs[n];
        if (!im) {
          im = this.add.image(0, 0, TILE_KEY, FRAME[0]).setOrigin(0).setDepth(21);
          this.chunkImgs[n] = im;
        }
        const v = m === M.CORE || m === M.HEART ? Math.floor(this.t * 6) % 4 : ch.vis[k];
        const r = m === M.CORE || m === M.HEART ? this.sim.coreRatio() : ch.hps[k] / MATERIALS[m].hp;
        im.setFrame(FRAME[tileFrame(m, m === M.PIPE || m === M.CABLE ? CONN_DOT : v, r > 0.66 ? 0 : r > 0.33 ? 1 : 2)]);
        im.setPosition(ch.cols[k] * CELL, Math.round(ch.rows[k] * CELL + dy)).setVisible(true);
        if (ch.flg[k] & F_FROZEN) im.setTint(TINT_FROZEN);
        else im.clearTint();
        n++;
      }
    }
    for (let k = n; k < this.chunkImgs.length; k++) if (this.chunkImgs[k].visible) this.chunkImgs[k].setVisible(false);
  }

  private syncPickups(): void {
    const s = this.sim;
    let n = 0;
    for (let k = 0; k < s.pkX.length; k++) {
      if (s.pkState[k] === 2) continue;
      let im = this.pickImgs[n];
      if (!im) {
        im = this.add.image(0, 0, 'scrap0').setDepth(30);
        this.pickImgs[n] = im;
      }
      im.setTexture(`scrap${k % 4}`);
      im.setPosition(Math.round(s.pkX[k] * CELL), Math.round(s.pkY[k] * CELL)).setVisible(true);
      n++;
    }
    for (let k = n; k < this.pickImgs.length; k++) if (this.pickImgs[k].visible) this.pickImgs[k].setVisible(false);
  }

  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    const s = this.sim;
    const W = s.W;
    for (let i = 0; i < s.N; i++) {
      const fl = s.flags[i];
      if (!(fl & F_FILM) || s.mat[i] !== M.EMPTY) continue;
      const x = (i % W) * CELL;
      const y = Math.floor(i / W) * CELL;
      g.fillStyle(fl & F_BURN ? P.amber : P.rust, fl & F_BURN ? 0.9 : 0.55);
      g.fillRect(x, y + 6, CELL, 2);
    }
  }

  // ------------------------------------------------------------------ 열차
  private unitPose(fx: number, fy: number, rx: number, ry: number, spr: Phaser.GameObjects.Image, dx = 0, dy = 0): void {
    const cx = ((fx + rx) / 2) * CELL + dx;
    const cy = ((fy + ry) / 2) * CELL + dy;
    const vx = fx - rx;
    const vy = fy - ry;
    const back = vx < -0.01;
    spr.setFlipX(back);
    const ang = back ? Math.atan2(-vy, -vx) : Math.atan2(vy, vx);
    // 계단식 회전 (픽셀 흔들림 억제)
    spr.setRotation(Math.round(ang / (Math.PI / 16)) * (Math.PI / 16));
    spr.setPosition(Math.round(cx), Math.round(cy));
  }

  syncTrain(dt: number): void {
    const s = this.sim;
    const t = s.input.train;
    this.wheelDist = s.sLoco;
    const wf = Math.floor(this.wheelDist * 3) % 2;
    this.locoSpr.setTexture(`loco_${t.loco}_${wf}`);
    const lp = s.locoPose();
    let jx = 0;
    if (this.jolt.length) jx = -(this.jolt[0] ?? 0) * s.loco.face;
    this.unitPose(lp.fx, lp.fy, lp.rx, lp.ry, this.locoSpr, jx, 0);
    const red = s.redline && this.mode !== 'idle';
    if (this.locoFlash > 0) this.locoSpr.setTintFill(P.white);
    else if (red) this.locoSpr.setTint(Math.floor(this.t * 14) % 2 ? 0xff7a5a : 0xffc0a0);
    else this.locoSpr.clearTint();
    this.locoFlash = Math.max(0, this.locoFlash - dt);
    while (this.carSprs.length < s.cars.length) this.carSprs.push(this.add.image(0, 0, 'car_tnt_0').setDepth(40).setOrigin(0.5, (BODY_TOP + 6) / UNIT_H));
    for (let k = 0; k < this.carSprs.length; k++) {
      const spr = this.carSprs[k];
      const c = s.cars[k];
      if (!c || !c.attached) {
        spr.setVisible(false);
        continue;
      }
      spr.setVisible(true).setTexture(`car_${c.kind}_${wf}`);
      const p = s.carPose(c);
      // 연결부 반동
      let j = 0;
      if (this.joltDelay[k + 1] !== undefined) {
        if (this.joltDelay[k + 1] > 0) this.joltDelay[k + 1] -= dt;
        else j = this.jolt[k + 1] ?? 0;
      }
      this.unitPose(p.fx, p.fy, p.rx, p.ry, spr, -j * s.loco.face, 0);
      if ((this.carFlash[k] ?? 0) > 0) {
        spr.setTintFill(P.white);
        this.carFlash[k] -= dt;
      } else if (red) spr.setTint(0xffd0c0);
      else spr.clearTint();
    }
    // 반동 감쇠
    for (let k = 0; k < this.jolt.length; k++) {
      if ((this.joltDelay[k] ?? 0) > 0 && k > 0) continue;
      this.jolt[k] = (this.jolt[k] ?? 0) * Math.max(0, 1 - dt * 9);
    }
    // 투사체
    const alive = new Set<number>();
    for (const p of s.projectiles) {
      if (!p.alive) continue;
      alive.add(p.id);
      let spr = this.projSprs.get(p.id);
      if (!spr) {
        const key = p.kind === 'rocket' ? 'rocketp0' : p.kind === 'weight' ? 'weight' : 'drillp';
        spr = this.add.image(0, 0, key).setDepth(42);
        this.projSprs.set(p.id, spr);
      }
      if (p.kind === 'rocket') spr.setTexture(`rocketp${Math.floor(this.t * 20) % 2}`);
      if (p.kind !== 'weight') spr.setRotation(Math.atan2(p.vy, p.vx));
      spr.setPosition(Math.round(p.x * CELL), Math.round(p.y * CELL));
      if (this.mode === 'run' && dt > 0) {
        const bx = p.x * CELL - Math.cos(Math.atan2(p.vy, p.vx)) * 6;
        const by = p.y * CELL - Math.sin(Math.atan2(p.vy, p.vx)) * 6;
        if (p.kind === 'rocket') {
          this.particles.burst(PK.FIRE, bx, by, 2, 30, P.orange, { color2: P.choco, life: 0.3, size: 2, dir: Math.atan2(-p.vy, -p.vx), spread: 0.8 });
          this.particles.burst(PK.SMOKE, bx, by, 0.6, 10, P.silver, { color2: P.slate, life: 0.8, size: 3 });
        } else if (p.kind === 'drill') this.particles.burst(PK.SPARK, bx, by, 1, 60, P.yellow, { color2: P.orange, life: 0.2 });
      }
    }
    for (const [id, spr] of this.projSprs) {
      if (!alive.has(id)) {
        spr.destroy();
        this.projSprs.delete(id);
      }
    }
  }

  /** 객차 중심 (월드 px). 떨어져 나간 객차는 기관차 위치 */
  carCenter(ci: number): [number, number] {
    const s = this.sim;
    const c = s.cars[ci];
    if (!c || !c.attached) return [(s.loco.x - LOCO_LEN / 2) * CELL, s.loco.y * CELL];
    const p = s.carPose(c);
    return [p.cx * CELL, p.cy * CELL];
  }

  // ------------------------------------------------------------------ 궤도 예측
  computePreview(input: RunInput): { pts: number[]; stops: number[] } {
    const sim = new Sim(this.stage, input);
    let guard = 0;
    while (!sim.done && guard++ < 600) {
      sim.step();
      const stopped = sim.events.some((e) => e.t === 'stop');
      sim.events.length = 0;
      if (stopped) break;
    }
    const pts: number[] = [];
    for (let k = 0; k < sim.px.length; k++) if (sim.px[k] > -2) pts.push(sim.px[k] * CELL, sim.py[k] * CELL);
    const stops: number[] = [];
    for (const c of sim.cars) {
      if (!c.attached) continue;
      const p = sim.carPose(c);
      stops.push(p.cx * CELL, p.cy * CELL, c.ci);
    }
    stops.push((sim.loco.x - LOCO_LEN / 2) * CELL, sim.loco.y * CELL, -1);
    return { pts, stops };
  }

  private drawPreview(): void {
    const g = this.previewG;
    g.clear();
    if (!this.preview || this.mode !== 'idle') return;
    const { pts, stops } = this.preview;
    const dash = Math.floor(this.t * 8) % 4;
    for (let k = 0; k + 1 < pts.length; k += 2) {
      if (((k >> 1) + dash) % 4 !== 0) continue;
      g.fillStyle(P.amber, 0.9);
      g.fillRect(Math.round(pts[k]) - 1, Math.round(pts[k + 1]) - 1, 2, 2);
    }
    for (let k = 0; k < stops.length; k += 3) {
      const x = Math.round(stops[k]);
      const y = Math.round(stops[k + 1]);
      const ci = stops[k + 2];
      g.lineStyle(1, ci < 0 ? P.white : P.yellow, 0.9);
      g.strokeRect(x - (ci < 0 ? 12 : 10), y - 6, ci < 0 ? 24 : 20, 12);
    }
  }

  // ------------------------------------------------------------------ 실행
  play(input: RunInput, opts: PlayOpts = {}): void {
    this.playOpts = opts;
    this.replay = !!opts.replay;
    const z = zone(this.stage.zone);
    this.caption?.setText(`폭쇄특급 WRECKLINE\n${z.name} · ${this.stage.name}`);
    this.layoutScreen();
    this.sim = new Sim(this.stage, input);
    this.mode = 'run';
    this.acc = 0;
    this.hitstop = 0;
    this.slowT = 0;
    this.slowF = 1;
    this.quiet = 0;
    this.fast = false;
    this.endFired = false;
    this.postT = 0;
    this.preRoll = 0.3;
    this.jolt = [];
    this.joltDelay = [];
    this.carFlash = [];
    this.actW = 0;
    this.preview = null;
    this.clearRunVisuals();
    this.syncGrid(true);
    this.syncTrain(0);
    this.updateRails();
    this.drawPreview();
    this.chainText.setText('').setAlpha(0);
    this.tallyText.setAlpha(0);
    this.bannerText.setAlpha(0);
    this.bannerT = 9;
    audio.resetCollect();
    audio.intensity = 1;
    audio.lever();
    const lp = this.sim.locoPose();
    this.dir.follow = 3.5;
    this.dir.focus(lp.fx * CELL + 30, lp.fy * CELL - 10);
    this.onGauge(0, false);
  }

  private clearRunVisuals(): void {
    this.particles.clear();
    this.fx.clear();
    for (const f of this.flyers) {
      f.img.setVisible(false);
      this.flyPool.push(f.img);
    }
    this.flyers = [];
    for (const d of this.drones) d.destroy();
    this.drones = [];
    for (const spr of this.projSprs.values()) spr.destroy();
    this.projSprs.clear();
    for (const im of this.chunkImgs) im.setVisible(false);
    for (const im of this.pickImgs) im.setVisible(false);
    this.overlay.clear();
  }

  skip(): void {
    if (this.mode === 'run' || this.mode === 'post') this.fast = true;
  }

  slowmo(factor: number, dur: number): void {
    if (this.fast) return;
    this.slowF = Math.min(this.slowF, factor);
    this.slowT = Math.max(this.slowT, dur);
  }

  stop(dur: number): void {
    if (this.fast) return;
    this.hitstop = Math.max(this.hitstop, dur);
  }

  banner(text: string, color: number): void {
    this.bannerText.setText(text).setColor('#' + color.toString(16).padStart(6, '0')).setAlpha(1).setScale(1.5);
    this.bannerT = 0;
  }

  bumpChain(n: number): void {
    if (n < 3) return;
    const col = this.sim.redline ? '#ff0044' : n >= 50 ? '#f77622' : n >= 20 ? '#feae34' : '#ffffff';
    this.chainText.setText(`연쇄 ×${n}`).setColor(col).setAlpha(1).setScale(1.25 + Math.min(0.75, n / 120));
    this.chainBase = 1 + Math.min(0.75, n / 120);
    this.chainT = 0;
  }

  /** 수집 비행체 */
  fly(x: number, y: number, car: number, v: number, toHud = false): void {
    const img = this.flyPool.pop() ?? this.add.image(0, 0, 'scrap2').setDepth(45);
    img.setTexture(v > 30 ? 'scrap2' : `scrap${Math.floor(Math.random() * 4)}`).setVisible(true).setPosition(x, y);
    this.flyers.push({ x, y, sx: x, sy: y, car, t: 0, dur: toHud ? 0.5 + Math.random() * 0.35 : 0.22 + Math.random() * 0.12, v, img, toHud });
  }

  private updateFlyers(dt: number): void {
    const cam = this.cameras.main;
    let w = 0;
    for (const f of this.flyers) {
      f.t += dt;
      const q = Math.min(1, f.t / f.dur);
      let tx: number;
      let ty: number;
      if (f.toHud) {
        tx = cam.worldView.x + 40;
        ty = cam.worldView.y + 12;
      } else [tx, ty] = this.carCenter(f.car);
      const e = q * q;
      const arc = Math.sin(q * Math.PI) * (f.toHud ? 40 : 14);
      f.img.setPosition(Math.round(f.sx + (tx - f.sx) * e), Math.round(f.sy + (ty - f.sy) * e - arc));
      if (q >= 1) {
        f.img.setVisible(false);
        this.flyPool.push(f.img);
        if (!f.toHud) {
          this.onCollect(f.v);
          audio.collect();
          this.particles.burst(PK.SPARK, tx, ty - 4, 1, 40, P.yellow, { color2: P.amber, life: 0.2 });
        }
        continue;
      }
      this.flyers[w++] = f;
    }
    this.flyers.length = w;
  }

  private startPost(): void {
    this.mode = 'post';
    this.postT = 0;
    const s = this.sim;
    const rate = s.input.train.recovery;
    // 회수 드론: 남은 고철 중 회수율만큼 하늘로
    const lv = Math.round((rate - 0.45) / 0.1);
    const count = 2 + Math.max(0, lv);
    for (let k = 0; k < count; k++) {
      const d = this.add.image(-60 - k * 30, -40 - k * 12, 'drone0').setDepth(46);
      this.drones.push(d);
    }
    let flown = 0;
    for (let k = 0; k < s.pkX.length; k++) {
      if (s.pkState[k] === 2) continue;
      const h = ((k * 2654435761) >>> 0) / 4294967296;
      if (h < rate && flown < 220) {
        this.fly(s.pkX[k] * CELL, s.pkY[k] * CELL, -1, s.pkV[k], true);
        flown++;
      }
      s.pkState[k] = 2;
    }
    this.syncPickups();
    if (flown > 0) audio.whoosh();
    this.dir.redline(false);
    audio.intensity = 0;
  }

  showTally(total: number): void {
    this.tallyText.setText(`+${total.toLocaleString('ko-KR')} 고철`).setAlpha(1).setScale(1.6);
    this.tweens.add({ targets: this.tallyText, scale: 1, duration: 260, ease: 'Back.Out' });
    this.tweens.add({ targets: this.tallyText, alpha: 0, delay: 1600, duration: 500 });
  }

  // ------------------------------------------------------------------ 루프
  update(_time: number, delta: number): void {
    if (!this.sim) return;
    const dt = Math.min(0.05, delta / 1000);
    this.t += dt;
    let ts = (this.settings?.speed ?? 1) * (this.fast ? 5 : 1);
    if (this.slowT > 0) {
      this.slowT -= dt;
      ts *= this.slowF;
      if (this.slowT <= 0) this.slowF = 1;
    }
    this.destroyThisFrame = 0;
    if (this.mode === 'run') {
      const simSec = this.sim.tick / 60;
      if (simSec > 7) ts *= 1 + Math.min(0.8, (simSec - 7) / 6);
      if (this.quiet > 0.45 && this.sim.phase === 'sequence') ts *= 2.4;
      this.quiet += dt;
      if (this.preRoll > 0) {
        this.preRoll -= dt;
        if (Math.random() < 0.5) {
          const lp = this.sim.locoPose();
          this.particles.burst(PK.SMOKE, lp.fx * CELL - 5, lp.fy * CELL - 12, 1, 12, P.pale, { color2: P.silver, life: 0.8, size: 3, dir: -Math.PI / 2, spread: 0.6 });
        }
        if (this.preRoll <= 0) audio.horn();
      } else if (this.hitstop > 0) {
        this.hitstop -= dt;
      } else {
        this.acc += dt * ts;
        let steps = 0;
        while (this.acc >= DT && steps < 12 && !this.sim.done) {
          this.sim.step();
          const evs = this.sim.events;
          for (let k = 0; k < evs.length; k++) {
            handleEvent(this, evs[k]);
            this.onSimEvent(evs[k]);
          }
          evs.length = 0;
          this.acc -= DT;
          steps++;
          if (this.hitstop > 0) {
            this.acc = 0;
            break;
          }
        }
        this.onGauge(this.sim.gaugeRatio, this.sim.redline);
        if (this.sim.done) this.startPost();
      }
      this.directCamera();
    } else if (this.mode === 'post') {
      this.postT += dt * (this.fast ? 4 : 1) * (this.settings?.speed ?? 1);
      this.drones.forEach((d, k) => {
        const q = Math.min(1, this.postT / 1.3);
        const sw = this.stage.W * CELL;
        d.setTexture(`drone${Math.floor(this.t * 16) % 2}`);
        d.setPosition(Math.round(-60 + (sw + 140) * q - k * 26), Math.round(-24 - k * 10 + Math.sin(q * 6 + k) * 6));
      });
      if (this.postT > 1.35 && !this.endFired && this.flyers.length === 0) {
        this.endFired = true;
        this.mode = 'idle';
        this.playOpts.onEnd?.();
      }
    }
    const pdt = this.hitstop > 0 ? 0 : dt * Math.min(2.5, this.mode === 'run' ? ts : 1);
    this.particles.update(pdt);
    this.fx.update(pdt);
    this.updateFlyers(dt * (this.fast ? 3 : 1));
    this.emitAmbient(pdt);
    this.syncGrid(false);
    this.syncPickups();
    this.syncTrain(pdt);
    this.drawOverlay();
    if (this.mode === 'idle') {
      this.drawPreview();
      this.idleLife(dt);
    }
    this.dir.update(dt);
    this.particles.draw();
    this.fx.draw();
    this.layoutParallax();
    // 캔버스 HUD
    this.bannerT += dt;
    if (this.bannerT < 1.4) {
      const q = this.bannerT / 1.4;
      this.bannerText.setScale(q < 0.1 ? 1.5 - q * 5 : 1).setAlpha(q > 0.75 ? 1 - (q - 0.75) / 0.25 : 1);
    } else this.bannerText.setAlpha(0);
    this.chainT += dt;
    if (this.chainT < 0.15) this.chainText.setScale(Math.max(this.chainBase, this.chainText.scale - dt * 3));
    else if (this.mode !== 'run' && this.mode !== 'post') this.chainText.setAlpha(Math.max(0, this.chainText.alpha - dt * 1.5));
  }

  private emitAmbient(dt: number): void {
    if (dt <= 0) return;
    const s = this.sim;
    const W = s.W;
    const list = s.burning;
    const n = Math.min(list.length, 90);
    for (let k = 0; k < n; k++) {
      const i = list[(k * 7 + Math.floor(this.t * 60)) % list.length];
      if (Math.random() > 0.35) continue;
      const x = (i % W) * CELL + Math.random() * CELL;
      const y = Math.floor(i / W) * CELL + CELL - Math.random() * 3;
      this.particles.spawn({ kind: PK.FIRE, x, y, vx: (Math.random() - 0.5) * 10, vy: -25 - Math.random() * 30, life: 0.35 + Math.random() * 0.3, color: P.orange, color2: P.crimson, size: 2 });
      if (Math.random() < 0.08) this.particles.spawn({ kind: PK.SMOKE, x, y: y - 6, vx: 0, vy: -14, life: 1.2, color: P.slate, color2: P.navy, size: 3 });
    }
    // REDLINE 열차 불꽃
    if (s.redline && this.mode === 'run') {
      const lp = s.locoPose();
      this.particles.burst(PK.EMBER, lp.rx * CELL, lp.ry * CELL, 2, 40, P.hot, { color2: P.amber, life: 0.35, dir: Math.PI, spread: 1.2 });
    }
  }

  /** 대기 중 소소한 생동감: 증기, 코어 광채 */
  private idleLife(dt: number): void {
    if (Math.random() < dt * 2.5) {
      const lp = this.sim.locoPose();
      this.particles.burst(PK.SMOKE, lp.fx * CELL - 4, lp.fy * CELL - 14, 1, 8, P.pale, { color2: P.steel, life: 1.2, size: 2, dir: -Math.PI / 2, spread: 0.5 });
    }
  }

  private directCamera(): void {
    const s = this.sim;
    const st = this.stage;
    const sw = st.W * CELL;
    const sh = st.H * CELL;
    const L = s.loco;
    let tx: number;
    let ty: number;
    if (s.phase === 'wind' || s.phase === 'approach') {
      // 세로 화면: 첫 충돌 지점(구조물 왼쪽 면)을 화면에 두고 열차가 들어오게 한다
      tx = this.portrait ? Math.max(L.x * CELL + 30, this.viewW * 0.22) : L.x * CELL + 40 / this.dir.baseZoom;
      ty = L.y * CELL - 10;
    } else {
      const cx = sw / 2;
      const cy = sh / 2;
      let ax = L.x * CELL;
      let ay = L.y * CELL;
      if (this.actW > 0.01) {
        ax = this.actX;
        ay = this.actY;
      }
      if (!L.stopped) {
        ax = ax * 0.5 + L.x * CELL * 0.5;
        ay = ay * 0.5 + L.y * CELL * 0.5;
      }
      tx = cx + (ax - cx) * 0.6;
      ty = cy + (ay - cy) * 0.45;
      const mx = Math.max(24, (this.viewW - sw) / 2 + 40);
      tx = Math.max(cx - mx, Math.min(cx + mx, tx));
    }
    const gy = sh;
    if (this.portrait) ty = Math.min(ty, gy - this.viewH * 0.12);
    else ty = Math.min(ty, gy - this.viewH / 2 + 60 / this.dir.baseZoom + 6);
    this.dir.focus(tx, ty);
    this.actW *= 0.97;
  }

  /** 사건 위치를 초점에 누적 */
  attend(x: number, y: number, w: number): void {
    const tot = this.actW + w;
    if (tot <= 0) return;
    this.actX = (this.actX * this.actW + x * w) / tot;
    this.actY = (this.actY * this.actW + y * w) / tot;
    this.actW = Math.min(8, tot);
    this.quiet = 0;
  }

  private layoutParallax(): void {
    const cam = this.cameras.main;
    const gy = (this.stage?.H ?? 20) * CELL;
    const horizon = (gy - cam.worldView.y) * cam.zoom;
    this.far0.tilePositionX = cam.scrollX * 0.2;
    this.far1.tilePositionX = cam.scrollX * 0.45;
    this.far0.y = Math.round(horizon * 0.85 - 150 - 14);
    this.far1.y = Math.round(horizon * 0.95 - 150 + 2);
    this.haze.y = Math.round(horizon - 40);
  }

  /** 현재 주행 중인 열차 길이 (칸) — UI 참고용 */
  trainLength(): number {
    return LOCO_LEN + this.sim.cars.length * (CAR_LEN + 0.3);
  }
}
