// 형상 이펙트(폭발구, 충격파 고리, 번개, 터널 폭풍, 셀 발광)와 월드 라벨.
import Phaser from 'phaser';
import { P, mix } from './palette';
import { CELL } from './textures';

type Fx =
  | { k: 'blast'; x: number; y: number; r: number; t: number; dur: number; hot: number }
  | { k: 'ring'; x: number; y: number; r0: number; r1: number; t: number; dur: number; color: number; w: number }
  | { k: 'bolt'; pts: number[]; t: number; dur: number; color: number }
  | { k: 'jet'; cells: number[]; W: number; t: number; dur: number }
  | { k: 'cells'; cells: number[]; W: number; t: number; dur: number; color: number }
  | { k: 'line'; x0: number; y0: number; x1: number; y1: number; t: number; dur: number; color: number };

interface Label {
  txt: Phaser.GameObjects.Text;
  t: number;
  dur: number;
  vy: number;
  big: boolean;
}

export class FxLayer {
  private list: Fx[] = [];
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly ga: Phaser.GameObjects.Graphics;
  private labels: Label[] = [];
  private pool: Phaser.GameObjects.Text[] = [];
  private readonly scene: Phaser.Scene;
  private lastLabel = new Map<string, number>();
  enabledLabels = true;
  time = 0;
  /** 카메라 배율 보정 (2배 확대 시 0.5) */
  labelScale = 1;

  constructor(scene: Phaser.Scene, depth: number) {
    this.scene = scene;
    this.g = scene.add.graphics().setDepth(depth);
    this.ga = scene.add.graphics().setDepth(depth + 1).setBlendMode(Phaser.BlendModes.ADD);
  }

  clear(): void {
    this.list.length = 0;
    this.g.clear();
    this.ga.clear();
    for (const l of this.labels) {
      l.txt.setVisible(false);
      this.pool.push(l.txt);
    }
    this.labels.length = 0;
  }

  blast(x: number, y: number, r: number, hot = 1, dur = 0.42): void {
    this.list.push({ k: 'blast', x, y, r, t: 0, dur, hot });
  }
  ring(x: number, y: number, r0: number, r1: number, color: number, dur = 0.35, w = 1): void {
    this.list.push({ k: 'ring', x, y, r0, r1, t: 0, dur, color, w });
  }
  bolt(pts: number[], color = P.cyan, dur = 0.16): void {
    this.list.push({ k: 'bolt', pts, t: 0, dur, color });
  }
  jet(cells: number[], W: number): void {
    let maxD = 0;
    for (let k = 1; k < cells.length; k += 2) maxD = Math.max(maxD, cells[k]);
    this.list.push({ k: 'jet', cells, W, t: 0, dur: maxD * 0.016 + 0.35 });
  }
  cells(cells: number[], W: number, color: number, dur = 0.3): void {
    this.list.push({ k: 'cells', cells, W, t: 0, dur, color });
  }
  line(x0: number, y0: number, x1: number, y1: number, color: number, dur = 0.2): void {
    this.list.push({ k: 'line', x0, y0, x1, y1, t: 0, dur, color });
  }

  /** 월드 좌표 라벨. key가 같으면 gap 초 안에 다시 띄우지 않는다 */
  label(x: number, y: number, text: string, color: number, opts: { big?: boolean; key?: string; gap?: number; dur?: number } = {}): void {
    if (!this.enabledLabels && !opts.big) return;
    const key = opts.key ?? text;
    const last = this.lastLabel.get(key) ?? -99;
    if (this.time - last < (opts.gap ?? 0.35)) return;
    this.lastLabel.set(key, this.time);
    if (this.labels.length > 7) {
      const old = this.labels.shift()!;
      old.txt.setVisible(false);
      this.pool.push(old.txt);
    }
    const txt =
      this.pool.pop() ??
      this.scene.add.text(0, 0, '', { fontFamily: 'Galmuri11', fontSize: '12px', color: '#fff' }).setDepth(80).setOrigin(0.5, 1);
    txt.setText(text);
    txt.setFontSize(opts.big ? 24 : 12);
    txt.setColor('#' + color.toString(16).padStart(6, '0'));
    txt.setStroke('#181425', opts.big ? 4 : 3);
    // 가까운 라벨과 겹치지 않도록 위로 쌓는다
    let ly = y;
    const lh = (opts.big ? 26 : 14) * this.labelScale;
    for (let guard = 0; guard < 6; guard++) {
      const hit = this.labels.some((l) => Math.abs(l.txt.x - x) < 60 * this.labelScale && Math.abs(l.txt.y - ly) < lh);
      if (!hit) break;
      ly -= lh;
    }
    txt.setPosition(Math.round(x), Math.round(ly));
    txt.setVisible(true).setAlpha(1).setScale((opts.big ? 1.6 : 1.3) * this.labelScale);
    this.labels.push({ txt, t: 0, dur: opts.dur ?? (opts.big ? 1.1 : 0.8), vy: opts.big ? -14 : -26, big: !!opts.big });
  }

  update(dt: number): void {
    this.time += dt;
    let w = 0;
    for (const f of this.list) {
      f.t += dt;
      if (f.t < f.dur) this.list[w++] = f;
    }
    this.list.length = w;
    let lw = 0;
    for (const l of this.labels) {
      l.t += dt;
      if (l.t >= l.dur) {
        l.txt.setVisible(false);
        this.pool.push(l.txt);
        continue;
      }
      const q = l.t / l.dur;
      const pop = q < 0.12 ? 1 + (1 - q / 0.12) * (l.big ? 0.6 : 0.3) : 1;
      l.txt.setScale(pop * this.labelScale);
      l.txt.y += l.vy * dt * (q < 0.5 ? 1 : 0.3) * this.labelScale;
      l.txt.setAlpha(q > 0.75 ? 1 - (q - 0.75) / 0.25 : 1);
      this.labels[lw++] = l;
    }
    this.labels.length = lw;
  }

  draw(): void {
    const g = this.g;
    const ga = this.ga;
    g.clear();
    ga.clear();
    for (const f of this.list) {
      const q = f.t / f.dur;
      switch (f.k) {
        case 'blast': {
          const R = f.r * CELL;
          if (q < 0.12) {
            ga.fillStyle(P.white, 1);
            ga.fillCircle(Math.round(f.x), Math.round(f.y), Math.max(2, R * (0.35 + q * 3)));
          }
          const grow = q < 0.35 ? q / 0.35 : 1;
          const shrink = q < 0.35 ? 1 : 1 - (q - 0.35) / 0.65;
          const rr = R * (0.45 + 0.55 * grow) * (0.35 + 0.65 * shrink);
          const layers: [number, number][] = [
            [mix(P.crimson, P.choco, q), 1],
            [mix(P.orange, P.red, q), 0.78],
            [mix(P.yellow, P.orange, q), 0.52],
            [P.white, 0.25 * f.hot * (1 - q)],
          ];
          for (const [c, s] of layers) {
            if (s <= 0.02) continue;
            g.fillStyle(c, q > 0.7 ? 1 - (q - 0.7) / 0.3 : 1);
            g.fillCircle(Math.round(f.x), Math.round(f.y), Math.max(1, rr * s));
          }
          ga.lineStyle(1, P.amber, 1 - q);
          ga.strokeCircle(Math.round(f.x), Math.round(f.y), R * (0.6 + q * 0.9));
          break;
        }
        case 'ring': {
          const r = f.r0 + (f.r1 - f.r0) * (1 - (1 - q) * (1 - q));
          ga.lineStyle(f.w, f.color, 1 - q);
          ga.strokeCircle(Math.round(f.x), Math.round(f.y), Math.max(1, r));
          break;
        }
        case 'bolt': {
          if (Math.floor(f.t * 60) % 3 === 2) break;
          ga.lineStyle(1, q < 0.4 ? P.white : f.color, 1);
          for (let k = 0; k + 3 < f.pts.length; k += 2) {
            const x0 = f.pts[k];
            const y0 = f.pts[k + 1];
            const x1 = f.pts[k + 2];
            const y1 = f.pts[k + 3];
            const segs = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 6));
            let px = x0;
            let py = y0;
            ga.beginPath();
            ga.moveTo(px, py);
            for (let s = 1; s <= segs; s++) {
              const t = s / segs;
              const j = s === segs ? 0 : 3;
              px = x0 + (x1 - x0) * t + (Math.random() - 0.5) * j * 2;
              py = y0 + (y1 - y0) * t + (Math.random() - 0.5) * j * 2;
              ga.lineTo(Math.round(px), Math.round(py));
            }
            ga.strokePath();
          }
          break;
        }
        case 'jet': {
          const front = f.t / 0.016;
          for (let k = 0; k < f.cells.length; k += 2) {
            const d = f.cells[k + 1];
            const age = front - d;
            if (age < 0 || age > 14) continue;
            const i = f.cells[k];
            const x = (i % f.W) * CELL;
            const y = Math.floor(i / f.W) * CELL;
            const a = 1 - age / 14;
            ga.fillStyle(age < 3 ? P.yellow : P.orange, a * 0.85);
            ga.fillRect(x, y, CELL, CELL);
          }
          break;
        }
        case 'cells': {
          ga.fillStyle(f.color, (1 - q) * 0.8);
          for (const i of f.cells) ga.fillRect((i % f.W) * CELL, Math.floor(i / f.W) * CELL, CELL, CELL);
          break;
        }
        case 'line': {
          ga.lineStyle(2, f.color, 1 - q);
          ga.lineBetween(f.x0, f.y0, f.x1, f.y1);
          break;
        }
      }
    }
  }
}
