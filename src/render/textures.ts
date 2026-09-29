// 절차적 픽셀 아트 생성기. 모든 텍스처는 코드로 한 픽셀씩 그린다 (외부 이미지 없음).
import Phaser from 'phaser';
import { M, MATERIALS } from '../data/materials';
import { ZONES } from '../data/stages';
import type { ZoneDef } from '../data/stageTypes';
import type { CarKind, LocoKind } from '../data/trains';
import { RNG } from '../sim/rng';
import { P, hex, mix } from './palette';

export const CELL = 8;
export const TILE_KEY = 'tiles';
export const MAT_COUNT = MATERIALS.length;

class Px {
  readonly cv: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  constructor(w: number, h: number) {
    this.cv = document.createElement('canvas');
    this.cv.width = w;
    this.cv.height = h;
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true })!;
    this.ctx.imageSmoothingEnabled = false;
  }
  r(x: number, y: number, w: number, h: number, c: number): void {
    this.ctx.fillStyle = hex(c);
    this.ctx.fillRect(x, y, w, h);
  }
  p(x: number, y: number, c: number): void {
    this.r(x, y, 1, 1, c);
  }
  a(x: number, y: number, c: number, alpha: number): void {
    this.ctx.globalAlpha = alpha;
    this.r(x, y, 1, 1, c);
    this.ctx.globalAlpha = 1;
  }
  clear(x: number, y: number, w: number, h: number): void {
    this.ctx.clearRect(x, y, w, h);
  }
  /** 문자열 도트 맵을 그린다 ('.'는 투명) */
  map(x: number, y: number, rows: string[], pal: Record<string, number>): void {
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < rows[j].length; i++) {
        const ch = rows[j][i];
        if (ch === '.' || ch === ' ') continue;
        const c = pal[ch];
        if (c !== undefined) this.p(x + i, y + j, c);
      }
  }
  disc(cx: number, cy: number, rad: number, c: number): void {
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++)
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad) this.p(x, y, c);
      }
  }
}

// ---------------------------------------------------------------------------
// 재질 타일 (8x8, 변형 4종 × 균열 3단계)
// ---------------------------------------------------------------------------
export function tileFrame(m: number, v: number, crack: number): number {
  return (m * 4 + v) * 3 + crack;
}

/** 파이프/전선은 변형 번호가 연결 방향이다 */
export const CONN_H = 0;
export const CONN_V = 1;
export const CONN_X = 2;
export const CONN_DOT = 3;

function drawTile(g: Px, ox: number, oy: number, m: number, v: number): void {
  const rng = new RNG(m * 131 + v * 17 + 7);
  const R = (x: number, y: number, w: number, h: number, c: number) => g.r(ox + x, oy + y, w, h, c);
  const D = (x: number, y: number, c: number) => g.p(ox + x, oy + y, c);
  const def = MATERIALS[m];
  const [c0, c1, c2] = def.debris;
  switch (m) {
    case M.BRICK: {
      R(0, 0, 8, 8, c0);
      const off = v % 2 === 0 ? 0 : 4;
      R(0, 3, 8, 1, c2);
      R(0, 7, 8, 1, c2);
      D((1 + off) % 8, 0, c2); D((1 + off) % 8, 1, c2); D((1 + off) % 8, 2, c2);
      D((5 + off) % 8, 4, c2); D((5 + off) % 8, 5, c2); D((5 + off) % 8, 6, c2);
      for (let k = 0; k < 3; k++) D(rng.int(8), rng.int(2) * 4, c1);
      if (v === 3) D(3, 5, mix(c0, c2, 0.5));
      break;
    }
    case M.CONCRETE: {
      R(0, 0, 8, 8, c0);
      R(0, 7, 8, 1, c2);
      R(0, 0, 8, 1, c1);
      for (let k = 0; k < 5; k++) D(rng.int(8), 1 + rng.int(6), rng.next() < 0.5 ? c2 : c1);
      if (v === 1) R(7, 0, 1, 8, mix(c0, c2, 0.5));
      if (v === 2) { D(2, 3, P.slate); D(5, 5, P.slate); }
      break;
    }
    case M.GLASS: {
      R(0, 0, 8, 8, c2);
      R(1, 1, 6, 6, c0);
      R(1, 1, 6, 2, mix(c0, c1, 0.4));
      D(2 + (v % 2), 2, c1); D(3 + (v % 2), 3, c1); D(4 + (v % 2), 4, c1);
      if (v >= 2) D(5, 2, c1);
      break;
    }
    case M.WOOD: {
      R(0, 0, 8, 8, c0);
      R(0, 3, 8, 1, c2);
      R(0, 7, 8, 1, c2);
      for (let k = 0; k < 3; k++) R(rng.int(6), 1 + rng.int(2) * 4, 2, 1, c1);
      D(v % 2 === 0 ? 1 : 6, 1, P.brown);
      D(v % 2 === 0 ? 6 : 1, 5, P.brown);
      break;
    }
    case M.STEEL: {
      R(0, 0, 8, 8, c0);
      R(0, 0, 8, 1, P.silver);
      R(0, 0, 1, 8, P.silver);
      R(0, 7, 8, 1, c2);
      R(7, 0, 1, 8, c2);
      if (v % 2 === 0) { D(2, 2, c1); D(5, 5, c1); } else { D(5, 2, c1); D(2, 5, c1); }
      if (v === 3) R(2, 3, 4, 2, P.slate);
      break;
    }
    case M.CRATE:
    case M.RARE: {
      const rare = m === M.RARE;
      const base = rare ? P.amber : P.sand;
      const edge = rare ? P.orange : 0x9e5a3b;
      R(0, 0, 8, 8, edge);
      R(1, 1, 6, 6, base);
      if (v % 2 === 0) { for (let k = 0; k < 6; k++) D(1 + k, 1 + k, edge); }
      else { for (let k = 0; k < 6; k++) D(6 - k, 1 + k, edge); }
      if (rare) { D(2, 2, P.white); D(5, 3, P.yellow); D(3, 5, P.white); }
      else if (v === 2) R(3, 3, 2, 2, P.tan);
      break;
    }
    case M.FUEL: {
      R(1, 0, 6, 8, c0);
      R(0, 1, 8, 6, c0);
      R(0, 1, 1, 6, P.crimson);
      R(7, 1, 1, 6, P.crimson);
      R(1, 0, 6, 1, P.crimson);
      R(1, 7, 6, 1, P.crimson);
      R(1, 3, 6, 2, P.yellow);
      D(3, 3, P.ink); D(4, 4, P.ink);
      D(2, 1, P.pink);
      break;
    }
    case M.PIPE: {
      const band = (hz: boolean) => {
        if (hz) { R(0, 2, 8, 4, c0); R(0, 2, 8, 1, c1); R(0, 5, 8, 1, c2); }
        else { R(2, 0, 4, 8, c0); R(2, 0, 1, 8, c1); R(5, 0, 1, 8, c2); }
      };
      if (v === CONN_H) { band(true); R(0, 1, 1, 6, P.brown); R(7, 1, 1, 6, P.brown); }
      else if (v === CONN_V) { band(false); R(1, 0, 6, 1, P.brown); R(1, 7, 6, 1, P.brown); }
      else if (v === CONN_X) { band(true); band(false); R(2, 2, 4, 4, P.amber); D(3, 3, P.orange); }
      else { R(1, 1, 6, 6, c0); R(1, 1, 6, 1, c1); R(3, 3, 2, 2, P.crimson); }
      break;
    }
    case M.CABLE: {
      if (v === CONN_H || v === CONN_X || v === CONN_DOT) { R(0, 3, 8, 2, c0); R(0, 3, 8, 1, P.slate); }
      if (v === CONN_V || v === CONN_X) { R(3, 0, 2, 8, c0); R(3, 0, 1, 8, P.slate); }
      if (v === CONN_H) { R(3, 2, 2, 4, c1); }
      else if (v === CONN_V) { R(2, 3, 4, 2, c1); }
      else { R(2, 2, 4, 4, c1); D(3, 3, P.white); }
      break;
    }
    case M.TRANSFORMER: {
      R(0, 0, 8, 8, P.ink);
      R(1, 1, 6, 6, c0);
      R(2, 2, 4, 1, P.cyan);
      R(2, 4, 4, 1, P.cyan);
      R(2, 3, 1, 1, P.sky); R(5, 3, 1, 1, P.sky);
      D(1 + (v % 3) * 2, 6, P.yellow);
      if (v === 3) { D(3, 5, P.white); }
      break;
    }
    case M.RUBBER: {
      R(0, 0, 8, 8, c0);
      for (let k = 0; k < 8; k++) {
        const y = (k + v * 2) % 8;
        D(k, y, P.plum);
        D(k, (y + 4) % 8, c1);
      }
      R(0, 0, 8, 1, P.plum);
      break;
    }
    case M.ICE: {
      R(0, 0, 8, 8, P.ice);
      R(0, 0, 8, 1, P.white);
      R(0, 0, 1, 8, P.frost);
      R(0, 7, 8, 1, 0x5ab4d9);
      R(7, 0, 1, 8, 0x5ab4d9);
      const sx = 1 + (v % 3);
      for (let k = 0; k < 4; k++) D(sx + k, 2 + k, P.white);
      if (v >= 2) { D(5, 2, P.frost); D(6, 3, P.frost); }
      break;
    }
    case M.CORE: {
      // 변형 = 맥동 프레임
      const glow = [P.sky, P.cyan, P.white, P.cyan][v];
      R(0, 0, 8, 8, P.blue);
      R(0, 0, 8, 1, P.sky);
      R(1, 1, 6, 6, P.navy);
      R(2, 2, 4, 4, P.sky);
      R(3, 1, 2, 6, glow);
      R(1, 3, 6, 2, glow);
      R(3, 3, 2, 2, P.white);
      break;
    }
    case M.FOUNDATION: {
      R(0, 0, 8, 8, c0);
      for (let k = 0; k < 6; k++) D(rng.int(8), rng.int(8), rng.next() < 0.5 ? c1 : c2);
      break;
    }
    case M.ARMOR: {
      R(0, 0, 8, 8, c0);
      R(0, 0, 8, 1, c1);
      R(0, 7, 8, 1, c2);
      R(0, 0, 1, 8, P.steel);
      R(7, 0, 1, 8, c2);
      D(1, 1, P.pale); D(6, 1, P.pale); D(1, 6, P.pale); D(6, 6, P.pale);
      if (v === 0) for (let k = 0; k < 6; k++) D(1 + k, 3 + (k % 2), k % 2 === 0 ? P.yellow : P.ink);
      if (v === 2) R(2, 3, 4, 2, P.navy);
      break;
    }
    case M.HEART: {
      const glow = [P.crimson, P.red, P.hot, P.pink][v];
      R(0, 0, 8, 8, P.plum);
      R(1, 1, 6, 6, glow);
      D(2, 2, P.white);
      R(3, 0, 1, 8, P.plum);
      R(0, 5, 8, 1, P.plum);
      D(5, 3, P.white);
      D(6, 6, P.hot);
      break;
    }
    case M.SPRING: {
      R(0, 0, 8, 2, c0);
      R(0, 0, 8, 1, P.white);
      R(0, 6, 8, 2, c2);
      for (let k = 0; k < 4; k++) { D(1 + k * 2, 2 + (k % 2) * 2, c1); D(2 + k * 2, 3, c1); D(1 + k * 2, 3 + (k % 2), c1); }
      R(0, 2, 1, 4, P.ink);
      R(7, 2, 1, 4, P.ink);
      break;
    }
    default:
      break;
  }
}

function crackTile(g: Px, ox: number, oy: number, m: number, v: number, level: number): void {
  if (level <= 0) return;
  const img = g.ctx.getImageData(ox, oy, CELL, CELL);
  const d = img.data;
  const rng = new RNG(m * 977 + v * 31 + 3);
  const put = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= CELL || y >= CELL) return;
    const k = (y * CELL + x) * 4;
    if (d[k + 3] === 0) return;
    d[k] = 0x18;
    d[k + 1] = 0x14;
    d[k + 2] = 0x25;
  };
  const walk = (sx: number, sy: number, steps: number) => {
    let x = sx;
    let y = sy;
    for (let s = 0; s < steps; s++) {
      put(x, y);
      x += Math.sign(3.5 - x + rng.range(-2, 2));
      y += Math.sign(3.5 - y + rng.range(-2, 2));
    }
  };
  const corner = rng.int(4);
  const cx = corner % 2 === 0 ? 0 : 7;
  const cy = corner < 2 ? 0 : 7;
  walk(cx, cy, 4);
  if (level >= 2) {
    walk(7 - cx, rng.int(8), 5);
    walk(rng.int(8), 7 - cy, 3);
    // 깨진 모서리
    for (let yy = 0; yy < 2; yy++)
      for (let xx = 0; xx < 2 - yy; xx++) {
        const x = cx === 0 ? xx : 7 - xx;
        const y = cy === 0 ? yy : 7 - yy;
        const k = (y * CELL + x) * 4;
        d[k + 3] = 0;
      }
  }
  g.ctx.putImageData(img, ox, oy);
}

function makeTiles(scene: Phaser.Scene): void {
  const cols = 16;
  const total = MAT_COUNT * 12;
  const rows = Math.ceil(total / cols);
  const g = new Px(cols * CELL, rows * CELL);
  const frames: { name: string; x: number; y: number }[] = [];
  for (let m = 0; m < MAT_COUNT; m++)
    for (let v = 0; v < 4; v++)
      for (let c = 0; c < 3; c++) {
        const f = tileFrame(m, v, c);
        const x = (f % cols) * CELL;
        const y = Math.floor(f / cols) * CELL;
        if (m !== M.EMPTY) {
          drawTile(g, x, y, m, v);
          const noCrack = m === M.FOUNDATION || m === M.CORE || m === M.HEART;
          if (!noCrack) crackTile(g, x, y, m, v, c);
          else if (c > 0 && m !== M.FOUNDATION) crackTile(g, x, y, M.CONCRETE, v, c);
        }
        frames.push({ name: String(f), x, y });
      }
  const tex = scene.textures.addCanvas(TILE_KEY, g.cv)!;
  for (const fr of frames) tex.add(fr.name, 0, fr.x, fr.y, CELL, CELL);
}

// ---------------------------------------------------------------------------
// 기관차 · 객차 (몸체 12px + 장식 4px, 앞이 오른쪽)
// ---------------------------------------------------------------------------
export const UNIT_H = 16;
export const BODY_TOP = 4;
export const LOCO_W = 24;
export const CAR_W = 20;

function wheel(g: Px, x: number, y: number, frame: number): void {
  g.map(x, y, frame === 0 ? ['.kk.', 'kgsk', 'ksgk', '.kk.'] : ['.kk.', 'ksgk', 'kgsk', '.kk.'], {
    k: P.ink, g: P.slate, s: P.pale,
  });
}

function chassis(g: Px, w: number, frame: number, wheelsX: number[]): void {
  g.r(0, 11, w, 1, P.ink);
  g.r(1, 12, w - 2, 1, P.navy);
  for (const wx of wheelsX) wheel(g, wx, 12, frame);
  g.p(0, 10, P.steel);
  g.p(w - 1, 10, P.steel);
}

function drawLoco(kind: LocoKind, frame: number): Px {
  const g = new Px(LOCO_W, UNIT_H);
  switch (kind) {
    case 'ironhorse': {
      // 운전실
      g.r(0, 3, 9, 1, P.ink);
      g.r(1, 4, 7, 7, P.red);
      g.r(1, 4, 7, 1, P.pink);
      g.r(3, 5, 3, 3, P.pale);
      g.p(3, 5, P.white);
      g.r(1, 10, 7, 1, P.crimson);
      // 보일러
      g.r(8, 6, 14, 5, P.red);
      g.r(8, 6, 14, 1, P.pink);
      g.r(8, 10, 14, 1, P.crimson);
      g.r(12, 6, 1, 5, P.ink);
      g.r(17, 6, 1, 5, P.ink);
      g.r(13, 5, 3, 1, P.amber);
      g.p(14, 4, P.amber);
      // 굴뚝
      g.r(18, 1, 3, 5, P.ink);
      g.r(17, 0, 5, 1, P.ink);
      g.p(19, 2, P.steel);
      // 전조등 · 배장기
      g.r(22, 7, 2, 2, P.yellow);
      g.p(23, 7, P.white);
      chassis(g, LOCO_W, frame, [2, 8, 14]);
      g.map(19, 11, ['..sk.', '.sssk', 'sss.k', 'ss...'], { s: P.silver, k: P.ink });
      break;
    }
    case 'auger': {
      g.r(0, 4, 16, 1, P.ink);
      g.r(0, 5, 16, 6, P.amber);
      g.r(0, 5, 16, 1, P.yellow);
      for (let k = 0; k < 16; k += 3) { g.p(k, 10, P.ink); g.p(k + 1, 10, P.ink); }
      g.r(2, 6, 4, 2, P.pale);
      g.r(8, 2, 2, 3, P.slate);
      g.p(8, 1, P.steel);
      g.r(14, 5, 2, 6, P.brown);
      // 드릴 원뿔 (프레임마다 나선이 회전)
      const tip = 24;
      for (let x = 16; x < tip; x++) {
        const half = Math.round(((tip - x) / 8) * 5);
        for (let y = 8 - half; y <= 8 + half; y++) {
          const stripe = (x + y + frame * 2) % 4 < 2;
          g.p(x, y, stripe ? P.pale : P.steel);
        }
        g.p(x, 8 - half, P.ink);
        g.p(x, 8 + half, P.ink);
      }
      g.p(23, 8, P.white);
      chassis(g, 17, frame, [1, 7, 12]);
      break;
    }
    case 'ram': {
      g.r(0, 4, 18, 7, P.slate);
      g.r(0, 4, 18, 1, P.silver);
      g.r(0, 10, 18, 1, P.navy);
      g.r(2, 5, 3, 3, P.pale);
      for (let k = 6; k < 18; k += 4) g.r(k, 6, 2, 1, P.ink);
      g.r(12, 1, 3, 3, P.ink);
      g.p(13, 2, P.orange);
      // 피스톤
      g.r(16, 7, 3, 2, P.silver);
      // 거대 망치판
      g.r(19, 2, 5, 12, P.crimson);
      g.r(19, 2, 5, 1, P.red);
      g.r(23, 2, 1, 12, P.ink);
      for (let y = 3; y < 13; y += 3) { g.p(20, y, P.pale); g.p(22, y + 1, P.pale); }
      for (let y = 4; y < 13; y += 2) g.p(21, y, y % 4 === 0 ? P.yellow : P.ink);
      chassis(g, 19, frame, [1, 7, 13]);
      break;
    }
  }
  return g;
}

function drawCar(kind: CarKind, frame: number): Px {
  const g = new Px(CAR_W, UNIT_H);
  const W = CAR_W;
  switch (kind) {
    case 'tnt': {
      g.r(1, 4, 18, 7, P.crimson);
      g.r(1, 4, 18, 1, P.red);
      for (let x = 3; x < 18; x += 4) g.r(x, 5, 1, 6, P.choco);
      g.map(7, 5, ['..y..', '.yky.', 'yykyy', '.yyy.', '..y..'], { y: P.yellow, k: P.ink });
      g.r(1, 3, 18, 1, P.ink);
      break;
    }
    case 'ballast': {
      g.r(1, 7, 18, 4, P.steel);
      g.r(0, 6, 20, 1, P.ink);
      g.r(3, 8, 14, 1, P.slate);
      g.disc(10, 4, 4.2, P.ink);
      g.disc(10, 4, 3.4, P.slate);
      g.p(8, 2, P.silver);
      g.p(9, 2, P.pale);
      g.p(8, 3, P.silver);
      break;
    }
    case 'magnet': {
      g.r(1, 9, 18, 2, P.brown);
      g.r(1, 9, 18, 1, P.tan);
      g.map(4, 1, [
        '.rrrrrrrrrr.',
        'rRRRRRRRRRRr',
        'rRR......RRr',
        'rRR......RRr',
        'rRR......RRr',
        'sss......sss',
        'SSS......SSS',
        'sss......sss',
      ], { r: P.crimson, R: P.red, s: P.silver, S: P.pale });
      break;
    }
    case 'tanker': {
      g.r(2, 4, 16, 7, P.orange);
      g.r(1, 5, 18, 5, P.orange);
      g.r(2, 4, 16, 1, P.amber);
      g.r(1, 9, 18, 1, P.rust);
      g.r(1, 7, 18, 1, P.choco);
      g.r(9, 3, 2, 1, P.ink);
      g.map(8, 5, ['.y.', 'yoy'], { y: P.yellow, o: P.red });
      break;
    }
    case 'rocket': {
      g.r(1, 9, 18, 2, P.slate);
      g.r(1, 9, 18, 1, P.silver);
      g.map(2, 1, [
        '..............rr',
        '...........wwwRr',
        '........wwwwwwR.',
        '.r...wwwwwwwss..',
        'rr.wwwwwwwss....',
        'rRwwwwwss.......',
        '.r.sss..........',
      ], { w: P.pale, W: P.white, s: P.silver, r: P.crimson, R: P.red });
      if (frame === 1) g.p(1, 7, P.amber);
      g.r(4, 8, 2, 1, P.ink);
      g.r(13, 8, 2, 1, P.ink);
      break;
    }
    case 'tesla': {
      g.r(1, 7, 18, 4, P.slate);
      g.r(1, 7, 18, 1, P.silver);
      g.r(3, 8, 3, 2, P.navy);
      g.r(14, 8, 3, 2, P.navy);
      for (let y = 2; y < 7; y++) g.r(8, y, 4, 1, y % 2 === 0 ? P.clay : P.amber);
      g.disc(10, 1.5, 2.2, frame === 0 ? P.cyan : P.white);
      g.p(9, 0, P.white);
      break;
    }
    case 'relay': {
      g.r(1, 6, 18, 5, P.plum);
      g.r(1, 6, 18, 1, P.magenta);
      g.disc(10, 4, 3.8, P.amber);
      g.disc(10, 4, 2, P.plum);
      const teeth = frame === 0 ? [[10, 0], [14, 4], [10, 8], [6, 4]] : [[13, 1], [13, 7], [7, 7], [7, 1]];
      for (const [x, y] of teeth) g.p(x, y, P.yellow);
      g.p(10, 4, P.yellow);
      g.r(0, 8, 2, 1, P.yellow);
      g.r(18, 8, 2, 1, P.yellow);
      break;
    }
    case 'bumper': {
      g.r(3, 5, 14, 6, P.magenta);
      g.r(3, 5, 14, 1, P.pink);
      g.r(0, 4, 3, 7, P.choco);
      g.r(17, 4, 3, 7, P.choco);
      g.r(0, 4, 3, 1, P.plum);
      g.r(17, 4, 3, 1, P.plum);
      g.map(7, 6, ['.yy.', 'y..y', '.yy.'], { y: P.yellow });
      break;
    }
    case 'cryo': {
      g.r(2, 4, 16, 7, P.frost);
      g.r(1, 5, 18, 5, P.frost);
      g.r(2, 4, 16, 1, P.white);
      g.r(5, 4, 1, 7, P.sky);
      g.r(14, 4, 1, 7, P.sky);
      g.map(8, 5, ['.c.c.', 'ccCcc', '.c.c.'], { c: P.sky, C: P.white });
      g.p(frame === 0 ? 7 : 12, 2, P.frost);
      break;
    }
  }
  chassis(g, W, frame, [2, 14]);
  return g;
}

// ---------------------------------------------------------------------------
// 기타 스프라이트
// ---------------------------------------------------------------------------
function misc(scene: Phaser.Scene): void {
  const add = (key: string, g: Px) => scene.textures.addCanvas(key, g.cv);
  // 로켓 투사체
  for (let f = 0; f < 2; f++) {
    const g = new Px(14, 7);
    g.map(0, 0, [
      '..r...........',
      '.rrwwwwwwwwR..',
      'oOwwwwwwwwwRRr',
      'yOwwwwwwwwwRRr',
      '.rrwwwwwwwwR..',
      '..r...........',
    ], { w: P.pale, R: P.red, r: P.crimson, o: f ? P.yellow : P.orange, O: f ? P.white : P.amber, y: f ? P.amber : P.yellow });
    add(`rocketp${f}`, g);
  }
  // 쇠추
  {
    const g = new Px(12, 12);
    g.disc(6, 6.5, 5.4, P.ink);
    g.disc(6, 6.5, 4.6, P.slate);
    g.disc(4.5, 5, 1.6, P.steel);
    g.p(4, 4, P.silver);
    g.r(5, 0, 2, 2, P.ink);
    add('weight', g);
  }
  // 드릴 투사체
  {
    const g = new Px(10, 8);
    for (let x = 0; x < 10; x++) {
      const half = Math.round(((10 - x) / 10) * 4);
      for (let y = 4 - half; y < 4 + half; y++) g.p(x, y, (x + y) % 3 === 0 ? P.pale : P.steel);
    }
    add('drillp', g);
  }
  // 회수 드론
  for (let f = 0; f < 2; f++) {
    const g = new Px(11, 7);
    g.map(0, 0, f === 0 ? ['sss.....sss', '.k.......k.'] : ['.s.......s.', '.k.......k.'], { s: P.pale, k: P.ink });
    g.map(1, 2, ['.kkkkkkk.', 'kyggggggk', '.kkkkkkk.', '...k.k...'], { k: P.ink, g: P.steel, y: P.yellow });
    add(`drone${f}`, g);
  }
  // 고철 조각
  const scraps: [string[], Record<string, number>][] = [
    [['.s.', 'sSs', '.s.'], { s: P.silver, S: P.pale }],
    [['kk', 'ss'], { k: P.steel, s: P.pale }],
    [['.o.', 'oyo', '.o.'], { o: P.amber, y: P.yellow }],
    [['ss.', '.ss'], { s: P.sky }],
  ];
  scraps.forEach(([rows, pal], i) => {
    const g = new Px(3, 3);
    g.map(0, 0, rows, pal);
    add(`scrap${i}`, g);
  });
  // 희귀 부품 칩
  {
    const g = new Px(9, 9);
    g.map(0, 0, [
      '.y.y.y.y.',
      'yOOOOOOOy',
      '.OwyyyyO.',
      'yOyooooOy',
      '.OyoCCoO.',
      'yOyooooOy',
      '.OyyyyyO.',
      'yOOOOOOOy',
      '.y.y.y.y.',
    ], { y: P.yellow, O: P.orange, o: P.amber, w: P.white, C: P.cyan });
    add('chip', g);
  }
  // 1px
  {
    const g = new Px(2, 2);
    g.r(0, 0, 2, 2, P.white);
    add('px', g);
  }
  // 부드러운 광원 (디더링)
  {
    const S = 32;
    const g = new Px(S, S);
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const d = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2);
        const v = Math.max(0, 1 - d);
        const th = (bayer[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
        if (v * v * 1.6 > th) g.p(x, y, P.white);
      }
    add('glow', g);
  }
  // 비네트 (REDLINE): 화면 가장자리에만 얇게
  {
    const w = 320;
    const h = 180;
    const g = new Px(w, h);
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const ex = Math.min(x + 0.5, w - x - 0.5) / (w * 0.5);
        const ey = Math.min(y + 0.5, h - y - 0.5) / (h * 0.5);
        const e = Math.min(ex * 1.25, ey);
        const v = Math.max(0, Math.min(1, (0.3 - e) / 0.3));
        const th = (bayer[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
        if (v * v > th) g.p(x, y, v > 0.75 ? P.crimson : P.hot);
      }
    add('vignette', g);
  }
  // 선로
  {
    const g = new Px(16, 6);
    g.r(0, 0, 16, 1, P.pale);
    g.r(0, 1, 16, 1, P.steel);
    g.r(1, 2, 4, 2, P.brown);
    g.r(9, 2, 4, 2, P.brown);
    g.r(1, 2, 4, 1, P.tan);
    g.r(9, 2, 4, 1, P.tan);
    add('rail', g);
  }
  // 고가 트레슬
  {
    const g = new Px(16, 16);
    g.r(0, 0, 2, 16, P.steel);
    g.r(0, 0, 1, 16, P.silver);
    for (let k = 0; k < 16; k++) {
      g.p(2 + Math.floor((k * 13) / 16), k, P.slate);
      g.p(15 - Math.floor((k * 13) / 16), k, P.slate);
    }
    g.r(0, 0, 16, 1, P.slate);
    add('trestle', g);
  }
  // 종점 완충벽: 강철 기둥 + 경고 띠
  {
    const g = new Px(20, 16);
    g.r(0, 0, 20, 16, P.slate);
    g.r(0, 0, 4, 16, P.ink);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 4; x++) if ((x + y) % 8 < 4) g.p(x, y, P.yellow);
    g.r(4, 0, 1, 16, P.ink);
    g.r(5, 0, 1, 16, P.silver);
    g.r(12, 0, 1, 16, P.navy);
    g.p(8, 3, P.pale);
    g.p(8, 11, P.pale);
    g.p(16, 7, P.pale);
    g.r(19, 0, 1, 16, P.ink);
    add('bedrock', g);
  }
  {
    const g = new Px(8, 8);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) g.p(x, y, (x + y) % 8 < 4 ? P.yellow : P.ink);
    add('hazard', g);
  }
}

// ---------------------------------------------------------------------------
// 배경
// ---------------------------------------------------------------------------
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** 화면 크기에 정확히 맞춘 하늘 (ImageData로 빠르게 생성, 1:1 픽셀) */
export function ensureSky(scene: Phaser.Scene, zoneId: string, w: number, h: number): string {
  const key = `sky_${zoneId}_${w}x${h}`;
  if (scene.textures.exists(key)) return key;
  const z = ZONES.find((q) => q.id === zoneId)!;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const steps = 7;
  const put = (x: number, y: number, c: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const k = (y * w + x) * 4;
    d[k] = (c >> 16) & 255;
    d[k + 1] = (c >> 8) & 255;
    d[k + 2] = c & 255;
    d[k + 3] = 255;
  };
  const cols: number[] = [];
  for (let q = 0; q <= steps; q++) cols.push(mix(z.palette.skyTop, z.palette.skyBottom, q / steps));
  for (let y = 0; y < h; y++) {
    const v = (y / (h - 1)) * steps;
    const band = Math.floor(v);
    const frac = v - band;
    for (let x = 0; x < w; x++) {
      const th = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
      const q = Math.min(steps, frac > 0.72 && (frac - 0.72) / 0.28 > th ? band + 1 : band);
      put(x, y, cols[q]);
    }
  }
  const rng = new RNG(z.id.length * 71);
  if (z.id === 'substation' || z.id === 'terminus' || z.id === 'refinery' || z.id === 'cryo')
    for (let k = 0; k < (w * h) / 2500; k++) put(rng.int(w), rng.int(Math.floor(h * 0.55)), rng.next() < 0.3 ? P.white : P.silver);
  const sun = z.id === 'yard' ? P.yellow : z.id === 'rubber' ? P.pink : z.id === 'cryo' ? P.white : z.id === 'terminus' ? P.hot : P.pale;
  const sr = z.id === 'terminus' ? 34 : 20;
  const sx = Math.round(z.id === 'terminus' ? w / 2 : w * 0.72);
  const sy = Math.round(h * (z.id === 'yard' ? 0.55 : 0.3));
  for (let y = -sr; y <= sr; y++)
    for (let x = -sr; x <= sr; x++) {
      const dd = Math.hypot(x, y);
      if (dd > sr) continue;
      const cut = (z.id === 'yard' || z.id === 'terminus') && y > 4 && Math.floor(y / 4) % 2 === 1;
      if (!cut) put(sx + x, sy + y, dd > sr - 1.5 ? mix(sun, z.palette.skyBottom, 0.4) : sun);
    }
  ctx.putImageData(img, 0, 0);
  scene.textures.addCanvas(key, cv);
  return key;
}

function skyTexture(z: ZoneDef): Px {
  const w = 320;
  const h = 200;
  const g = new Px(w, h);
  // 단색 띠 + 경계에만 짧은 디더링 (전통적인 픽셀 하늘)
  const steps = 7;
  for (let y = 0; y < h; y++) {
    const v = (y / (h - 1)) * steps;
    const band = Math.floor(v);
    const frac = v - band;
    for (let x = 0; x < w; x++) {
      const th = (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16;
      const q = Math.min(steps, frac > 0.72 && (frac - 0.72) / 0.28 > th ? band + 1 : band);
      g.p(x, y, mix(z.palette.skyTop, z.palette.skyBottom, q / steps));
    }
  }
  const rng = new RNG(z.id.length * 71);
  if (z.id === 'substation' || z.id === 'terminus' || z.id === 'refinery') {
    for (let k = 0; k < 60; k++) g.p(rng.int(w), rng.int(h * 0.55), rng.next() < 0.3 ? P.white : P.silver);
  }
  // 해/달
  const sun = z.id === 'yard' ? P.yellow : z.id === 'rubber' ? P.pink : z.id === 'cryo' ? P.white : z.id === 'terminus' ? P.hot : P.pale;
  const sx = z.id === 'terminus' ? 160 : 230;
  const sy = z.id === 'yard' ? 120 : 60;
  const sr = z.id === 'terminus' ? 26 : 14;
  for (let y = -sr; y <= sr; y++)
    for (let x = -sr; x <= sr; x++) {
      const d = Math.hypot(x, y);
      if (d <= sr) {
        const band = z.id === 'yard' || z.id === 'terminus' ? (y > 2 && Math.floor(y / 3) % 2 === 0 ? 0 : 1) : 1;
        if (band) g.p(sx + x, sy + y, d > sr - 1.5 ? mix(sun, z.palette.skyBottom, 0.4) : sun);
      }
    }
  return g;
}

function farTexture(z: ZoneDef, layer: number): Px {
  const w = 480;
  const h = 150;
  const g = new Px(w, h);
  const rng = new RNG(z.id.length * 1000 + layer * 17 + 5);
  const col = layer === 0 ? mix(z.palette.far, z.palette.skyBottom, 0.35) : z.palette.far;
  const acc = z.palette.accent;
  let x = 0;
  while (x < w) {
    const kind = rng.int(5);
    const bw = 14 + rng.int(34);
    const bh = 20 + rng.int(layer === 0 ? 70 : 55);
    const top = h - bh;
    switch (z.id) {
      case 'yard':
        if (kind === 0) {
          // 급수탑
          g.r(x + 4, top + 16, 2, bh - 16, col);
          g.r(x + bw - 6, top + 16, 2, bh - 16, col);
          g.r(x, top, bw, 16, col);
        } else if (kind === 1) {
          // 크레인
          g.r(x + 4, top, 3, bh, col);
          g.r(x, top, bw + 20, 3, col);
          g.r(x + bw + 16, top + 3, 1, 20, col);
        } else {
          g.r(x, top + 8, bw, bh - 8, col);
          for (let k = 0; k < bw; k++) g.r(x + k, top + 8 - Math.floor((k % 12) / 2), 1, 1 + Math.floor((k % 12) / 2), col);
        }
        break;
      case 'refinery':
        if (kind <= 1) {
          g.r(x + bw / 2 - 2, top - 20, 4, bh + 20, col);
          if (layer === 1) { g.p(x + bw / 2, top - 22, acc); g.p(x + bw / 2 - 1, top - 23, P.yellow); g.p(x + bw / 2 + 1, top - 21, acc); }
        } else if (kind === 2) {
          for (let yy = -12; yy <= 12; yy++) {
            const half = Math.round(Math.sqrt(144 - yy * yy));
            g.r(x + 14 - half, h - 30 + yy, half * 2, 1, col);
          }
          g.r(x + 4, h - 20, 20, 20, col);
        } else g.r(x, top, bw, bh, col);
        break;
      case 'substation':
        if (kind <= 2) {
          for (let yy = 0; yy < bh; yy++) {
            const half = 2 + Math.floor((yy / bh) * 10);
            g.p(x + 12 - half, top + yy, col);
            g.p(x + 12 + half, top + yy, col);
            if (yy % 8 === 0) g.r(x + 12 - half, top + yy, half * 2, 1, col);
          }
          g.r(x, top + 6, 25, 2, col);
          if (layer === 1) g.p(x + 12, top - 1, acc);
        } else g.r(x, top + 20, bw, bh - 20, col);
        break;
      case 'rubber':
        g.r(x, top + 10, bw, bh - 10, col);
        for (let k = 0; k < bw; k += 8) for (let t = 0; t < 8; t++) g.r(x + k + t, top + 10 - t, 1, t, col);
        if (kind === 0) g.r(x + 3, top - 20, 5, 30, col);
        break;
      case 'cryo':
        for (let k = 0; k < bw * 2; k++) {
          const hh = Math.floor(bh * (1 - Math.abs(k - bw) / bw));
          g.r(x + k, h - hh, 1, hh, col);
          if (layer === 0 && hh > bh - 8) g.p(x + k, h - hh, P.white);
        }
        x += bw;
        break;
      case 'terminus':
        for (let k = 0; k < bw; k++) {
          const hh = Math.floor(bh * (0.6 + 0.4 * Math.abs(Math.sin(k * 0.5))));
          g.r(x + k, h - hh, 1, hh, col);
        }
        if (kind === 0 && layer === 1) {
          g.r(x + bw / 2 - 2, 10, 4, h - 10, col);
          g.p(x + bw / 2, 8, acc);
        }
        break;
    }
    // 창문 불빛
    if (layer === 1 && z.id !== 'cryo')
      for (let k = 0; k < 4; k++) if (rng.next() < 0.5) g.p(x + 2 + rng.int(Math.max(1, bw - 4)), h - 4 - rng.int(Math.max(1, bh - 8)), mix(acc, P.yellow, 0.5));
    x += bw + rng.int(12);
  }
  return g;
}

function groundTexture(z: ZoneDef): Px {
  const g = new Px(32, 32);
  const rng = new RNG(z.id.length * 3 + 1);
  const base = mix(z.palette.ground, P.ink, 0.25);
  g.r(0, 0, 32, 32, base);
  for (let k = 0; k < 40; k++) g.p(rng.int(32), rng.int(32), mix(base, P.ink, 0.5));
  for (let k = 0; k < 12; k++) g.p(rng.int(32), rng.int(32), mix(base, P.silver, 0.2));
  return g;
}

function groundTopTexture(z: ZoneDef): Px {
  const g = new Px(32, 8);
  const rng = new RNG(z.id.length * 5 + 3);
  const base = mix(z.palette.ground, P.ink, 0.25);
  g.r(0, 0, 32, 8, base);
  for (let x = 0; x < 32; x++) {
    g.p(x, 0, mix(P.silver, z.palette.ground, 0.35));
    g.p(x, 1, rng.next() < 0.5 ? P.steel : mix(P.silver, z.palette.ground, 0.3));
    g.p(x, 2, rng.next() < 0.5 ? P.slate : P.steel);
    g.p(x, 3, rng.next() < 0.3 ? P.slate : mix(z.palette.ground, P.ink, 0.1));
    if (rng.next() < 0.3) g.p(x, 4 + rng.int(3), mix(base, P.silver, 0.2));
  }
  return g;
}

export function bgKey(zone: string, layer: 'sky' | 'far0' | 'far1' | 'ground' | 'gtop'): string {
  return `bg_${zone}_${layer}`;
}

function backgrounds(scene: Phaser.Scene): void {
  for (const z of ZONES) {
    scene.textures.addCanvas(bgKey(z.id, 'sky'), skyTexture(z).cv);
    scene.textures.addCanvas(bgKey(z.id, 'far0'), farTexture(z, 0).cv);
    scene.textures.addCanvas(bgKey(z.id, 'far1'), farTexture(z, 1).cv);
    scene.textures.addCanvas(bgKey(z.id, 'ground'), groundTexture(z).cv);
    scene.textures.addCanvas(bgKey(z.id, 'gtop'), groundTopTexture(z).cv);
  }
}

export function generateTextures(scene: Phaser.Scene): void {
  makeTiles(scene);
  for (const k of ['ironhorse', 'auger', 'ram'] as LocoKind[])
    for (let f = 0; f < 2; f++) scene.textures.addCanvas(`loco_${k}_${f}`, drawLoco(k, f).cv);
  for (const k of ['tnt', 'ballast', 'magnet', 'tanker', 'rocket', 'tesla', 'relay', 'bumper', 'cryo'] as CarKind[])
    for (let f = 0; f < 2; f++) scene.textures.addCanvas(`car_${k}_${f}`, drawCar(k, f).cv);
  misc(scene);
  backgrounds(scene);
}

/** UI(HTML)용 아이콘: 기관차·객차 스프라이트를 dataURL로 */
export function unitIconURL(kind: string, isLoco: boolean): string {
  const g = isLoco ? drawLoco(kind as LocoKind, 0) : drawCar(kind as CarKind, 0);
  return g.cv.toDataURL();
}

export function chipIconURL(): string {
  const g = new Px(9, 9);
  g.map(0, 0, [
    '.y.y.y.y.',
    'yOOOOOOOy',
    '.OwyyyyO.',
    'yOyooooOy',
    '.OyoCCoO.',
    'yOyooooOy',
    '.OyyyyyO.',
    'yOOOOOOOy',
    '.y.y.y.y.',
  ], { y: P.yellow, O: P.orange, o: P.amber, w: P.white, C: P.cyan });
  return g.cv.toDataURL();
}

export function tileIconURL(m: number): string {
  const g = new Px(CELL, CELL);
  drawTile(g, 0, 0, m, 0);
  return g.cv.toDataURL();
}

export function scrapIconURL(): string {
  const g = new Px(9, 9);
  g.map(0, 0, [
    '...y.y...',
    '..yOOOy..',
    '.yOOOOOy.',
    'yOOk.kOOy',
    '.OO...OO.',
    'yOOk.kOOy',
    '.yOOOOOy.',
    '..yOOOy..',
    '...y.y...',
  ], { y: P.yellow, O: P.amber, k: P.orange });
  return g.cv.toDataURL();
}
