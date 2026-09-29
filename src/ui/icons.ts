// HTML UI에서 쓰는 픽셀 아이콘 (게임 스프라이트와 같은 그리기 코드에서 생성)
import { CAR_ORDER } from '../data/trains';
import { chipIconURL, scrapIconURL, unitIconURL } from '../render/textures';

export interface Icons {
  loco: Record<string, string>;
  car: Record<string, string>;
  chip: string;
  scrap: string;
}

export function makeIcons(): Icons {
  const loco: Record<string, string> = {};
  for (const k of ['ironhorse', 'auger', 'ram']) loco[k] = unitIconURL(k, true);
  const car: Record<string, string> = {};
  for (const k of CAR_ORDER) car[k] = unitIconURL(k, false);
  return { loco, car, chip: chipIconURL(), scrap: scrapIconURL() };
}
