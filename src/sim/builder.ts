import { M } from '../data/materials';

/**
 * 구조물 작성 도구. 좌표는 작성 편의를 위해 x=왼쪽부터 열, y=바닥부터 위로 센다.
 * 내부 그리드는 행 0이 맨 위다.
 */
export class Builder {
  readonly W: number;
  readonly H: number;
  readonly mat: Uint8Array;

  constructor(W: number, H: number) {
    this.W = W;
    this.H = H;
    this.mat = new Uint8Array(W * H);
  }

  idx(x: number, y: number): number {
    return (this.H - 1 - y) * this.W + x;
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.W && y < this.H;
  }

  set(x: number, y: number, m: number): this {
    if (this.inside(x, y)) this.mat[this.idx(x, y)] = m;
    return this;
  }

  get(x: number, y: number): number {
    return this.inside(x, y) ? this.mat[this.idx(x, y)] : M.EMPTY;
  }

  fill(x: number, y: number, w: number, h: number, m: number): this {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, m);
    return this;
  }

  clear(x: number, y: number, w: number, h: number): this {
    return this.fill(x, y, w, h, M.EMPTY);
  }

  /** 비어있는 칸만 채운다 */
  fillEmpty(x: number, y: number, w: number, h: number, m: number): this {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) if (this.get(xx, yy) === M.EMPTY) this.set(xx, yy, m);
    return this;
  }

  /** 특정 재질을 다른 재질로 바꾼다 */
  replace(x: number, y: number, w: number, h: number, from: number, to: number): this {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) if (this.get(xx, yy) === from) this.set(xx, yy, to);
    return this;
  }

  hline(x: number, y: number, w: number, m: number): this {
    return this.fill(x, y, w, 1, m);
  }

  vline(x: number, y: number, h: number, m: number): this {
    return this.fill(x, y, 1, h, m);
  }

  frame(x: number, y: number, w: number, h: number, m: number): this {
    this.hline(x, y, w, m);
    this.hline(x, y + h - 1, w, m);
    this.vline(x, y, h, m);
    this.vline(x + w - 1, y, h, m);
    return this;
  }

  /** X자 가새가 들어간 강철 트러스 */
  lattice(x: number, y: number, w: number, h: number, m: number): this {
    this.frame(x, y, w, h, m);
    const n = Math.min(w, h);
    for (let i = 0; i < n; i++) {
      this.set(x + Math.floor((i * (w - 1)) / Math.max(1, n - 1)), y + i, m);
      this.set(x + w - 1 - Math.floor((i * (w - 1)) / Math.max(1, n - 1)), y + i, m);
    }
    return this;
  }

  /** 격자 모양 창문 (벽 안쪽에만) */
  windows(x: number, y: number, w: number, h: number, m: number, sx = 3, sy = 3, ww = 2, wh = 1): this {
    for (let yy = y; yy + wh <= y + h; yy += sy)
      for (let xx = x; xx + ww <= x + w; xx += sx) this.fill(xx, yy, ww, wh, m);
    return this;
  }

  /**
   * 여러 층 건물: 외벽 + 층 슬래브 + 창문, 내부는 비어있다.
   * 반환값은 각 층 바닥의 y 목록.
   */
  building(o: {
    x: number; y: number; w: number; floors: number; floorH: number;
    wall: number; slab: number; window?: number; windowEvery?: number; pillars?: number[]; pillarMat?: number;
    roof?: number;
  }): number[] {
    const { x, y, w, floors, floorH, wall, slab } = o;
    const floorYs: number[] = [];
    for (let f = 0; f < floors; f++) {
      const fy = y + f * floorH;
      floorYs.push(fy);
      this.hline(x, fy, w, slab);
      this.vline(x, fy + 1, floorH - 1, wall);
      this.vline(x + w - 1, fy + 1, floorH - 1, wall);
      if (o.pillars) for (const px of o.pillars) this.vline(x + px, fy + 1, floorH - 1, o.pillarMat ?? wall);
      if (o.window !== undefined && floorH >= 4) {
        const wy = fy + 2;
        const every = o.windowEvery ?? 0;
        this.set(x, wy, o.window).set(x, wy + 1, o.window);
        this.set(x + w - 1, wy, o.window).set(x + w - 1, wy + 1, o.window);
        if (every > 0) for (let xx = x + 3; xx < x + w - 3; xx += every) this.fill(xx, fy + floorH - 1, 2, 1, o.window);
      }
    }
    const top = y + floors * floorH;
    this.hline(x, top, w, o.roof ?? slab);
    floorYs.push(top);
    return floorYs;
  }

  /** 직각 경로 파이프 */
  pipe(points: [number, number][], m: number = M.PIPE): this {
    for (let i = 0; i + 1 < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[i + 1];
      const dx = Math.sign(x1 - x0);
      const dy = Math.sign(y1 - y0);
      let xx = x0;
      let yy = y0;
      this.set(xx, yy, m);
      while (xx !== x1 || yy !== y1) {
        if (xx !== x1) xx += dx;
        else yy += dy;
        this.set(xx, yy, m);
      }
    }
    return this;
  }

  /** 좌우 대칭 복사 (x=0..W/2 → 오른쪽) */
  mirror(): this {
    for (let y = 0; y < this.H; y++)
      for (let x = 0; x < Math.floor(this.W / 2); x++) this.set(this.W - 1 - x, y, this.get(x, y));
    return this;
  }

  /** 행 우선 인덱스 목록으로 특정 재질 셀을 찾는다 */
  find(m: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.mat.length; i++) if (this.mat[i] === m) out.push(i);
    return out;
  }
}
