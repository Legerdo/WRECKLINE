// 기관차·객차·튜닝 칩 데이터. 시뮬레이션은 여기의 수치 함수만 읽는다.

export type LocoKind = 'ironhorse' | 'auger' | 'ram';
export type CarKind =
  | 'tnt' | 'tesla' | 'magnet' | 'rocket' | 'bumper' | 'ballast' | 'tanker' | 'cryo' | 'relay';
export type ChipKind =
  | 'reverse' | 'fuse' | 'turbo' | 'blastcore' | 'conductor' | 'magcoil'
  | 'redboiler' | 'compactor' | 'frosthead' | 'leap';

export interface LocoDef {
  kind: LocoKind;
  name: string;
  short: string;
  desc: string;
  mass: number;
  /** 관통(0~0.6): 블록 파괴 시 소모 에너지 감소 */
  pen: number;
  /** 첫 충돌 충격파 */
  shock: { r: number; power: number; energyLoss: number };
  ricochet: number;
  /** 튕김 충격파 배수 */
  bounceShockMult: number;
}

export const LOCOS: Record<LocoKind, LocoDef> = {
  ironhorse: {
    kind: 'ironhorse', name: '철마 7호', short: '철마',
    desc: '균형 잡힌 보선 기관차. 첫 충돌에 작은 충격파를 낸다.',
    mass: 4, pen: 0.1, shock: { r: 1.8, power: 10, energyLoss: 0.05 }, ricochet: 0, bounceShockMult: 1,
  },
  auger: {
    kind: 'auger', name: '송곳 굴착기', short: '송곳',
    desc: '회전 드릴 선두. 블록을 뚫을 때 속도를 거의 잃지 않아 깊숙한 코어까지 파고든다. 충격파는 없다.',
    mass: 3.6, pen: 0.48, shock: { r: 0, power: 0, energyLoss: 0 }, ricochet: 0, bounceShockMult: 0.6,
  },
  ram: {
    kind: 'ram', name: '파성추 II', short: '파성추',
    desc: '거대한 망치 선두. 첫 충돌에 구조물 정면 전체를 뒤흔드는 충격파를 내지만 깊이 들어가지 못한다.',
    mass: 6.5, pen: -0.15, shock: { r: 3.8, power: 34, energyLoss: 0.35 }, ricochet: 1, bounceShockMult: 1.8,
  },
};

export interface CarDef {
  kind: CarKind;
  name: string;
  short: string;
  role: string;
  desc: string;
  mass: number;
  /** 발동 시점 설명 */
  when: string;
  /** 레벨업 기본가 (Lv2 비용) */
  base: number;
}

export const CARS: Record<CarKind, CarDef> = {
  tnt: {
    kind: 'tnt', name: '화약차', short: '화약', role: '폭발',
    desc: '정지하면 폭발한다. 폭압이 뚫린 터널을 따라 달려 막힌 벽을 때린다. 연료에 불을 붙인다.',
    mass: 1.2, when: '정지 시', base: 200,
  },
  ballast: {
    kind: 'ballast', name: '추차', short: '추', role: '무게',
    desc: '무거워서 열차 전체의 돌파력을 높인다. 정지하면 쇠추를 떨어뜨려 아래층 바닥을 꿰뚫는다.',
    mass: 3, when: '정지 시', base: 280,
  },
  magnet: {
    kind: 'magnet', name: '자석차', short: '자석', role: '회수',
    desc: '지나가며 주변 고철을 1.25배로 빨아들인다. 정지하면 강한 자기 펄스로 넓은 범위의 고철을 끌어오고 강철을 뜯어낸다.',
    mass: 1.4, when: '항상 · 정지 시 펄스', base: 320,
  },
  tanker: {
    kind: 'tanker', name: '연료차', short: '연료', role: '화염',
    desc: '지나간 터널에 연료 자국을 남긴다. 정지하거나 폭발에 닿으면 터지며 자국을 따라 불길이 달린다.',
    mass: 1.6, when: '이동 중 · 정지/피폭 시', base: 380,
  },
  rocket: {
    kind: 'rocket', name: '로켓차', short: '로켓', role: '분기',
    desc: '첫 충돌 순간 분리되어 위쪽 대각선으로 따로 돌진한다. 멈춘 곳에서 폭발한다.',
    mass: 1.0, when: '첫 충돌 시', base: 420,
  },
  tesla: {
    kind: 'tesla', name: '전격차', short: '전격', role: '전기',
    desc: '정지하면 방전한다. 전기는 강철·전선을 타고 퍼지며 변압기를 과부하시켜 터뜨린다.',
    mass: 1.3, when: '정지 시', base: 500,
  },
  relay: {
    kind: 'relay', name: '연결기차', short: '연결', role: '순서',
    desc: '바로 앞 객차(또는 기관차)의 능력을 자기 위치에서 한 번 더 발동한다. 배치 순서가 곧 전략이다.',
    mass: 0.9, when: '정지 시(앞 칸 복제)', base: 600,
  },
  bumper: {
    kind: 'bumper', name: '범퍼차', short: '범퍼', role: '튕김',
    desc: '뚫지 못하는 벽에 막히면 멈추지 않고 대각선으로 튕겨 나간다. 튕길 때마다 충격파를 낸다.',
    mass: 1.4, when: '막힐 때', base: 560,
  },
  cryo: {
    kind: 'cryo', name: '냉각차', short: '냉각', role: '취성화',
    desc: '정지하면 주변을 얼린다. 얼어붙은 블록은 약해지고, 깨질 때 얼어붙은 이웃까지 산산조각 낸다. 불은 꺼진다.',
    mass: 1.3, when: '정지 시', base: 650,
  },
};

export const CAR_ORDER: CarKind[] = ['tnt', 'ballast', 'magnet', 'tanker', 'rocket', 'tesla', 'relay', 'bumper', 'cryo'];

export interface ChipDef {
  kind: ChipKind;
  name: string;
  desc: string;
}

export const CHIPS: Record<ChipKind, ChipDef> = {
  reverse: { kind: 'reverse', name: '역순 신호기', desc: '정지 후 객차가 맨 뒤 칸부터 앞으로 발동한다.' },
  fuse: { kind: 'fuse', name: '충돌 신관', desc: '첫 번째 객차가 정지를 기다리지 않고 첫 충돌 순간 발동한다.' },
  turbo: { kind: 'turbo', name: '과급 터빈', desc: '출발 속도 +18%. 더 깊이, 더 세게.' },
  blastcore: { kind: 'blastcore', name: '증폭 뇌관', desc: '모든 폭발 반경 +0.8칸.' },
  conductor: { kind: 'conductor', name: '도체 코팅', desc: '방전 도약 +2회. 전기가 전도체가 없는 블록에도 튄다.' },
  magcoil: { kind: 'magcoil', name: '자기 코일', desc: '모든 객차가 가까운 고철을 회수한다. 자석 범위 1.5배.' },
  redboiler: { kind: 'redboiler', name: '적열 보일러', desc: 'REDLINE 임계치 -30%.' },
  compactor: { kind: 'compactor', name: '잔해 압착기', desc: '무너진 덩어리의 착지 피해 1.6배.' },
  frosthead: { kind: 'frosthead', name: '빙결 선두', desc: '기관차가 스치는 블록을 얼린다. 얼어붙은 강철도 쉽게 부서진다.' },
  leap: { kind: 'leap', name: '도약 스프링', desc: '첫 충돌 순간 열차가 위로 튀어 올라 대각선으로 파고든다.' },
};

export const CHIP_ORDER: ChipKind[] = ['turbo', 'fuse', 'reverse', 'blastcore', 'magcoil', 'leap', 'compactor', 'redboiler', 'conductor', 'frosthead'];

// ---- 레벨별 능력 수치 ----
export function tntStats(lv: number) {
  return { r: 3 + 0.3 * (lv - 1), power: 22 + 7 * (lv - 1), jet: 7 + lv };
}
export function teslaStats(lv: number) {
  return { range: 5 + 0.5 * lv, jumps: 3 + lv, power: 12 + 4 * lv, surge: 22 + 10 * lv };
}
export function magnetStats(lv: number) {
  return { passive: 2.4 + 0.3 * lv, pulse: 7 + 1.2 * lv, bonus: 1.2 + 0.05 * lv, tear: 8 + 4 * lv };
}
export function rocketStats(lv: number) {
  return { energy: 70 + 28 * (lv - 1), r: 2.2 + 0.2 * lv, power: 14 + 5 * lv };
}
export function bumperStats(lv: number) {
  return { ricochet: 2 + (lv >= 3 ? 1 : 0) + (lv >= 5 ? 1 : 0), r: 1.8 + 0.15 * lv, power: 8 + 3 * lv };
}
export function ballastStats(lv: number) {
  return { mass: 3 + 0.6 * (lv - 1), energy: 55 + 25 * (lv - 1), r: 1.8, power: 14 + 3 * lv };
}
export function tankerStats(lv: number) {
  return { r: 2.8 + 0.25 * lv, power: 16 + 5 * lv, fire: 1 + 0.2 * lv };
}
export function cryoStats(lv: number) {
  return { r: 3.3 + 0.5 * lv };
}
export function relayStats(lv: number) {
  return { mult: 0.55 + 0.1 * lv };
}

export function carMass(kind: CarKind, lv: number): number {
  if (kind === 'ballast') return ballastStats(lv).mass;
  return CARS[kind].mass;
}
