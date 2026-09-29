import type { CarKind, ChipKind, LocoKind } from '../data/trains';

export interface CarConfig {
  kind: CarKind;
  level: number;
}

/** 시뮬레이션에 필요한 열차 스냅숏. 출발 시점에 고정되어 저장/재생에 쓰인다. */
export interface TrainConfig {
  loco: LocoKind;
  cars: CarConfig[];
  chips: ChipKind[];
  engineLevel: number;
  redlineLevel: number;
  /** 회수 드론 기본 회수율 (0~1) */
  recovery: number;
}

export interface GridState {
  W: number;
  H: number;
  mat: Uint8Array;
  hp: Float32Array;
}

export interface RunInput {
  stageId: string;
  entry: number;
  train: TrainConfig;
  seed: number;
  /** 희귀 화물이 놓인 셀 인덱스 (-1이면 없음) */
  rareCell: number;
  /** 지속 손상 구조물(최종)용 초기 그리드 */
  grid?: { mat: number[]; hp: number[] };
  /** 이전 출발에서 누적된 코어 균열 (0~0.9, 코어 공유 체력에서 미리 깎인 비율) */
  coreCarry?: number;
}

export type Cause = 'train' | 'blast' | 'arc' | 'fire' | 'impact' | 'shatter' | 'load' | 'tear' | 'meltdown';

export type SimEvent =
  | { t: 'launch' }
  | { t: 'depart' }
  | { t: 'firstContact'; x: number; y: number; power: number }
  | { t: 'destroy'; i: number; m: number; cause: Cause; x: number; y: number; dx: number; dy: number }
  | { t: 'crack'; i: number; ratio: number }
  | { t: 'blast'; x: number; y: number; r: number; power: number; kind: 'tnt' | 'fuel' | 'core' | 'shock' | 'rocket' | 'tanker' | 'overload' | 'meltdown' | 'bounce' | 'weight'; depth: number }
  | { t: 'arc'; pts: number[]; power: number }
  | { t: 'surge'; cells: number[] }
  | { t: 'jet'; cells: number[] }
  | { t: 'ignite'; x: number; y: number }
  | { t: 'freeze'; x: number; y: number; r: number }
  | { t: 'bounce'; x: number; y: number }
  | { t: 'spring'; x: number; y: number }
  | { t: 'stop'; x: number; y: number }
  | { t: 'carTrigger'; car: number; kind: CarKind; x: number; y: number; round: number; copied?: CarKind | 'loco' }
  | { t: 'detach'; car: number; kind: CarKind }
  | { t: 'chunkFall'; id: number; size: number }
  | { t: 'chunkLand'; id: number; x: number; y: number; size: number; speed: number }
  | { t: 'collect'; x: number; y: number; tx: number; ty: number; v: number; car: number }
  | { t: 'pulse'; x: number; y: number; r: number }
  | { t: 'redline' }
  | { t: 'reignite' }
  | { t: 'core'; x: number; y: number }
  | { t: 'rare'; x: number; y: number }
  | { t: 'heart'; x: number; y: number }
  | { t: 'meltdown'; x: number; y: number }
  | { t: 'weightDrop'; x: number; y: number }
  | { t: 'chain'; n: number; x: number; y: number }
  | { t: 'drones' }
  | { t: 'end' };

export interface RunResult {
  scrap: number;
  collectedByCars: number;
  collectedByDrones: number;
  destroyed: number;
  total: number;
  pct: number;
  coreDestroyed: boolean;
  heartDestroyed: boolean;
  rareFound: boolean;
  perfect: boolean;
  chainMax: number;
  reactions: number;
  redline: boolean;
  ticks: number;
  /** 남은 코어(또는 심장) 내구도 비율 0~1 */
  coreLeft: number;
  /** 과열 게이지 최종값 / 임계치 */
  gaugeRatio: number;
  gauge: number;
  /** 최종 그리드 (지속 손상 구조물 저장용) */
  finalMat?: number[];
  finalHp?: number[];
  /** 연출 점수(하이라이트 선정용) */
  showScore: number;
}
