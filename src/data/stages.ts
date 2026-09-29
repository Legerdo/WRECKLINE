import { M } from './materials';
import type { Builder } from '../sim/builder';
import type { StageDef, ZoneDef, ZoneId } from './stageTypes';

// ---------------------------------------------------------------------------
// 구역
// ---------------------------------------------------------------------------
export const ZONES: ZoneDef[] = [
  {
    id: 'yard', name: '폐선 조차장', sub: 'ZONE 1',
    rule: '기둥을 끊으면 위층이 무너진다. 무너진 덩어리는 떨어진 곳을 부순다.',
    palette: { skyTop: 0x3e2731, skyBottom: 0xe4a672, far: 0x733e39, near: 0x3e2731, haze: 0xd08159, ground: 0x3e2731, accent: 0xfeae34 },
  },
  {
    id: 'refinery', name: '정유 단지', sub: 'ZONE 2',
    rule: '연료관이 깨지면 불길이 관을 타고 달려 연료통을 연쇄로 터뜨린다.',
    palette: { skyTop: 0x181425, skyBottom: 0xb13e53, far: 0x3e2731, near: 0x262b44, haze: 0xf77622, ground: 0x262b44, accent: 0xf77622 },
  },
  {
    id: 'substation', name: '폐쇄 변전소', sub: 'ZONE 3',
    rule: '전기는 강철과 전선을 타고 퍼지고, 변압기는 과부하로 터진다.',
    palette: { skyTop: 0x0e0b1e, skyBottom: 0x3a4466, far: 0x262b44, near: 0x181425, haze: 0x2ce8f5, ground: 0x181425, accent: 0x2ce8f5 },
  },
  {
    id: 'rubber', name: '고무 압연 공장', sub: 'ZONE 4',
    rule: '고무벽은 열차를 튕겨내고 반동 패드는 위로 쏘아 올린다. 고무는 불에 약하다.',
    palette: { skyTop: 0x3e2731, skyBottom: 0xb55088, far: 0x68386c, near: 0x3e2731, haze: 0xf6757a, ground: 0x3e2731, accent: 0xf6757a },
  },
  {
    id: 'cryo', name: '빙결 저장고', sub: 'ZONE 5',
    rule: '얼음은 깨지면 이웃 얼음으로 금이 번진다. 불은 얼음을 녹인다.',
    palette: { skyTop: 0x262b44, skyBottom: 0x8b9bb4, far: 0x3a4466, near: 0x262b44, haze: 0xc0f4ff, ground: 0x3a4466, accent: 0x9ee6ff },
  },
  {
    id: 'terminus', name: '종착역 · 모체 주조소', sub: 'FINAL',
    rule: '재건 군집의 심장. 손상이 복구되지 않는다. 층을 하나씩 벗겨내라.',
    palette: { skyTop: 0x0e0b1e, skyBottom: 0x68386c, far: 0x3e2731, near: 0x181425, haze: 0xff0044, ground: 0x181425, accent: 0xff0044 },
  },
];

export function zone(id: ZoneId): ZoneDef {
  return ZONES.find((z) => z.id === id)!;
}

// ---------------------------------------------------------------------------
// 작성 도우미
// ---------------------------------------------------------------------------
function tank(b: Builder, x: number, y: number, w: number, h: number, shell = M.STEEL, inner = M.FUEL): void {
  b.fill(x, y, w, h, shell);
  b.fill(x + 1, y + 1, w - 2, h - 2, inner);
}

function box(b: Builder, x: number, y: number, w: number, h: number, shell: number): void {
  b.fill(x, y, w, h, shell);
  b.clear(x + 1, y + 1, w - 2, h - 2);
}

// ---------------------------------------------------------------------------
// 구조물
// ---------------------------------------------------------------------------
export const STAGES: StageDef[] = [
  // ======================= ZONE 1 : 폐선 조차장 =======================
  {
    id: 'y1', zone: 'yard', index: 0, name: '신호소', desc: '2층 벽돌 신호소. 1층 한가운데에 재건 코어가 있다.',
    W: 24, H: 16, entries: [0, 7], scrapMult: 1, rareChance: 0, coreHp: 14,
    intro: '레버를 당겨 출발하세요. 기둥 두 개가 위층 전체를 받치고 있습니다.',
    firstClear: { scrap: 120, unlockCars: ['ballast'] },
    build(b) {
      // 낮은 담장: 위층과 떨어져 있다
      b.fill(1, 0, 2, 4, M.BRICK);
      b.fill(1, 2, 2, 1, M.GLASS);
      b.fill(21, 0, 2, 4, M.BRICK);
      b.fill(21, 2, 2, 1, M.GLASS);
      // 위층 전체를 받치는 기둥 두 개
      b.fill(7, 0, 1, 6, M.BRICK);
      b.fill(16, 0, 1, 6, M.BRICK);
      b.fill(11, 0, 2, 2, M.CORE);
      b.fill(11, 2, 2, 1, M.CONCRETE);
      b.fill(4, 0, 2, 2, M.CRATE);
      b.fill(13, 0, 2, 1, M.CRATE);
      b.fill(18, 0, 2, 2, M.CRATE);
      // 2층
      b.fill(3, 6, 18, 1, M.CONCRETE);
      b.fill(3, 7, 1, 4, M.BRICK);
      b.fill(3, 8, 1, 2, M.GLASS);
      b.fill(20, 7, 1, 4, M.BRICK);
      b.fill(20, 8, 1, 2, M.GLASS);
      b.fill(9, 7, 1, 4, M.WOOD);
      b.fill(14, 7, 1, 4, M.WOOD);
      b.fill(10, 7, 3, 2, M.CRATE);
      b.fill(5, 7, 2, 1, M.CRATE);
      b.fill(16, 7, 2, 2, M.CRATE);
      b.fill(3, 11, 18, 1, M.CONCRETE);
      // 옥상
      box(b, 5, 12, 6, 3, M.WOOD);
      b.fill(7, 13, 2, 1, M.CRATE);
      b.fill(15, 12, 2, 3, M.BRICK);
      b.fill(15, 14, 2, 1, M.GLASS);
    },
  },
  {
    id: 'y2', zone: 'yard', index: 1, name: '급수탑', desc: '강철 다리 위의 콘크리트 물탱크. 코어는 탱크 안 높은 곳에 있다.',
    W: 26, H: 26, entries: [0, 8, 16], scrapMult: 1.1, rareChance: 0.3,
    intro: '다리를 끊으면 남은 다리가 하중을 못 이기고 무너집니다.',
    firstClear: { scrap: 250, unlockCars: ['magnet'], carSlot: true },
    build(b) {
      b.fill(3, 0, 2, 14, M.BRICK);
      b.fill(21, 0, 2, 14, M.STEEL);
      b.fill(12, 0, 2, 14, M.WOOD);
      b.hline(3, 7, 20, M.WOOD);
      b.fill(6, 0, 3, 2, M.CRATE);
      b.fill(16, 0, 3, 2, M.CRATE);
      b.fill(1, 14, 24, 9, M.CONCRETE);
      b.clear(3, 16, 20, 5);
      b.fill(1, 16, 2, 3, M.GLASS);
      b.fill(12, 16, 2, 2, M.CORE);
      b.fill(5, 16, 2, 2, M.CRATE);
      b.fill(18, 16, 2, 2, M.CRATE);
      b.fill(1, 23, 24, 1, M.STEEL);
      b.fill(11, 24, 4, 2, M.WOOD);
    },
  },
  {
    id: 'y3', zone: 'yard', index: 2, name: '조차장 창고', desc: '3층 콘크리트 창고. 2층 벙커 안에 코어가 있고 1층에 연료통이 쌓여 있다.',
    W: 40, H: 22, entries: [0, 8, 15], scrapMult: 1.25, rareChance: 0.35,
    intro: '연료통은 폭발하며 주변을 날려버립니다.',
    firstClear: { scrap: 500, unlockCars: ['tanker'], unlockLocos: ['auger'] },
    build(b) {
      b.fill(0, 0, 2, 21, M.CONCRETE);
      b.fill(38, 0, 2, 21, M.CONCRETE);
      b.fill(0, 7, 40, 1, M.CONCRETE);
      b.fill(0, 14, 40, 1, M.CONCRETE);
      b.fill(0, 21, 40, 1, M.CONCRETE);
      b.fill(0, 3, 2, 2, M.GLASS);
      b.fill(0, 10, 2, 2, M.GLASS);
      b.fill(0, 17, 2, 2, M.GLASS);
      for (const px of [10, 20, 30]) {
        b.fill(px, 0, 1, 7, M.CONCRETE);
        b.fill(px, 8, 1, 6, M.BRICK);
        b.fill(px, 15, 1, 6, M.WOOD);
      }
      b.fill(4, 0, 3, 2, M.CRATE);
      b.fill(13, 0, 4, 3, M.CRATE);
      b.fill(23, 0, 4, 2, M.FUEL);
      b.fill(24, 2, 2, 1, M.FUEL);
      b.fill(33, 0, 3, 2, M.CRATE);
      box(b, 22, 8, 6, 5, M.CONCRETE);
      b.fill(24, 9, 2, 2, M.CORE);
      b.fill(5, 8, 3, 2, M.CRATE);
      b.fill(14, 8, 2, 2, M.FUEL);
      b.fill(32, 8, 3, 2, M.CRATE);
      b.fill(12, 15, 3, 2, M.CRATE);
      b.fill(24, 15, 4, 2, M.WOOD);
      b.fill(8, 21, 8, 1, M.GLASS);
      b.fill(24, 21, 8, 1, M.GLASS);
    },
  },

  // ======================= ZONE 2 : 정유 단지 =======================
  {
    id: 'r1', zone: 'refinery', index: 0, name: '저유 탱크', desc: '연료로 가득 찬 탱크 셋이 관으로 이어져 있다. 코어는 가운데 탱크 위.',
    W: 36, H: 20, entries: [0, 6, 13], scrapMult: 1.5, rareChance: 0.35,
    intro: '바닥의 연료관을 깨면 불길이 탱크까지 달려갑니다.',
    firstClear: { scrap: 800, unlockCars: ['rocket'], carSlot: true },
    build(b) {
      for (const tx of [1, 14, 27]) {
        b.fill(tx, 0, 1, 4, M.STEEL);
        b.fill(tx + 7, 0, 1, 4, M.STEEL);
        tank(b, tx, 4, 8, 8);
        b.pipe([[tx + 4, 1], [tx + 4, 4]]);
      }
      b.pipe([[0, 1], [35, 1]]);
      b.fill(10, 0, 2, 1, M.CRATE);
      b.fill(23, 0, 2, 1, M.CRATE);
      b.fill(15, 12, 6, 4, M.STEEL);
      b.fill(16, 12, 4, 3, M.CONCRETE);
      b.fill(17, 13, 2, 2, M.CORE);
      b.fill(16, 13, 1, 2, M.FUEL);
      b.fill(19, 13, 1, 2, M.FUEL);
      b.pipe([[4, 12], [4, 13], [15, 13]]);
      b.fill(28, 12, 3, 2, M.CRATE);
    },
  },
  {
    id: 'r2', zone: 'refinery', index: 1, name: '증류탑', desc: '높은 강철 증류탑. 연료관이 지하 탱크에서 꼭대기 코어실까지 이어진다.',
    W: 28, H: 32, entries: [0, 12, 24], scrapMult: 1.8, rareChance: 0.35,
    intro: '관은 위층까지 불을 옮깁니다. 아래를 태우면 꼭대기가 터집니다.',
    firstClear: { scrap: 1100, chipSlot: true },
    build(b) {
      b.fill(2, 0, 24, 6, M.CONCRETE);
      b.clear(4, 0, 20, 5);
      b.fill(10, 0, 4, 3, M.FUEL);
      b.fill(17, 0, 3, 2, M.CRATE);
      b.fill(6, 0, 2, 2, M.CRATE);
      b.fill(9, 6, 1, 22, M.STEEL);
      b.fill(18, 6, 1, 22, M.STEEL);
      for (const fy of [11, 17, 23]) b.hline(9, fy, 10, M.STEEL);
      for (const fy of [8, 14, 20]) {
        b.set(10, fy, M.STEEL);
        b.set(17, fy, M.STEEL);
      }
      b.pipe([[13, 2], [13, 6], [19, 6], [19, 29]]);
      b.fill(16, 12, 2, 2, M.FUEL);
      b.fill(11, 18, 2, 2, M.FUEL);
      b.fill(16, 18, 2, 2, M.FUEL);
      box(b, 10, 24, 8, 5, M.CONCRETE);
      b.fill(13, 25, 2, 2, M.CORE);
      b.fill(16, 25, 1, 2, M.FUEL);
      b.fill(11, 25, 1, 2, M.FUEL);
      b.fill(12, 29, 4, 2, M.STEEL);
      b.pipe([[19, 26], [17, 26]]);
    },
  },
  {
    id: 'r3', zone: 'refinery', index: 2, name: '정유 플랜트', desc: '펌프장, 연료 비계, 그리고 연료 고리로 둘러싼 강철 코어 벙커.',
    W: 44, H: 26, entries: [0, 7, 13], scrapMult: 2.2, rareChance: 0.4,
    intro: '연료 고리에 불을 넣으면 벙커가 안에서부터 터집니다.',
    firstClear: { scrap: 1600, unlockCars: ['tesla'], unlockLocos: ['ram'] },
    build(b) {
      b.fill(1, 0, 10, 9, M.BRICK);
      b.clear(3, 0, 6, 7);
      b.fill(3, 0, 2, 2, M.FUEL);
      b.fill(7, 0, 2, 3, M.CRATE);
      b.fill(1, 4, 2, 2, M.GLASS);
      for (const cx of [14, 21, 28]) b.fill(cx, 0, 1, 20, M.STEEL);
      for (const py of [6, 12, 18]) b.hline(14, py, 15, M.STEEL);
      b.fill(16, 7, 4, 2, M.FUEL);
      b.fill(23, 7, 4, 2, M.FUEL);
      b.fill(16, 13, 3, 2, M.FUEL);
      b.fill(24, 13, 3, 2, M.FUEL);
      b.fill(18, 19, 3, 1, M.FUEL);
      b.fill(23, 19, 3, 1, M.FUEL);
      b.fill(16, 0, 3, 2, M.CRATE);
      b.fill(24, 0, 2, 3, M.CRATE);
      tank(b, 32, 0, 10, 11);
      b.fill(35, 3, 4, 4, M.CONCRETE);
      b.fill(36, 4, 2, 2, M.CORE);
      b.pipe([[9, 1], [33, 1]]);
      b.pipe([[6, 9], [6, 20], [40, 20], [40, 10]]);
    },
  },

  // ======================= ZONE 3 : 폐쇄 변전소 =======================
  {
    id: 's1', zone: 'substation', index: 0, name: '송전 철탑', desc: '강철 격자 철탑. 꼭대기 코어 곁에 변압기가 매달려 있다.',
    W: 30, H: 30, entries: [0, 10, 20], scrapMult: 2.6, rareChance: 0.4,
    intro: '강철에 전기를 흘리면 철탑 전체가 도선이 됩니다.',
    firstClear: { scrap: 2100, unlockCars: ['relay'], carSlot: true },
    build(b) {
      for (let y = 0; y <= 20; y++) {
        const xl = 6 + Math.floor((y * 6) / 20);
        const xr = 23 - Math.floor((y * 6) / 20);
        b.fill(xl, y, 2, 1, M.STEEL);
        b.fill(xr - 1, y, 2, 1, M.STEEL);
        if (y % 5 === 0 && y > 0) b.hline(xl, y, xr - xl, M.STEEL);
      }
      b.fill(13, 20, 4, 8, M.STEEL);
      b.hline(3, 24, 24, M.STEEL);
      b.vline(3, 17, 7, M.CABLE);
      b.vline(26, 17, 7, M.CABLE);
      b.fill(4, 25, 2, 2, M.TRANSFORMER);
      b.fill(24, 25, 2, 2, M.TRANSFORMER);
      b.fill(14, 26, 2, 2, M.CORE);
      b.set(13, 26, M.TRANSFORMER);
      b.set(16, 26, M.TRANSFORMER);
      b.set(13, 27, M.TRANSFORMER);
      b.set(16, 27, M.TRANSFORMER);
      b.fill(12, 28, 6, 2, M.CONCRETE);
      b.fill(0, 0, 4, 2, M.CONCRETE);
      b.fill(1, 2, 2, 2, M.TRANSFORMER);
      b.fill(26, 0, 4, 2, M.CONCRETE);
      b.fill(27, 2, 2, 2, M.TRANSFORMER);
      b.pipe([[2, 4], [2, 9], [8, 9]], M.CABLE);
      b.pipe([[28, 4], [28, 9], [21, 9]], M.CABLE);
    },
  },
  {
    id: 's2', zone: 'substation', index: 1, name: '변압 설비', desc: '변압기 벙커가 전선으로 이어져 있다. 코어는 장갑 상자 안.',
    W: 40, H: 20, entries: [0, 7, 14], scrapMult: 3.1, rareChance: 0.4,
    intro: '장갑은 폭발에 강하지만 안쪽 변압기가 터지면 버티지 못합니다.',
    firstClear: { scrap: 2600 },
    build(b) {
      for (const bx of [1, 11, 21]) {
        b.fill(bx, 0, 8, 6, M.CONCRETE);
        b.clear(bx + 1, 0, 6, 5);
        b.fill(bx + 2, 0, 2, 2, M.TRANSFORMER);
        b.fill(bx + 5, 0, 1, 3, M.TRANSFORMER);
        b.fill(bx + 3, 2, 1, 3, M.CABLE);
      }
      for (const cx of [1, 10, 20, 29]) b.fill(cx, 6, 1, 8, M.STEEL);
      b.hline(1, 13, 38, M.STEEL);
      b.hline(1, 12, 30, M.CABLE);
      b.fill(31, 0, 8, 10, M.ARMOR);
      b.clear(32, 1, 6, 8);
      b.fill(34, 1, 2, 2, M.CORE);
      b.fill(32, 1, 2, 3, M.TRANSFORMER);
      b.fill(36, 1, 2, 3, M.TRANSFORMER);
      b.fill(34, 3, 2, 1, M.TRANSFORMER);
      b.pipe([[35, 4], [35, 12], [31, 12]], M.CABLE);
      b.fill(12, 14, 6, 3, M.CONCRETE);
      b.fill(13, 14, 2, 2, M.CRATE);
      b.fill(3, 14, 3, 2, M.CRATE);
    },
  },
  {
    id: 's3', zone: 'substation', index: 2, name: '중앙 변전소', desc: '강철 골조 3층 변전소. 층마다 변압기와 전선망이 얽혀 있다.',
    W: 44, H: 26, entries: [0, 9, 17], scrapMult: 3.6, rareChance: 0.45,
    intro: '전선망은 전기를 멀리 나르는 고속도로입니다.',
    firstClear: { scrap: 3200, unlockCars: ['bumper'] },
    build(b) {
      for (const cx of [0, 11, 22, 33, 42]) b.fill(cx, 0, 2, 25, M.STEEL);
      for (const fy of [8, 16, 24]) b.hline(0, fy, 44, M.STEEL);
      b.fill(0, 2, 2, 4, M.CONCRETE);
      b.fill(0, 10, 2, 4, M.CONCRETE);
      b.fill(0, 18, 2, 4, M.GLASS);
      b.fill(4, 0, 3, 2, M.TRANSFORMER);
      b.fill(15, 0, 4, 3, M.CRATE);
      b.fill(26, 0, 3, 2, M.TRANSFORMER);
      b.fill(36, 0, 3, 3, M.CRATE);
      b.hline(2, 6, 40, M.CABLE);
      b.fill(6, 9, 2, 2, M.TRANSFORMER);
      b.fill(17, 9, 3, 2, M.CONCRETE);
      b.fill(28, 9, 2, 2, M.TRANSFORMER);
      b.hline(2, 14, 40, M.CABLE);
      b.fill(8, 17, 3, 2, M.CRATE);
      box(b, 30, 16, 12, 8, M.STEEL);
      b.fill(34, 17, 3, 3, M.CORE);
      b.fill(31, 17, 2, 2, M.TRANSFORMER);
      b.fill(39, 17, 2, 2, M.TRANSFORMER);
      b.fill(31, 21, 2, 2, M.TRANSFORMER);
      b.hline(2, 22, 28, M.CABLE);
      b.fill(20, 17, 2, 3, M.TRANSFORMER);
    },
  },

  // ======================= ZONE 4 : 고무 압연 공장 =======================
  {
    id: 'u1', zone: 'rubber', index: 0, name: '완충 창고', desc: '고무로 둘러싼 2층 창고. 바닥의 반동 패드가 열차를 위층으로 쏘아 올린다.',
    W: 34, H: 20, entries: [1, 8, 14], scrapMult: 4.2, rareChance: 0.45,
    intro: '고무벽에 부딪히면 튕겨 나갑니다. 반동 패드를 밟으면 날아오릅니다.',
    firstClear: { scrap: 3800, carSlot: true },
    build(b) {
      b.fill(0, 0, 34, 1, M.CONCRETE);
      b.fill(0, 1, 2, 12, M.RUBBER);
      b.fill(0, 1, 2, 3, M.WOOD);
      b.fill(0, 9, 2, 2, M.GLASS);
      b.fill(32, 1, 2, 19, M.RUBBER);
      b.fill(2, 7, 30, 1, M.WOOD);
      b.fill(0, 13, 34, 1, M.CONCRETE);
      b.fill(0, 14, 2, 5, M.BRICK);
      b.fill(0, 15, 2, 2, M.GLASS);
      b.fill(0, 19, 34, 1, M.CONCRETE);
      b.fill(9, 0, 3, 1, M.SPRING);
      b.fill(24, 0, 3, 1, M.SPRING);
      b.fill(17, 1, 2, 6, M.RUBBER);
      for (const gx of [5, 14, 21, 28]) b.set(gx, 6, M.GLASS);
      b.fill(4, 1, 2, 2, M.CRATE);
      b.fill(28, 1, 3, 2, M.CRATE);
      b.fill(6, 8, 3, 2, M.CRATE);
      b.fill(12, 8, 2, 2, M.FUEL);
      b.fill(20, 8, 1, 5, M.RUBBER);
      b.fill(25, 8, 3, 3, M.WOOD);
      box(b, 20, 13, 7, 5, M.BRICK);
      b.fill(22, 14, 2, 2, M.CORE);
      b.fill(8, 14, 3, 2, M.CRATE);
      b.fill(14, 14, 1, 5, M.RUBBER);
    },
  },
  {
    id: 'u2', zone: 'rubber', index: 1, name: '탄성 탑', desc: '고무 외벽의 5층 탑. 층마다 반동 패드가 있고 꼭대기에 코어가 있다.',
    W: 30, H: 30, entries: [1, 7, 13], scrapMult: 4.8, rareChance: 0.45,
    intro: '안쪽 목재는 약하고 바깥 고무는 질깁니다. 불을 쓰면 고무도 녹습니다.',
    firstClear: { scrap: 4500, chipSlot: true },
    build(b) {
      b.fill(0, 0, 30, 1, M.CONCRETE);
      b.fill(4, 1, 2, 28, M.RUBBER);
      b.fill(24, 1, 2, 28, M.RUBBER);
      b.fill(4, 1, 2, 3, M.WOOD);
      for (const fy of [6, 12, 18, 24]) b.hline(4, fy, 22, M.WOOD);
      b.fill(4, 7, 2, 3, M.WOOD);
      b.fill(4, 13, 2, 3, M.WOOD);
      b.hline(4, 29, 22, M.RUBBER);
      b.fill(0, 6, 4, 1, M.CONCRETE);
      b.fill(0, 12, 4, 1, M.CONCRETE);
      b.fill(0, 7, 1, 5, M.CONCRETE);
      b.fill(0, 1, 1, 5, M.CONCRETE);
      b.fill(12, 0, 3, 1, M.SPRING);
      b.fill(16, 6, 3, 1, M.SPRING);
      b.fill(10, 12, 3, 1, M.SPRING);
      b.fill(15, 18, 3, 1, M.SPRING);
      b.fill(20, 1, 2, 3, M.CRATE);
      b.fill(8, 7, 2, 2, M.FUEL);
      b.fill(20, 13, 2, 2, M.CRATE);
      b.fill(7, 19, 3, 2, M.FUEL);
      b.fill(19, 19, 2, 2, M.CRATE);
      box(b, 11, 24, 8, 5, M.RUBBER);
      b.fill(14, 25, 2, 2, M.CORE);
      b.fill(12, 25, 1, 3, M.WOOD);
      b.fill(17, 25, 1, 3, M.WOOD);
      b.fill(26, 0, 4, 12, M.CONCRETE);
      b.clear(27, 1, 2, 10);
      b.fill(27, 1, 2, 2, M.CRATE);
    },
  },
  {
    id: 'u3', zone: 'rubber', index: 2, name: '압연 라인', desc: '거대한 고무 롤러와 연료 보일러가 늘어선 공장. 코어는 롤러 사이에 끼어 있다.',
    W: 44, H: 24, entries: [1, 9, 16], scrapMult: 5.5, rareChance: 0.5,
    intro: '고무는 충격을 흡수하지만 폭발과 불에는 약합니다.',
    firstClear: { scrap: 5500, unlockCars: ['cryo'] },
    build(b) {
      b.fill(0, 0, 44, 1, M.CONCRETE);
      for (const cx of [0, 43]) b.fill(cx, 1, 1, 22, M.STEEL);
      b.hline(0, 8, 44, M.STEEL);
      b.hline(0, 15, 44, M.STEEL);
      b.hline(0, 23, 44, M.STEEL);
      b.fill(0, 2, 1, 4, M.GLASS);
      b.fill(0, 10, 1, 4, M.GLASS);
      b.fill(0, 17, 1, 4, M.GLASS);
      for (const rx of [6, 16, 26]) {
        b.fill(rx, 1, 5, 5, M.RUBBER);
        b.fill(rx + 1, 6, 3, 1, M.RUBBER);
      }
      b.fill(12, 1, 3, 2, M.FUEL);
      b.fill(22, 1, 3, 2, M.FUEL);
      b.fill(33, 1, 2, 1, M.SPRING);
      b.fill(37, 1, 4, 3, M.CRATE);
      for (const rx of [4, 14, 30]) b.fill(rx, 9, 4, 4, M.RUBBER);
      b.fill(9, 9, 3, 2, M.FUEL);
      b.fill(20, 9, 4, 3, M.WOOD);
      box(b, 22, 16, 10, 6, M.RUBBER);
      b.fill(25, 17, 4, 2, M.CORE);
      b.fill(23, 17, 2, 3, M.FUEL);
      b.fill(29, 17, 2, 3, M.FUEL);
      b.pipe([[11, 9], [11, 7], [19, 7]]);
      b.pipe([[36, 9], [36, 20], [32, 20]]);
      b.fill(35, 9, 3, 2, M.FUEL);
      b.fill(6, 16, 4, 3, M.CRATE);
      b.fill(14, 16, 2, 6, M.RUBBER);
      b.fill(38, 16, 3, 3, M.WOOD);
    },
  },

  // ======================= ZONE 5 : 빙결 저장고 =======================
  {
    id: 'c1', zone: 'cryo', index: 0, name: '빙벽 관문', desc: '두꺼운 얼음벽과 얼음 기둥. 코어는 얼음 덩어리 속에 박혀 있다.',
    W: 32, H: 22, entries: [0, 8, 15], scrapMult: 6.5, rareChance: 0.5,
    intro: '얼음을 깨면 금이 옆 얼음으로 번집니다. 연료의 불은 얼음을 녹입니다.',
    firstClear: { scrap: 6500, carSlot: true },
    build(b) {
      b.fill(0, 0, 4, 20, M.ICE);
      b.fill(0, 20, 32, 2, M.ICE);
      for (const px of [9, 16, 23]) b.fill(px, 0, 2, 20, M.ICE);
      b.fill(29, 0, 3, 20, M.ICE);
      b.hline(4, 10, 25, M.ICE);
      b.fill(5, 0, 3, 2, M.CRATE);
      b.fill(12, 0, 2, 3, M.FUEL);
      b.fill(19, 0, 3, 2, M.CRATE);
      b.fill(26, 0, 2, 2, M.FUEL);
      b.fill(5, 11, 2, 2, M.FUEL);
      b.fill(12, 11, 3, 5, M.ICE);
      b.fill(13, 12, 1, 2, M.FUEL);
      b.fill(18, 11, 4, 5, M.ICE);
      b.fill(19, 12, 2, 2, M.CORE);
      b.fill(25, 11, 3, 2, M.CRATE);
      b.fill(7, 11, 2, 2, M.CRATE);
    },
  },
  {
    id: 'c2', zone: 'cryo', index: 1, name: '냉각탑', desc: '얼음에 뒤덮인 강철 냉각탑. 코어는 꼭대기 얼음 왕관 속.',
    W: 28, H: 30, entries: [0, 10, 17, 25], scrapMult: 7.5, rareChance: 0.5,
    intro: '얼어붙은 강철은 유리처럼 부서집니다.',
    firstClear: { scrap: 7500 },
    build(b) {
      b.fill(2, 0, 24, 3, M.CONCRETE);
      b.clear(4, 0, 20, 2);
      b.fill(8, 3, 2, 22, M.STEEL);
      b.fill(18, 3, 2, 22, M.STEEL);
      for (const fy of [9, 16, 23]) b.hline(8, fy, 12, M.STEEL);
      b.fill(6, 3, 2, 20, M.ICE);
      b.fill(20, 3, 2, 20, M.ICE);
      b.fill(10, 3, 8, 2, M.ICE);
      b.fill(11, 10, 6, 3, M.ICE);
      b.fill(12, 17, 4, 3, M.FUEL);
      b.fill(5, 0, 3, 2, M.CRATE);
      b.fill(20, 0, 3, 2, M.FUEL);
      b.fill(7, 24, 14, 5, M.ICE);
      b.fill(12, 25, 4, 2, M.CORE);
      b.fill(10, 29, 8, 1, M.STEEL);
      b.fill(23, 3, 3, 8, M.ICE);
      b.fill(2, 3, 3, 6, M.ICE);
    },
  },
  {
    id: 'c3', zone: 'cryo', index: 2, name: '극저온 금고', desc: '장갑과 얼음이 겹겹이 싸인 금고. 코어는 가장 깊은 방에 있다.',
    W: 44, H: 26, entries: [0, 9, 17], scrapMult: 8.5, rareChance: 0.55,
    intro: '장갑을 얼리면 부술 수 있습니다.',
    firstClear: { scrap: 9000 },
    build(b) {
      b.fill(0, 0, 3, 25, M.ICE);
      b.fill(3, 0, 38, 1, M.CONCRETE);
      b.hline(0, 25, 44, M.ARMOR);
      b.fill(41, 0, 3, 25, M.ARMOR);
      b.hline(3, 8, 38, M.STEEL);
      b.hline(3, 16, 38, M.STEEL);
      for (const px of [12, 22, 32]) b.fill(px, 1, 2, 24, M.STEEL);
      b.fill(4, 1, 7, 6, M.ICE);
      b.clear(5, 1, 5, 4);
      b.fill(6, 1, 2, 2, M.CRATE);
      b.fill(15, 1, 5, 3, M.FUEL);
      b.fill(24, 1, 7, 7, M.ICE);
      b.fill(34, 1, 6, 4, M.CRATE);
      b.fill(4, 9, 8, 6, M.ICE);
      b.fill(14, 9, 8, 7, M.ICE);
      b.fill(16, 11, 3, 3, M.FUEL);
      box(b, 24, 9, 8, 7, M.ARMOR);
      b.fill(25, 10, 6, 5, M.ICE);
      b.fill(27, 11, 2, 2, M.CORE);
      b.fill(34, 9, 6, 3, M.TRANSFORMER);
      b.fill(4, 17, 7, 3, M.CRATE);
      b.fill(14, 17, 8, 7, M.ICE);
      b.fill(24, 17, 8, 7, M.ICE);
      b.fill(34, 17, 6, 7, M.FUEL);
    },
  },

  // ======================= FINAL : 종착역 =======================
  {
    id: 'final', zone: 'terminus', index: 0, name: '모체 주조소', desc: '재건 군집의 심장이 뛰는 거대 요새. 손상이 복구되지 않는다.',
    W: 44, H: 32, entries: [1, 10, 19, 27], scrapMult: 10, rareChance: 0.6, persistent: true,
    intro: '모체 심장을 부수면 군집이 멈춥니다. 손상은 출발 사이에 남습니다.',
    firstClear: { scrap: 0 },
    build(b) {
      // 기반
      b.fill(0, 0, 44, 1, M.FOUNDATION);
      // 1층 외벽: 고무 + 장갑
      b.fill(0, 1, 2, 30, M.RUBBER);
      b.fill(2, 1, 1, 30, M.ARMOR);
      b.fill(0, 1, 3, 3, M.CONCRETE);
      b.fill(0, 10, 3, 3, M.CONCRETE);
      b.fill(0, 19, 3, 3, M.CONCRETE);
      b.fill(0, 27, 3, 3, M.CONCRETE);
      // 연료층
      for (const fy of [1, 10, 19]) {
        b.fill(4, fy, 5, 6, M.FUEL);
        b.pipe([[3, fy + 3], [9, fy + 3]]);
      }
      b.pipe([[6, 7], [6, 9]]);
      b.pipe([[6, 16], [6, 18]]);
      // 층 슬래브
      for (const fy of [8, 17, 25]) b.hline(3, fy, 38, M.STEEL);
      b.hline(0, 31, 44, M.ARMOR);
      // 전기층
      for (const cx of [10, 15]) b.fill(cx, 1, 1, 30, M.STEEL);
      b.fill(11, 2, 3, 2, M.TRANSFORMER);
      b.fill(11, 11, 3, 2, M.TRANSFORMER);
      b.fill(11, 20, 3, 2, M.TRANSFORMER);
      b.fill(11, 27, 3, 2, M.TRANSFORMER);
      for (const cy of [5, 14, 23, 29]) b.hline(10, cy, 6, M.CABLE);
      // 빙결층
      b.fill(16, 1, 5, 30, M.ICE);
      b.fill(17, 3, 2, 2, M.CRATE);
      // 심장실
      b.fill(21, 9, 10, 12, M.ARMOR);
      b.fill(22, 10, 8, 10, M.ICE);
      b.fill(24, 12, 4, 4, M.HEART);
      b.fill(23, 11, 1, 6, M.TRANSFORMER);
      b.fill(28, 11, 1, 6, M.TRANSFORMER);
      b.fill(24, 17, 4, 2, M.FUEL);
      // 오른쪽 탑과 보조 구조
      b.fill(21, 1, 10, 7, M.CONCRETE);
      b.clear(22, 1, 8, 6);
      b.fill(23, 1, 5, 3, M.CRATE);
      b.fill(21, 22, 10, 3, M.CONCRETE);
      b.fill(22, 26, 8, 5, M.STEEL);
      b.clear(23, 27, 6, 3);
      b.fill(24, 27, 4, 2, M.FUEL);
      b.fill(31, 1, 3, 30, M.STEEL);
      b.fill(34, 1, 7, 7, M.FUEL);
      b.fill(34, 9, 7, 8, M.ICE);
      b.fill(35, 11, 5, 3, M.TRANSFORMER);
      b.fill(34, 18, 7, 7, M.RUBBER);
      b.fill(36, 20, 3, 3, M.FUEL);
      b.fill(34, 26, 7, 5, M.CONCRETE);
      b.fill(41, 1, 3, 30, M.ARMOR);
      b.pipe([[33, 4], [33, 29], [30, 29]]);
    },
  },
];

// ---------------------------------------------------------------------------
// 밸런스 조정표 (scripts/balance.ts 로 검증)
// ---------------------------------------------------------------------------
export const TUNE: Record<string, { coreHp: number; redline: number; scrapMult: number; clear: number }> = {
  y1: { coreHp: 50, redline: 260, scrapMult: 1.0, clear: 120 },
  y2: { coreHp: 560, redline: 190, scrapMult: 1.1, clear: 200 },
  y3: { coreHp: 700, redline: 380, scrapMult: 1.2, clear: 350 },
  r1: { coreHp: 330, redline: 640, scrapMult: 1.35, clear: 500 },
  r2: { coreHp: 390, redline: 320, scrapMult: 1.5, clear: 650 },
  r3: { coreHp: 1190, redline: 560, scrapMult: 1.65, clear: 800 },
  s1: { coreHp: 390, redline: 260, scrapMult: 1.8, clear: 1000 },
  s2: { coreHp: 1360, redline: 450, scrapMult: 2.0, clear: 1200 },
  s3: { coreHp: 1020, redline: 640, scrapMult: 2.2, clear: 1400 },
  u1: { coreHp: 710, redline: 260, scrapMult: 2.4, clear: 1600 },
  u2: { coreHp: 290, redline: 340, scrapMult: 2.6, clear: 1800 },
  u3: { coreHp: 850, redline: 210, scrapMult: 2.8, clear: 2000 },
  c1: { coreHp: 510, redline: 460, scrapMult: 3.0, clear: 2300 },
  c2: { coreHp: 3400, redline: 420, scrapMult: 3.2, clear: 2600 },
  c3: { coreHp: 1190, redline: 500, scrapMult: 3.4, clear: 3000 },
  final: { coreHp: 0, redline: 1120, scrapMult: 3.6, clear: 0 },
};
for (const s of STAGES) {
  const t = TUNE[s.id];
  if (!t) continue;
  if (t.coreHp > 0) s.coreHp = t.coreHp;
  s.redline = t.redline;
  s.scrapMult = t.scrapMult;
  s.firstClear.scrap = t.clear;
}

export function stageById(id: string): StageDef {
  const s = STAGES.find((x) => x.id === id);
  if (!s) throw new Error(`unknown stage ${id}`);
  return s;
}

export function stagesOfZone(z: ZoneId): StageDef[] {
  return STAGES.filter((s) => s.zone === z);
}
