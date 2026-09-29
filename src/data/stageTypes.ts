import type { Builder } from '../sim/builder';
import type { CarKind, LocoKind } from './trains';

export type ZoneId = 'yard' | 'refinery' | 'substation' | 'rubber' | 'cryo' | 'terminus';

export interface ZoneDef {
  id: ZoneId;
  name: string;
  sub: string;
  /** 이 구역이 가르치는 새 규칙 한 줄 */
  rule: string;
  palette: { skyTop: number; skyBottom: number; far: number; near: number; haze: number; ground: number; accent: number };
}

export interface FirstClearReward {
  scrap: number;
  unlockCars?: CarKind[];
  unlockLocos?: LocoKind[];
  carSlot?: boolean;
  chipSlot?: boolean;
}

export interface StageDef {
  id: string;
  zone: ZoneId;
  index: number;
  name: string;
  desc: string;
  W: number;
  H: number;
  /** 진입 선로 높이 (바닥에서부터 칸 수). 열차 바닥이 이 높이에 놓인다. */
  entries: number[];
  scrapMult: number;
  /** 손상이 출발 사이에 유지되는 구조물 (최종 요새) */
  persistent?: boolean;
  rareChance: number;
  /** 코어 공유 체력 (난이도 조정용) */
  coreHp?: number;
  /** REDLINE 과열 임계치 */
  redline?: number;

  build: (b: Builder) => void;
  firstClear: FirstClearReward;
  /** 처음 들어왔을 때 보여줄 짧은 안내 */
  intro?: string;
}
