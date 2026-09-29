// 재질 정의. 시뮬레이션 규칙(체력, 반응)과 표현(파편 색, 소리 계열)을 한곳에서 관리한다.

export const M = {
  EMPTY: 0,
  BRICK: 1,
  CONCRETE: 2,
  GLASS: 3,
  WOOD: 4,
  STEEL: 5,
  CRATE: 6,
  RARE: 7,
  FUEL: 8,
  PIPE: 9,
  TRANSFORMER: 10,
  CABLE: 11,
  RUBBER: 12,
  ICE: 13,
  CORE: 14,
  FOUNDATION: 15,
  ARMOR: 16,
  HEART: 17,
  SPRING: 18,
} as const;

export type MatId = number;

export type SoundClass =
  | 'brick' | 'concrete' | 'glass' | 'wood' | 'steel' | 'crate' | 'fuel'
  | 'pipe' | 'electric' | 'rubber' | 'ice' | 'core' | 'none';

export interface MaterialDef {
  id: MatId;
  key: string;
  name: string;
  hp: number;
  scrap: number;
  /** 하중 계산용 무게 */
  weight: number;
  /** 열차·낙하 충격 피해 배수 */
  impact: number;
  /** 폭발 피해 배수 */
  blast: number;
  /** 화염 피해 배수 */
  fire: number;
  /** 전기 피해 배수 */
  elec: number;
  conductive?: boolean;
  flammable?: boolean;
  explosive?: { r: number; power: number };
  /** 깨질 때 같은 계열 이웃에 전달하는 파쇄 피해 */
  shatter?: number;
  bounce?: boolean;
  spring?: boolean;
  fireConduit?: boolean;
  indestructible?: boolean;
  overload?: boolean;
  /** 파편 팔레트 [주색, 밝은색, 어두운색] */
  debris: [number, number, number];
  sound: SoundClass;
  /** 약점 표식 설명용 */
  hint?: string;
}

const defs: MaterialDef[] = [
  { id: M.EMPTY, key: 'empty', name: '빈칸', hp: 0, scrap: 0, weight: 0, impact: 0, blast: 0, fire: 0, elec: 0, debris: [0, 0, 0], sound: 'none' },
  { id: M.BRICK, key: 'brick', name: '벽돌', hp: 9, scrap: 2, weight: 1, impact: 1, blast: 1.1, fire: 0.35, elec: 0, debris: [0xa05b53, 0xd08159, 0x5d2c28], sound: 'brick', hint: '벽돌 벽' },
  { id: M.CONCRETE, key: 'concrete', name: '콘크리트', hp: 15, scrap: 2, weight: 1.2, impact: 1, blast: 1, fire: 0.3, elec: 0, debris: [0x8b9bb4, 0xc0cbdc, 0x5a6988], sound: 'concrete', hint: '콘크리트' },
  { id: M.GLASS, key: 'glass', name: '유리', hp: 2, scrap: 1, weight: 0.4, impact: 1, blast: 2, fire: 0.6, elec: 0, shatter: 3, debris: [0x9ee6ff, 0xffffff, 0x5ab4d9], sound: 'glass', hint: '유리창' },
  { id: M.WOOD, key: 'wood', name: '목재', hp: 5, scrap: 1, weight: 0.6, impact: 1, blast: 1.3, fire: 3, elec: 0, flammable: true, debris: [0xb86f50, 0xe4a672, 0x733e39], sound: 'wood', hint: '목재' },
  { id: M.STEEL, key: 'steel', name: '강철', hp: 32, scrap: 5, weight: 1.6, impact: 1, blast: 0.6, fire: 0.15, elec: 0.5, conductive: true, debris: [0x5a6988, 0xc0cbdc, 0x262b44], sound: 'steel', hint: '강철 골조' },
  { id: M.CRATE, key: 'crate', name: '화물', hp: 4, scrap: 14, weight: 0.5, impact: 1, blast: 1.5, fire: 2, elec: 0, flammable: true, debris: [0xe4a672, 0xfeae34, 0x9e5a3b], sound: 'crate', hint: '화물 상자' },
  { id: M.RARE, key: 'rare', name: '희귀 화물', hp: 5, scrap: 60, weight: 0.5, impact: 1, blast: 1.5, fire: 1, elec: 0, debris: [0xfee761, 0xffffff, 0xfeae34], sound: 'crate', hint: '희귀 화물' },
  { id: M.FUEL, key: 'fuel', name: '연료통', hp: 6, scrap: 3, weight: 0.8, impact: 1, blast: 2, fire: 4, elec: 0.8, explosive: { r: 2.6, power: 24 }, debris: [0xe43b44, 0xfeae34, 0x3e2731], sound: 'fuel', hint: '연료통' },
  { id: M.PIPE, key: 'pipe', name: '연료관', hp: 6, scrap: 2, weight: 0.5, impact: 1, blast: 1.5, fire: 3, elec: 0.5, fireConduit: true, debris: [0xf77622, 0xfeae34, 0x733e39], sound: 'pipe', hint: '연료관' },
  { id: M.TRANSFORMER, key: 'transformer', name: '변압기', hp: 20, scrap: 7, weight: 1.4, impact: 1, blast: 0.9, fire: 0.5, elec: 1, conductive: true, overload: true, debris: [0x3a4466, 0x2ce8f5, 0x181425], sound: 'electric', hint: '변압기' },
  { id: M.CABLE, key: 'cable', name: '전선', hp: 3, scrap: 1, weight: 0.2, impact: 1, blast: 1.5, fire: 1, elec: 0, conductive: true, debris: [0x262b44, 0xfee761, 0x181425], sound: 'electric', hint: '전선망' },
  { id: M.RUBBER, key: 'rubber', name: '고무', hp: 26, scrap: 2, weight: 0.8, impact: 0.25, blast: 1.2, fire: 2.2, elec: 0, flammable: true, bounce: true, debris: [0x3e2731, 0xb55088, 0x181425], sound: 'rubber', hint: '고무 완충벽' },
  { id: M.ICE, key: 'ice', name: '얼음', hp: 8, scrap: 2, weight: 0.9, impact: 1, blast: 1.3, fire: 5, elec: 0, shatter: 5, debris: [0xc0f4ff, 0xffffff, 0x5ab4d9], sound: 'ice', hint: '얼음벽' },
  { id: M.CORE, key: 'core', name: '재건 코어', hp: 40, scrap: 45, weight: 1.5, impact: 1, blast: 1, fire: 0.3, elec: 0.6, debris: [0x2ce8f5, 0xffffff, 0x0099db], sound: 'core', hint: '재건 코어' },
  { id: M.FOUNDATION, key: 'foundation', name: '암반 기초', hp: 9999, scrap: 0, weight: 2, impact: 0, blast: 0, fire: 0, elec: 0, indestructible: true, debris: [0x262b44, 0x3a4466, 0x181425], sound: 'concrete', hint: '파괴 불가 기초' },
  { id: M.ARMOR, key: 'armor', name: '장갑판', hp: 70, scrap: 8, weight: 2, impact: 0.55, blast: 0.55, fire: 0.1, elec: 0.4, conductive: true, debris: [0x3a4466, 0x8b9bb4, 0x181425], sound: 'steel', hint: '장갑판' },
  { id: M.HEART, key: 'heart', name: '모체 심장', hp: 480, scrap: 120, weight: 2, impact: 0.35, blast: 1, fire: 0.4, elec: 1, conductive: true, debris: [0xff0044, 0xffffff, 0x68386c], sound: 'core', hint: '모체 심장' },
  { id: M.SPRING, key: 'spring', name: '반동 패드', hp: 18, scrap: 3, weight: 0.8, impact: 0.3, blast: 1, fire: 1.2, elec: 0, spring: true, debris: [0xfee761, 0xb55088, 0x3e2731], sound: 'rubber', hint: '반동 패드' },
];

export const MATERIALS: MaterialDef[] = defs;

export function mat(id: MatId): MaterialDef {
  return MATERIALS[id];
}

/** 파쇄 계열(같은 계열끼리만 파쇄가 전파된다) */
export function brittleClass(id: MatId): number {
  if (id === M.GLASS) return 1;
  if (id === M.ICE) return 2;
  return 0;
}
