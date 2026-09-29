// 픽셀 스냅 파티클. 순수 연출이며 시뮬레이션 결과에 영향을 주지 않는다.
import Phaser from 'phaser';
import { mix } from './palette';

export const enum PK {
  DEBRIS = 0,
  SPARK = 1,
  SMOKE = 2,
  FIRE = 3,
  SHARD = 4,
  DUST = 5,
  ELEC = 6,
  EMBER = 7,
}

export interface SpawnOpts {
  kind: PK;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: number;
  color2?: number;
  size?: number;
  grav?: number;
  drag?: number;
  bounce?: number;
}

export class Particles {
  readonly cap: number;
  n = 0;
  private x: Float32Array;
  private y: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private c1: Uint32Array;
  private c2: Uint32Array;
  private size: Float32Array;
  private grav: Float32Array;
  private drag: Float32Array;
  private bounce: Float32Array;
  private kind: Uint8Array;
  private readonly gfx: Phaser.GameObjects.Graphics;
  private readonly glow: Phaser.GameObjects.Graphics;
  /** 0~1: 설정의 파티클 양 */
  density = 1;
  groundY = 1e9;
  solidAt: (x: number, y: number) => boolean = () => false;

  constructor(scene: Phaser.Scene, cap = 4000, depth = 50) {
    this.cap = cap;
    this.x = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.max = new Float32Array(cap);
    this.c1 = new Uint32Array(cap);
    this.c2 = new Uint32Array(cap);
    this.size = new Float32Array(cap);
    this.grav = new Float32Array(cap);
    this.drag = new Float32Array(cap);
    this.bounce = new Float32Array(cap);
    this.kind = new Uint8Array(cap);
    this.gfx = scene.add.graphics().setDepth(depth);
    this.glow = scene.add.graphics().setDepth(depth + 1).setBlendMode(Phaser.BlendModes.ADD);
  }

  clear(): void {
    this.n = 0;
    this.gfx.clear();
    this.glow.clear();
  }

  /** 밀도 설정을 반영한 개수 */
  count(n: number): number {
    const v = n * this.density;
    const f = Math.floor(v);
    return f + (Math.random() < v - f ? 1 : 0);
  }

  spawn(o: SpawnOpts): void {
    let i = this.n;
    if (i >= this.cap) {
      // 가장 오래된 것 대신 무작위 교체
      i = Math.floor(Math.random() * this.cap);
    } else this.n++;
    this.x[i] = o.x;
    this.y[i] = o.y;
    this.vx[i] = o.vx;
    this.vy[i] = o.vy;
    this.life[i] = o.life;
    this.max[i] = o.life;
    this.c1[i] = o.color;
    this.c2[i] = o.color2 ?? o.color;
    this.size[i] = o.size ?? 1;
    this.grav[i] = o.grav ?? (o.kind === PK.DEBRIS || o.kind === PK.SHARD ? 420 : 0);
    this.drag[i] = o.drag ?? 0;
    this.bounce[i] = o.bounce ?? 0.35;
    this.kind[i] = o.kind;
  }

  /** 방향성 파편 분출 */
  burst(kind: PK, x: number, y: number, n: number, speed: number, color: number, o: Partial<SpawnOpts> & { dir?: number; spread?: number; color2?: number; colors?: number[] } = {}): void {
    const cnt = this.count(n);
    const spread = o.spread ?? Math.PI * 2;
    const dir = o.dir ?? -Math.PI / 2;
    for (let k = 0; k < cnt; k++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const s = speed * (0.35 + Math.random() * 0.8);
      const col = o.colors ? o.colors[Math.floor(Math.random() * o.colors.length)] : color;
      this.spawn({
        kind, x: x + (Math.random() - 0.5) * 4, y: y + (Math.random() - 0.5) * 4,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: (o.life ?? 0.6) * (0.6 + Math.random() * 0.7),
        color: col, color2: o.color2, size: o.size ?? 1, grav: o.grav, drag: o.drag, bounce: o.bounce,
      });
    }
  }

  update(dt: number): void {
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const life = this.life[i] - dt;
      if (life <= 0) continue;
      const k = this.kind[i];
      let vx = this.vx[i];
      let vy = this.vy[i] + this.grav[i] * dt;
      const dr = this.drag[i];
      if (dr > 0) {
        const f = Math.max(0, 1 - dr * dt);
        vx *= f;
        vy *= f;
      }
      let x = this.x[i] + vx * dt;
      let y = this.y[i] + vy * dt;
      if (k === PK.DEBRIS || k === PK.SHARD) {
        if (y >= this.groundY - 1 && vy > 0) {
          y = this.groundY - 1;
          vy = -vy * this.bounce[i];
          vx *= 0.6;
          if (Math.abs(vy) < 20) {
            vy = 0;
            vx *= 0.8;
          }
        } else if (vy > 0 && this.solidAt(x, y + 1) && !this.solidAt(this.x[i], this.y[i])) {
          y = Math.floor(y / 8) * 8 + 7;
          vy = -vy * this.bounce[i] * 0.7;
          vx *= 0.6;
        }
      } else if (k === PK.SPARK || k === PK.ELEC || k === PK.EMBER || k === PK.FIRE) {
        if (y > this.groundY - 1) {
          y = this.groundY - 1;
          vy = -Math.abs(vy) * 0.25;
          vx *= 0.5;
        }
      } else if (k === PK.SMOKE || k === PK.DUST) {
        if (k === PK.SMOKE) vx += (Math.random() - 0.5) * 8 * dt;
        if (y > this.groundY - 2) {
          y = this.groundY - 2;
          vy = -Math.abs(vy) * 0.3 - 4;
        }
      } else if (k === PK.ELEC) {
        x += (Math.random() - 0.5) * 2;
      }
      if (life > 0) {
        this.x[w] = x;
        this.y[w] = y;
        this.vx[w] = vx;
        this.vy[w] = vy;
        this.life[w] = life;
        if (w !== i) {
          this.max[w] = this.max[i];
          this.c1[w] = this.c1[i];
          this.c2[w] = this.c2[i];
          this.size[w] = this.size[i];
          this.grav[w] = this.grav[i];
          this.drag[w] = this.drag[i];
          this.bounce[w] = this.bounce[i];
          this.kind[w] = k;
        }
        w++;
      }
    }
    this.n = w;
  }

  draw(): void {
    const g = this.gfx;
    const gl = this.glow;
    g.clear();
    gl.clear();
    for (let i = 0; i < this.n; i++) {
      const t = 1 - this.life[i] / this.max[i];
      const k = this.kind[i];
      let s = this.size[i];
      let col = this.c1[i];
      let alpha = 1;
      switch (k) {
        case PK.SMOKE:
          s = s * (1 + t * 1.6);
          alpha = 0.55 * (1 - t);
          col = mix(this.c1[i], this.c2[i], t);
          break;
        case PK.DUST:
          s = s * (1 + t);
          alpha = 0.7 * (1 - t);
          break;
        case PK.FIRE:
          col = t < 0.25 ? mix(0xfee761, this.c1[i], t * 4) : mix(this.c1[i], this.c2[i], (t - 0.25) / 0.75);
          s = Math.max(1, s * (1 - t * 0.6));
          break;
        case PK.SHARD:
          if ((i + Math.floor(t * 20)) % 5 === 0) col = 0xffffff;
          if (t > 0.8) s = Math.max(1, s - 1);
          break;
        case PK.SPARK:
        case PK.ELEC:
        case PK.EMBER:
          col = mix(this.c1[i], this.c2[i], t);
          break;
        case PK.DEBRIS:
          if (t > 0.85) s = Math.max(1, s - 1);
          break;
      }
      const px = Math.round(this.x[i] - s / 2);
      const py = Math.round(this.y[i] - s / 2);
      const sz = Math.max(1, Math.round(s));
      if (k === PK.SPARK || k === PK.ELEC || k === PK.EMBER) {
        gl.fillStyle(col, 1);
        gl.fillRect(px, py, sz, sz);
        if (k === PK.SPARK && t < 0.5) {
          // 짧은 궤적
          gl.fillRect(Math.round(px - this.vx[i] * 0.012), Math.round(py - this.vy[i] * 0.012), 1, 1);
        }
      } else {
        g.fillStyle(col, alpha);
        g.fillRect(px, py, sz, sz);
      }
    }
  }
}
