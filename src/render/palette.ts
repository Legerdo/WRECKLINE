// Endesga 32 기반 팔레트. 모든 스프라이트와 이펙트가 이 색만 쓰도록 해 화면 톤을 통일한다.
export const P = {
  ink: 0x181425,
  navy: 0x262b44,
  slate: 0x3a4466,
  steel: 0x5a6988,
  silver: 0x8b9bb4,
  pale: 0xc0cbdc,
  white: 0xffffff,
  yellow: 0xfee761,
  amber: 0xfeae34,
  orange: 0xf77622,
  red: 0xe43b44,
  crimson: 0xa22633,
  hot: 0xff0044,
  choco: 0x3e2731,
  brown: 0x733e39,
  tan: 0xb86f50,
  sand: 0xe4a672,
  cream: 0xead4aa,
  rust: 0xbe4a2f,
  clay: 0xd77643,
  green: 0x63c74d,
  forest: 0x3e8948,
  pine: 0x265c42,
  deep: 0x193c3e,
  blue: 0x124e89,
  sky: 0x0099db,
  cyan: 0x2ce8f5,
  plum: 0x68386c,
  magenta: 0xb55088,
  pink: 0xf6757a,
  skin: 0xe8b796,
  peach: 0xc28569,
  ice: 0x9ee6ff,
  frost: 0xc0f4ff,
} as const;

export function hex(c: number): string {
  return '#' + c.toString(16).padStart(6, '0');
}

export function mix(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}
