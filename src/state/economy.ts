// 업그레이드 비용과 효과. 전부 데이터로 두고 밸런스 봇이 같은 수치를 쓴다.
import { CARS, type CarKind } from '../data/trains';

export const MAX_CAR_LEVEL = 5;
export const MAX_ENGINE = 10;
export const MAX_SLOTS = 7;

export function engineCost(lv: number): number {
  // lv → lv+1
  return Math.round((110 * Math.pow(1.9, lv)) / 10) * 10;
}

/** Lv2..Lv5 비용 배수 (객차 기본가 × 배수) */
const CAR_LEVEL_MULT = [1.2, 4, 12, 34];

export function carLevelCost(kind: CarKind, lv: number): number {
  if (lv >= MAX_CAR_LEVEL) return Infinity;
  return Math.round((CARS[kind].base * CAR_LEVEL_MULT[lv - 1]) / 10) * 10;
}

export const DRONE_RATES = [0.45, 0.58, 0.68, 0.77, 0.86];
export const DRONE_COSTS = [500, 2600, 9000, 28000];

export const FREIGHT_RATES = [0, 0.025, 0.05, 0.08];
export const FREIGHT_COSTS = [1500, 8000, 30000];

export const REDLINE_COSTS = [2000, 9000, 30000];
export const MAX_REDLINE = 3;

export const SCOPE_COST = 500;

export const PERFECT_BONUS = 0.3;
