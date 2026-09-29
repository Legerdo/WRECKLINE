// 카메라 연출: 초점 추적, 흔들림(트라우마), 방향 충격, 줌 펀치, 섬광, REDLINE 비네트.
import Phaser from 'phaser';
import { P } from './palette';

export class Director {
  readonly cam: Phaser.Cameras.Scene2D.Camera;
  fx = 0;
  fy = 0;
  tx = 0;
  ty = 0;
  /** 초점 추적 속도 (1/초) */
  follow = 4;
  private trauma = 0;
  private ix = 0;
  private iy = 0;
  private ivx = 0;
  private ivy = 0;
  private punch = 0;
  private flashA = 0;
  private readonly flash: Phaser.GameObjects.Rectangle;
  private readonly vignette: Phaser.GameObjects.Image;
  private vigTarget = 0;
  private vigA = 0;
  private t = 0;
  shakeScale = 0.8;
  flashScale = 0.7;
  reduced = false;
  /** 정수 배율 (1 또는 2) — 픽셀이 고르게 유지된다 */
  baseZoom = 1;

  private readonly overlayCam: Phaser.Cameras.Scene2D.Camera;

  /** scene: 월드, overlay: 배율 영향을 받지 않는 화면 고정 레이어 */
  constructor(scene: Phaser.Scene, overlay: Phaser.Scene) {
    this.cam = scene.cameras.main;
    this.cam.setRoundPixels(true);
    this.overlayCam = overlay.cameras.main;
    this.flash = overlay.add.rectangle(0, 0, 10, 10, P.white, 1).setOrigin(0).setDepth(200).setAlpha(0);
    this.vignette = overlay.add.image(0, 0, 'vignette').setOrigin(0).setDepth(140).setAlpha(0);
    this.resize();
  }

  resize(): void {
    const w = this.cam.width;
    const h = this.cam.height;
    this.overlayCam.setSize(w, h);
    this.flash.setSize(w, h);
    this.vignette.setDisplaySize(w, h);
  }

  snap(x: number, y: number): void {
    this.fx = this.tx = x;
    this.fy = this.ty = y;
    this.cam.centerOn(x, y);
  }

  focus(x: number, y: number): void {
    this.tx = x;
    this.ty = y;
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** 방향 충격 (px) */
  impulse(dx: number, dy: number): void {
    if (this.reduced) return;
    this.ivx += dx * 18 * this.shakeScale;
    this.ivy += dy * 18 * this.shakeScale;
  }

  zoomPunch(a: number): void {
    if (this.reduced) return;
    this.punch = Math.max(this.punch, a);
  }

  doFlash(a: number, color: number = P.white): void {
    const v = a * this.flashScale * (this.reduced ? 0.35 : 1);
    if (v <= 0.01) return;
    this.flash.setFillStyle(color, 1);
    this.flashA = Math.max(this.flashA, Math.min(0.85, v));
  }

  redline(on: boolean): void {
    this.vigTarget = on ? 0.6 : 0;
  }

  update(dt: number): void {
    this.t += dt;
    const k = 1 - Math.exp(-this.follow * dt);
    this.fx += (this.tx - this.fx) * k;
    this.fy += (this.ty - this.fy) * k;
    // 방향 충격: 감쇠 스프링
    this.ivx += (-this.ix * 180 - this.ivx * 16) * dt;
    this.ivy += (-this.iy * 180 - this.ivy * 16) * dt;
    this.ix += this.ivx * dt;
    this.iy += this.ivy * dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    const s = this.reduced ? 0 : this.trauma * this.trauma * 9 * this.shakeScale;
    const sx = s * (Math.sin(this.t * 71.3) + Math.sin(this.t * 43.1) * 0.5) * 0.66;
    const sy = s * (Math.sin(this.t * 67.7 + 1.3) + Math.sin(this.t * 39.9) * 0.5) * 0.66;
    this.punch = Math.max(0, this.punch - dt * 0.5);
    this.cam.setZoom(this.baseZoom * (1 + this.punch));
    this.cam.centerOn(this.fx + sx + this.ix, this.fy + sy + this.iy);
    this.flashA = Math.max(0, this.flashA - dt * 4.5);
    this.flash.setAlpha(this.flashA);
    this.vigA += (this.vigTarget - this.vigA) * Math.min(1, dt * 4);
    const pulse = this.vigTarget > 0 ? 0.85 + 0.15 * Math.sin(this.t * 9) : 1;
    this.vignette.setAlpha(this.vigA * pulse);
  }
}
