// 모달 패널: 정비고, 노선도, 설정, 하이라이트, 엔딩
import { STAGES, ZONES, stagesOfZone } from '../data/stages';
import {
  CARS, CAR_ORDER, CHIPS, CHIP_ORDER, LOCOS, ballastStats, bumperStats, cryoStats, magnetStats, relayStats,
  rocketStats, tankerStats, teslaStats, tntStats, type CarKind, type LocoKind,
} from '../data/trains';
import { audio } from '../audio/audio';
import type { Settings } from '../settings';
import { DRONE_RATES, FREIGHT_RATES, MAX_CAR_LEVEL, MAX_ENGINE, MAX_REDLINE } from '../state/economy';
import type { Game, HighlightRec } from '../state/game';
import { fmt, h, pct, pips } from './dom';
import type { Icons } from './icons';

export interface AppApi {
  game: Game;
  settings: Settings;
  icons: Icons;
  onChange(): void;
  close(): void;
  travel(id: string): void;
  replay(rec: HighlightRec, portrait: boolean): void;
  applySettings(): void;
  resetSave(): void;
}

// ---------------------------------------------------------------------------
// 공통 모달
// ---------------------------------------------------------------------------
export class Modal {
  readonly back: HTMLElement;
  readonly body: HTMLElement;
  private readonly onClose: () => void;
  constructor(parent: HTMLElement, title: string, onClose: () => void, extra?: HTMLElement) {
    this.onClose = onClose;
    this.body = h('div', { class: 'body' });
    const closeBtn = h('button', { class: 'btn', onclick: () => this.close(), 'aria-label': '닫기' }, '닫기', h('span', { class: 'key' }, 'Esc'));
    const modal = h('div', { class: 'panel modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('div', { style: { display: 'flex', gap: '0.5em' } }, extra ?? null, closeBtn)),
      this.body);
    this.back = h('div', { class: 'modal-back', onclick: (e: Event) => { if (e.target === this.back) this.close(); } }, modal);
    parent.appendChild(this.back);
    setTimeout(() => closeBtn.focus(), 0);
  }
  close(): void {
    this.back.remove();
    this.onClose();
  }
}

// ---------------------------------------------------------------------------
// 설명 문자열
// ---------------------------------------------------------------------------
export function carStatText(k: CarKind, lv: number): string {
  switch (k) {
    case 'tnt': {
      const s = tntStats(lv);
      return `폭발 반경 ${s.r.toFixed(1)} · 위력 ${s.power} · 터널 폭압 ${s.jet}칸`;
    }
    case 'ballast': {
      const s = ballastStats(lv);
      return `무게 ${s.mass.toFixed(1)} · 쇠추 관통력 ${s.energy}`;
    }
    case 'magnet': {
      const s = magnetStats(lv);
      return `흡입 ${s.passive.toFixed(1)}칸 · 펄스 ${s.pulse.toFixed(1)}칸 · 회수 ×${s.bonus.toFixed(2)}`;
    }
    case 'tanker': {
      const s = tankerStats(lv);
      return `폭발 반경 ${s.r.toFixed(1)} · 위력 ${s.power}`;
    }
    case 'rocket': {
      const s = rocketStats(lv);
      return `돌진력 ${s.energy} · 폭발 반경 ${s.r.toFixed(1)}`;
    }
    case 'tesla': {
      const s = teslaStats(lv);
      return `방전 도약 ${s.jumps}회 · 전도 ${s.surge}칸 · 위력 ${s.power}`;
    }
    case 'relay':
      return `복제 효율 ${Math.round(relayStats(lv).mult * 100)}%`;
    case 'bumper': {
      const s = bumperStats(lv);
      return `튕김 ${s.ricochet}회 · 충격파 반경 ${s.r.toFixed(1)}`;
    }
    case 'cryo':
      return `빙결 반경 ${cryoStats(lv).r.toFixed(1)}`;
  }
}

function unlockWhere(k: CarKind | LocoKind): string {
  const st = STAGES.find((s) => s.firstClear.unlockCars?.includes(k as CarKind) || s.firstClear.unlockLocos?.includes(k as LocoKind));
  return st ? `${st.name} 코어 파괴 시 해금` : '';
}

export function rewardText(stageId: string, withScrap = true): string {
  const st = STAGES.find((s) => s.id === stageId)!;
  const fc = st.firstClear;
  const parts: string[] = [];
  for (const k of fc.unlockCars ?? []) parts.push(`${CARS[k].name} 해금`);
  for (const k of fc.unlockLocos ?? []) parts.push(`${LOCOS[k].name} 해금`);
  if (fc.carSlot) parts.push('편성 칸 +1');
  if (fc.chipSlot) parts.push('칩 슬롯 +1');
  if (fc.scrap && (withScrap || parts.length === 0)) parts.push(`고철 ${fmt(fc.scrap)}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// 정비고
// ---------------------------------------------------------------------------
export function affordableCount(game: Game): number {
  const s = game.data.scrap;
  let n = 0;
  if (game.engineNextCost() <= s) n++;
  for (const k of game.data.consist) if (game.carNextCost(k) <= s) n++;
  if (game.droneNextCost() <= s) n++;
  if (game.freightNextCost() <= s) n++;
  if (game.redlineNextCost() <= s) n++;
  if (game.scopeCost() <= s) n++;
  return n;
}

export function renderDepot(api: AppApi, body: HTMLElement): void {
  const g = api.game;
  const d = g.data;
  const desc = h('div', { class: 'desc-box small' }, '항목에 마우스를 올리면 설명이 나옵니다.');
  const hover = (text: string) => ({ onmouseenter: () => (desc.textContent = text), onfocus: () => (desc.textContent = text) });
  const rerender = () => {
    api.onChange();
    body.innerHTML = '';
    renderDepot(api, body);
  };

  // ---- 기관차
  const locos = h('div', { class: 'cards' },
    (Object.keys(LOCOS) as LocoKind[]).map((k) => {
      const owned = d.locos.includes(k);
      const L = LOCOS[k];
      return h('button', {
        class: `card ${d.loco === k ? 'on' : ''} ${owned ? '' : 'locked'}`, disabled: !owned,
        onclick: () => { audio.ui(); g.setLoco(k); rerender(); },
        ...hover(owned ? `${L.name}: ${L.desc}` : `${L.name}: ${unlockWhere(k)}`),
      }, h('img', { src: api.icons.loco[k], alt: '' }), h('b', {}, owned ? L.name : '???'), h('span', { class: 'role' }, owned ? (k === 'auger' ? '관통' : k === 'ram' ? '충격' : '균형') : unlockWhere(k)));
    }));

  // ---- 편성
  const slots = h('div', { class: 'slots' });
  slots.appendChild(h('div', { class: 'slot loco-slot' }, h('img', { src: api.icons.loco[d.loco], alt: '' }),
    h('div', { class: 'name' }, h('b', {}, LOCOS[d.loco].name), h('span', { class: 'muted' }, '선두 · 첫 충돌'))));
  for (let i = 0; i < d.slots; i++) {
    const k = d.consist[i];
    if (!k) {
      slots.appendChild(h('div', { class: 'slot empty' }, `${i + 1}칸 비어 있음 — 아래 객차를 눌러 편성`));
      continue;
    }
    const C = CARS[k];
    const lv = g.carLevel(k);
    slots.appendChild(h('div', { class: 'slot', ...hover(`${C.name} (${C.when}): ${C.desc} [${carStatText(k, lv)}]`) },
      h('img', { src: api.icons.car[k], alt: '' }),
      h('div', { class: 'name' }, h('b', {}, `${i + 1}. ${C.name}`), h('span', { class: 'lv' }, ` Lv${lv}`), h('span', { class: 'muted' }, `${C.role} · ${C.when}`)),
      h('button', { class: 'btn mini', disabled: i === 0, 'aria-label': '앞으로', onclick: () => { audio.ui(); g.moveCar(i, i - 1); rerender(); } }, '▲'),
      h('button', { class: 'btn mini', disabled: i >= d.consist.length - 1, 'aria-label': '뒤로', onclick: () => { audio.ui(); g.moveCar(i, i + 1); rerender(); } }, '▼'),
      h('button', { class: 'btn mini', 'aria-label': '빼기', onclick: () => { audio.ui(); g.toggleCar(k); rerender(); } }, '✕')));
  }

  const cars = h('div', { class: 'cards' },
    CAR_ORDER.map((k) => {
      const owned = d.cars.includes(k);
      const inUse = d.consist.includes(k);
      const C = CARS[k];
      const full = !inUse && d.consist.length >= d.slots;
      return h('button', {
        class: `card ${inUse ? 'on' : ''} ${owned ? '' : 'locked'}`, disabled: !owned || full,
        onclick: () => { audio.ui(); g.toggleCar(k); rerender(); },
        ...hover(owned ? `${C.name} (${C.when}): ${C.desc} [${carStatText(k, g.carLevel(k))}]` : `${C.name}: ${unlockWhere(k)}`),
      }, h('img', { src: api.icons.car[k], alt: '' }), h('b', {}, owned ? `${C.name} Lv${g.carLevel(k)}` : '???'),
      h('span', { class: 'role' }, owned ? (inUse ? '편성됨 · 눌러서 빼기' : full ? '칸 부족' : `${C.role} · ${C.when}`) : unlockWhere(k)));
    }));

  // ---- 칩
  const chips = d.chips.length
    ? h('div', { class: 'cards' }, CHIP_ORDER.filter((c) => d.chips.includes(c)).map((c) => {
        const on = d.equipped.includes(c);
        const full = !on && d.equipped.length >= d.chipSlots;
        return h('button', { class: `card ${on ? 'on' : ''}`, disabled: full, onclick: () => { audio.ui(); g.toggleChip(c); rerender(); }, ...hover(`${CHIPS[c].name}: ${CHIPS[c].desc}`) },
          h('img', { src: api.icons.chip, alt: '' }), h('b', {}, CHIPS[c].name), h('span', { class: 'role' }, on ? '장착됨' : full ? '슬롯 부족' : '눌러서 장착'));
      }))
    : h('div', { class: 'muted small' }, '반짝이는 희귀 화물을 부수면 튜닝 칩을 얻습니다. 칩은 열차의 규칙을 바꿉니다.');

  const left = h('div', {},
    h('h3', {}, '기관차'), locos,
    h('h3', { style: { marginTop: '0.8em' } }, `객차 편성 ${d.consist.length}/${d.slots}`),
    h('div', { class: 'muted small', style: { marginBottom: '0.4em' } }, d.equipped.includes('reverse') ? '발동 순서: 뒤 칸부터 (역순 신호기)' : '발동 순서: 정지 후 앞 칸부터. 연결기차는 바로 앞 칸을 복제합니다.'),
    slots,
    h('h3', { style: { marginTop: '0.8em' } }, '보유 객차'), cars,
    h('h3', { style: { marginTop: '0.8em' } }, `튜닝 칩 ${d.equipped.length}/${d.chipSlots}`), chips,
    desc);

  // ---- 개조
  const upg = h('div', { class: 'upg' });
  const row = (title: string, lv: number, max: number, now: string, next: string | null, cost: number, buy: () => boolean, tip: string) => {
    const can = isFinite(cost) && d.scrap >= cost;
    upg.appendChild(h('div', { class: 'upg-row', ...hover(tip) },
      h('div', { class: 't' }, h('b', {}, title), max > 1 ? pips(lv, max) : null, h('span', { class: 'muted' }, next ? `${now} → ${next}` : now)),
      isFinite(cost)
        ? h('button', { class: `btn ${can ? 'good' : ''}`, disabled: !can, onclick: () => { if (buy()) { audio.buy(); rerender(); } else audio.deny(); } }, `${fmt(cost)}`)
        : h('span', { class: 'muted small' }, lv >= max ? '최대' : '잠김')));
  };
  const spd = (lv: number) => `시속 ${Math.round((26 + 1.6 * lv) * 6)}km`;
  row('엔진', d.engineLevel, MAX_ENGINE, spd(d.engineLevel), d.engineLevel < MAX_ENGINE ? spd(d.engineLevel + 1) : null, g.engineNextCost(), () => g.buyEngine(),
    '출발 속도. 빠를수록 더 깊이 파고들고 첫 충돌이 무겁다.');
  for (const k of CAR_ORDER) {
    if (!d.cars.includes(k)) continue;
    const lv = g.carLevel(k);
    row(`${CARS[k].name}${d.consist.includes(k) ? '' : ' (미편성)'}`, lv, MAX_CAR_LEVEL, carStatText(k, lv), lv < MAX_CAR_LEVEL ? carStatText(k, lv + 1) : null, g.carNextCost(k), () => g.buyCarLevel(k), CARS[k].desc);
  }
  row('회수 드론', d.droneLevel + 1, DRONE_RATES.length, `남은 고철 ${pct(DRONE_RATES[d.droneLevel])} 회수`, d.droneLevel + 1 < DRONE_RATES.length ? pct(DRONE_RATES[d.droneLevel + 1]) : null,
    g.droneNextCost(), () => g.buyDrone(), '출발이 끝나면 드론이 바닥에 남은 고철을 주워 온다. 자석차는 드론보다 먼저, 더 많이 챙긴다.');
  row('과열 한계', d.redlineLevel, MAX_REDLINE, `REDLINE 임계 -${d.redlineLevel * 10}%`, d.redlineLevel < MAX_REDLINE ? `-${(d.redlineLevel + 1) * 10}%` : null,
    g.redlineNextCost(), () => g.buyRedline(), '연쇄가 과열 게이지를 채우면 REDLINE: 모든 객차가 재장전되고 기관차가 코어로 돌격한다.');
  if (g.freightAvailable())
    row('운송 계약', d.freightLevel, FREIGHT_RATES.length - 1, `출발마다 완료한 구역 최고 기록의 ${pct(FREIGHT_RATES[d.freightLevel])}`, d.freightLevel + 1 < FREIGHT_RATES.length ? pct(FREIGHT_RATES[d.freightLevel + 1]) : null,
      g.freightNextCost(), () => g.buyFreight(), '이미 무너뜨린 구역에서 보조 열차가 고철을 실어 온다. 출발할 때마다 자동으로 들어온다.');
  if (g.isCleared('y1'))
    row('궤도 예측기', d.scope ? 1 : 0, 1, d.scope ? '설치됨: 기관차 궤적과 정차 위치 표시' : '출발 전 궤적과 객차 정차 위치를 보여준다', null, g.scopeCost(), () => g.buyScope(),
      '선로와 편성을 바꿀 때마다 기관차가 어디서 멈추고 객차가 어디서 터질지 미리 보여준다.');
  const right = h('div', {}, h('h3', {}, `개조 · 보유 고철 ${fmt(d.scrap)}`), upg);
  body.appendChild(h('div', { class: 'cols' }, left, right));
}

// ---------------------------------------------------------------------------
// 노선도
// ---------------------------------------------------------------------------
export function renderMap(api: AppApi, body: HTMLElement): void {
  const g = api.game;
  const list = h('div', { class: 'map' });
  for (const z of ZONES) {
    const sts = stagesOfZone(z.id);
    const open = sts.some((s) => g.isUnlocked(s.id));
    const zoneEl = h('div', { class: `zone ${open ? '' : 'locked'}` },
      h('div', { class: 'zh' }, h('b', {}, `${z.sub} · ${open ? z.name : '???'}`), h('span', { class: 'muted small' }, `${sts.filter((s) => g.isCleared(s.id)).length}/${sts.length}`)),
      h('div', { class: 'rule' }, open ? z.rule : '앞 구역의 코어를 파괴하면 열린다.'),
      h('div', { class: 'stops' }, sts.map((s) => {
        const un = g.isUnlocked(s.id);
        const done = g.isCleared(s.id);
        const cur = g.data.current === s.id;
        const st = done ? `완료 · 최고 ${fmt(g.data.bestScrap[s.id] ?? 0)}` : un ? (g.data.coreCarry[s.id] ? `코어 균열 ${pct(g.data.coreCarry[s.id])}` : '새 구조물') : '잠김';
        return h('button', { class: `btn stop ${cur ? 'cur' : ''} ${done ? 'done' : ''}`, disabled: !un, onclick: () => { audio.ui(); api.travel(s.id); } },
          un ? s.name : '???', h('span', { class: 'st' }, cur ? `현재 위치 · ${st}` : st));
      })));
    list.appendChild(zoneEl);
  }
  body.appendChild(list);
}

// ---------------------------------------------------------------------------
// 설정
// ---------------------------------------------------------------------------
export function renderSettings(api: AppApi, body: HTMLElement): void {
  const s = api.settings;
  const grid = h('div', { class: 'settings-grid' });
  const slider = (label: string, key: keyof Settings, min: number, max: number, step: number, show: (v: number) => string) => {
    const val = h('span', { class: 'muted small' }, show(s[key] as number));
    const inp = h('input', { type: 'range', min, max, step, value: s[key] as number, 'aria-label': label }) as HTMLInputElement;
    inp.addEventListener('input', () => {
      (s as unknown as Record<string, number>)[key] = Number(inp.value);
      val.textContent = show(Number(inp.value));
      api.applySettings();
    });
    grid.append(h('label', {}, label), inp, val);
  };
  const check = (label: string, key: keyof Settings) => {
    const inp = h('input', { type: 'checkbox', 'aria-label': label }) as HTMLInputElement;
    inp.checked = !!s[key];
    inp.addEventListener('change', () => {
      (s as unknown as Record<string, boolean>)[key] = inp.checked;
      api.applySettings();
    });
    grid.append(h('label', {}, label), inp, h('span', {}));
  };
  const p = (v: number) => `${Math.round(v * 100)}%`;
  slider('화면 흔들림', 'shake', 0, 1, 0.05, p);
  slider('섬광', 'flash', 0, 1, 0.05, p);
  slider('파티클 양', 'particles', 0.2, 1, 0.05, p);
  slider('연출 속도', 'speed', 0.75, 1.5, 0.25, (v) => `×${v}`);
  slider('전체 음량', 'master', 0, 1, 0.05, p);
  slider('효과음', 'sfx', 0, 1, 0.05, p);
  slider('음악', 'music', 0, 1, 0.05, p);
  check('동작 감소 (흔들림·줌 끔)', 'reducedMotion');
  check('사건 라벨 표시', 'labels');
  check('9:16 안전 영역 가이드', 'safeGuide');
  body.appendChild(grid);
  body.appendChild(h('p', { class: 'muted small' }, '저장은 출발·구매·편성 변경마다 자동으로 됩니다. 출발 결과는 레버를 당기는 순간 확정·저장되므로 연출 도중 새로고침해도 보상이 사라지거나 중복되지 않습니다.'));
  const reset = h('button', { class: 'btn', onclick: () => {
    if (window.confirm('모든 진행을 지우고 처음부터 시작할까요? 되돌릴 수 없습니다.')) api.resetSave();
  } }, '저장 데이터 초기화');
  body.appendChild(reset);
  body.appendChild(h('p', { class: 'muted small' }, '글꼴: 갈무리(Galmuri) © Lee Minseo, SIL Open Font License 1.1 — licenses/Galmuri-OFL.txt'));
}

// ---------------------------------------------------------------------------
// 하이라이트
// ---------------------------------------------------------------------------
export function renderHighlights(api: AppApi, body: HTMLElement): void {
  const d = api.game.data;
  body.appendChild(h('p', { class: 'muted small' }, '재생 중에는 HUD가 사라져 화면 녹화에 적합합니다. 세로 재생은 9:16 화면으로 구조물을 채웁니다. Esc로 종료.'));
  const list = h('div', { class: 'hl-list' });
  const item = (r: HighlightRec, label: string) =>
    h('div', { class: 'hl' },
      h('div', {}, h('b', {}, `${label}${r.stageName}`), r.redline ? h('span', { class: 'tag' }, 'REDLINE') : null,
        h('div', { class: 'muted small' }, `연쇄 ${r.reactions} · 파괴 ${pct(r.pct)} · ${new Date(r.at).toLocaleString('ko-KR')}`)),
      h('div', { style: { display: 'flex', gap: '0.4em' } },
        h('button', { class: 'btn', onclick: () => api.replay(r, false) }, '가로 재생'),
        h('button', { class: 'btn primary', onclick: () => api.replay(r, true) }, '세로 9:16')));
  const top = d.highlights.findIndex((r) => r.id === d.lastRun?.id);
  if (d.lastRun && top < 0) list.appendChild(item(d.lastRun, '방금 · '));
  d.highlights.forEach((r, i) => list.appendChild(item(r, `#${i + 1}${i === top ? ' (방금)' : ''} · `)));
  if (!d.lastRun) list.appendChild(h('div', { class: 'muted' }, '아직 기록이 없습니다. 먼저 열차를 출발시키세요.'));
  body.appendChild(list);
}

// ---------------------------------------------------------------------------
// 엔딩
// ---------------------------------------------------------------------------
export function renderEnding(api: AppApi, body: HTMLElement, onContinue: () => void, onHighlights: () => void): void {
  const d = api.game.data;
  const mins = Math.round(d.stats.playMs / 60000);
  body.appendChild(h('div', { class: 'ending' },
    h('h1', {}, '종착'),
    h('p', {}, '모체 심장이 멈췄다. 폐허를 다시 쌓아 올리던 재건 군집이 잠잠해지고,'),
    h('p', {}, '폭쇄특급의 선로 끝에는 처음으로 아무것도 서 있지 않다.'),
    h('div', { class: 'stats' },
      h('span', {}, '출발 횟수'), h('span', {}, fmt(d.stats.launches)),
      h('span', {}, '파괴한 블록'), h('span', {}, fmt(d.stats.destroyed)),
      h('span', {}, '최대 연쇄'), h('span', {}, fmt(d.stats.bestReactions)),
      h('span', {}, 'REDLINE'), h('span', {}, `${fmt(d.stats.redlines)}회`),
      h('span', {}, '완벽 붕괴'), h('span', {}, `${fmt(d.stats.perfects)}회`),
      h('span', {}, '모은 고철'), h('span', {}, fmt(d.totalScrap)),
      h('span', {}, '운행 시간'), h('span', {}, `${mins}분`)),
    h('p', { class: 'muted small' }, '모든 구역은 자유 운행으로 다시 달릴 수 있습니다. 모체 주조소는 새로 세워졌습니다.'),
    h('div', { style: { display: 'flex', gap: '0.6em', justifyContent: 'center' } },
      h('button', { class: 'btn', onclick: onHighlights }, '하이라이트 보기'),
      h('button', { class: 'btn primary', onclick: onContinue }, '자유 운행 계속'))));
}
