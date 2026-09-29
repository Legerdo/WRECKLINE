// 상시 HUD: 고철, 구역·코어, 목표, 과열 게이지, 편성, 출발 레버, 결과 카드, 안내.
import { CARS, CHIPS, LOCOS, type CarKind } from '../data/trains';
import { zone } from '../data/stages';
import type { StageDef } from '../data/stageTypes';
import type { LaunchOutcome } from '../state/game';
import { fmt, h, pct } from './dom';
import type { Icons } from './icons';

export interface HudHandlers {
  launch(): void;
  openDepot(): void;
  openMap(): void;
  openHighlights(): void;
  openSettings(): void;
  resultNext(): void;
  resultAgain(): void;
  resultDepot(): void;
}

export class Hud {
  readonly root: HTMLElement;
  private scrapEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private coreWrap!: HTMLElement;
  private coreFill!: HTMLElement;
  private coreCarry!: HTMLElement;
  private coreTxt!: HTMLElement;
  private goalEl!: HTMLElement;
  private gauge!: HTMLElement;
  private gaugeFill!: HTMLElement;
  private gaugePct!: HTMLElement;
  private consist!: HTMLElement;
  lever!: HTMLButtonElement;
  private leverTxt!: HTMLElement;
  private leverSub!: HTMLElement;
  depotBtn!: HTMLButtonElement;
  mapBtn!: HTMLButtonElement;
  private hlBtn!: HTMLButtonElement;
  private result!: HTMLElement;
  private coach!: HTMLElement;
  private toastEl!: HTMLElement;
  private toastTimer = 0;
  replayTag!: HTMLElement;
  safeGuide!: HTMLElement;
  private shown = 0;
  private target = 0;
  private readonly icons: Icons;
  private readonly hd: HudHandlers;
  private groups: HTMLElement[] = [];

  constructor(parent: HTMLElement, icons: Icons, hd: HudHandlers) {
    this.icons = icons;
    this.hd = hd;
    this.root = parent;
    this.build();
    const tick = () => {
      if (Math.abs(this.target - this.shown) >= 1) {
        const d = this.target - this.shown;
        this.shown += Math.sign(d) * Math.max(1, Math.abs(d) * 0.18);
        if (Math.abs(this.target - this.shown) < 1) this.shown = this.target;
        this.scrapEl.textContent = fmt(this.shown);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private build(): void {
    const tl = h('div', { class: 'panel rivet hud-top-left' },
      h('div', { class: 'scrap', title: '고철' }, h('img', { src: this.icons.scrap, alt: '' }), (this.scrapEl = h('span', {}, '0'))),
      (this.stageEl = h('div', { class: 'stage-line' })),
      (this.coreWrap = h('div', { class: 'corebar', title: '코어 내구도' },
        h('span', { class: 'small' }, '코어'),
        h('div', { class: 'bar' }, (this.coreFill = h('div', { class: 'fill' })), (this.coreCarry = h('div', { class: 'carry' }))),
        (this.coreTxt = h('span', { class: 'small' }, '100%')),
      )),
      (this.goalEl = h('div', { class: 'goal small' })),
    );
    this.mapBtn = h('button', { class: 'btn', onclick: () => this.hd.openMap(), 'aria-label': '노선도 열기' }, '노선도', h('span', { class: 'key' }, 'M'));
    this.depotBtn = h('button', { class: 'btn', onclick: () => this.hd.openDepot(), 'aria-label': '정비고 열기' }, '정비고', h('span', { class: 'key' }, 'G'));
    this.hlBtn = h('button', { class: 'btn', onclick: () => this.hd.openHighlights(), 'aria-label': '하이라이트' }, '하이라이트', h('span', { class: 'key' }, 'H'));
    const tr = h('div', { class: 'hud-top-right' }, this.mapBtn, this.depotBtn, this.hlBtn,
      h('button', { class: 'btn', onclick: () => this.hd.openSettings(), 'aria-label': '설정' }, '설정'));
    this.gauge = h('div', { class: 'panel gauge passthru' },
      h('div', { class: 'label' }, h('span', {}, '과열 · REDLINE'), (this.gaugePct = h('span', {}, '0%'))),
      h('div', { class: 'bar' }, (this.gaugeFill = h('div', { class: 'fill' }))),
    );
    this.consist = h('div', { class: 'panel consist', role: 'button', tabindex: '0', title: '편성 (정비고에서 변경)', onclick: () => this.hd.openDepot() });
    this.lever = h('button', { class: 'lever', onclick: () => this.hd.launch(), 'aria-label': '출발' },
      h('span', {}, (this.leverTxt = h('b', {}, '출발')), (this.leverSub = h('small', {}, 'SPACE'))));
    const launch = h('div', { class: 'launch' }, this.lever);
    this.result = h('div', { class: 'panel rivet result hidden', role: 'dialog', 'aria-live': 'polite' });
    this.coach = h('div', { class: 'coach hidden' });
    this.toastEl = h('div', { class: 'panel toast hidden', role: 'status' });
    this.replayTag = h('div', { class: 'panel replay-tag hidden passthru' }, 'REPLAY · Esc 종료');
    this.safeGuide = h('div', { class: 'safe-guide hidden' });
    this.groups = [tl, tr, this.consist, launch];
    for (const el of [this.safeGuide, tl, tr, this.gauge, this.consist, launch, this.result, this.coach, this.toastEl, this.replayTag]) this.root.appendChild(el);
  }

  setVisible(on: boolean): void {
    for (const g of this.groups) g.classList.toggle('hidden', !on);
    if (!on) {
      this.gauge.classList.remove('on');
      this.result.classList.add('hidden');
      this.coach.classList.add('hidden');
    }
  }

  setScrap(v: number, instant = false): void {
    this.target = v;
    if (instant) {
      this.shown = v;
      this.scrapEl.textContent = fmt(v);
    }
  }
  addScrap(v: number): void {
    this.target += v;
  }
  get scrapTarget(): number {
    return this.target;
  }

  setStage(st: StageDef, coreLeft: number, carry: number, goal: string): void {
    const z = zone(st.zone);
    this.stageEl.innerHTML = '';
    this.stageEl.append(`${z.sub} · `, h('b', {}, st.name));
    const heart = !!st.persistent;
    this.coreWrap.classList.toggle('heart', heart);
    (this.coreWrap.firstChild as HTMLElement).textContent = heart ? '심장' : '코어';
    this.coreFill.style.transform = `scaleX(${Math.max(0, coreLeft)})`;
    this.coreCarry.style.width = '0';
    void carry;
    this.coreTxt.textContent = pct(coreLeft);
    this.goalEl.textContent = goal;
  }

  setCoreLive(ratio: number): void {
    this.coreFill.style.transform = `scaleX(${Math.max(0, ratio)})`;
    this.coreTxt.textContent = pct(ratio);
  }

  setGauge(ratio: number, red: boolean, on: boolean): void {
    this.gauge.classList.toggle('on', on);
    this.gauge.classList.toggle('red', red);
    this.gaugeFill.style.width = `${Math.round(Math.min(1, ratio) * 100)}%`;
    this.gaugePct.textContent = red ? '과출력!' : pct(Math.min(1, ratio));
  }

  setConsist(loco: string, cars: { kind: CarKind; level: number }[], slots: number, chips: string[]): void {
    const c = this.consist;
    c.innerHTML = '';
    for (let k = cars.length - 1; k >= 0; k--) {
      c.appendChild(h('div', { class: 'unit', title: CARS[cars[k].kind].name }, h('img', { src: this.icons.car[cars[k].kind], alt: CARS[cars[k].kind].name }), `${CARS[cars[k].kind].short} ${cars[k].level}`));
    }
    c.appendChild(h('div', { class: 'unit loco', title: LOCOS[loco as keyof typeof LOCOS].name }, h('img', { src: this.icons.loco[loco], alt: '' }), LOCOS[loco as keyof typeof LOCOS].short));
    if (chips.length) c.appendChild(h('div', { class: 'chips' }, chips.map((k) => h('img', { src: this.icons.chip, title: CHIPS[k as keyof typeof CHIPS].name, alt: CHIPS[k as keyof typeof CHIPS].name }))));
    c.appendChild(h('div', { class: 'hint' }, `${cars.length}/${slots}칸`));
  }

  setLever(state: 'ready' | 'running' | 'disabled', pulse = false): void {
    this.lever.disabled = state === 'disabled';
    this.lever.classList.toggle('running', state === 'running');
    this.lever.classList.toggle('pulse', pulse && state === 'ready');
    this.leverTxt.textContent = state === 'running' ? '빨리 감기' : '출발';
    this.leverSub.textContent = state === 'running' ? 'SPACE' : 'SPACE · 레버';
  }

  setBadge(n: number): void {
    this.depotBtn.classList.toggle('badge', n > 0);
    this.depotBtn.dataset.badge = String(n);
  }

  setMapBadge(on: boolean): void {
    this.mapBtn.classList.toggle('badge', on);
    this.mapBtn.dataset.badge = '!';
  }

  // ------------------------------------------------------------------ 결과
  get resultOpen(): boolean {
    return !this.result.classList.contains('hidden');
  }

  hideResult(): void {
    this.result.classList.add('hidden');
  }

  showResult(out: LaunchOutcome, stageName: string, nextName?: string): void {
    const r = out.result;
    const el = this.result;
    el.innerHTML = '';
    const clear = r.coreDestroyed;
    let title: string;
    if (out.ending) title = '모체 붕괴 — 종착';
    else if (r.heartDestroyed) title = '모체 붕괴';
    else if (out.heartLeftPct !== undefined) title = `심장 ${pct(out.heartLeftPct)} 남음`;
    else if (clear) title = out.firstClear ? `${stageName} 코어 파괴!` : `${stageName} 재붕괴`;
    else title = `코어 ${pct(r.coreLeft)} 남음`;
    el.appendChild(h('h2', { class: clear ? 'clear' : '' }, title));
    const rows = h('div', { class: 'rows' });
    const row = (k: string, v: string, dim = false) => rows.append(h('span', { class: dim ? 'dim' : '' }, k), h('span', { class: 'v' }, v));
    row(`파괴 ${r.destroyed}/${r.total} 블록 · 연쇄 ${r.reactions}${r.redline ? ' · REDLINE' : ''}`, pct(r.pct), true);
    row('객차 회수', `+${fmt(r.collectedByCars)}`);
    row(`드론 회수 (${pct(out.input.train.recovery)})`, `+${fmt(r.collectedByDrones)}`);
    if (out.perfectBonus) row('완벽 붕괴 보너스 (90%↑)', `+${fmt(out.perfectBonus)}`);
    if (out.freight) row('운송 계약 수입', `+${fmt(out.freight)}`);
    if (out.firstClearScrap) row('첫 코어 파괴 보상', `+${fmt(out.firstClearScrap)}`);
    if (out.dupScrap) row('희귀 부품 매각', `+${fmt(out.dupScrap)}`);
    el.appendChild(rows);
    el.appendChild(h('div', { class: 'total' }, h('span', {}, '합계'), h('span', {}, `+${fmt(out.total)}`)));
    const news = h('div', { class: 'news' });
    for (const k of out.unlockCars) news.appendChild(h('div', {}, `새 객차: ${CARS[k].name} — ${CARS[k].desc}`));
    for (const k of out.unlockLocos) news.appendChild(h('div', {}, `새 기관차: ${LOCOS[k].name} — ${LOCOS[k].desc}`));
    if (out.carSlot) news.appendChild(h('div', {}, '편성 칸 +1'));
    if (out.chipSlot) news.appendChild(h('div', {}, '튜닝 칩 슬롯 +1'));
    if (out.chip) news.appendChild(h('div', { class: 'rare' }, `희귀 부품 발견: ${CHIPS[out.chip].name} — ${CHIPS[out.chip].desc}`));
    if (!clear && out.carryAfter !== undefined && out.carryAfter > (out.carryBefore ?? 0))
      news.appendChild(h('div', {}, `코어에 균열이 남았다: 다음 출발은 ${pct(1 - out.carryAfter)}에서 시작`));
    if (out.regrown?.length) news.appendChild(h('div', {}, `모체가 심장 주위에 ${out.regrown.length}칸을 재생했다. 다른 선로로 벗겨내라.`));
    if (news.childNodes.length) el.appendChild(news);
    const acts = h('div', { class: 'actions' });
    if (out.firstClear && nextName && !out.ending)
      acts.appendChild(h('button', { class: 'btn primary', onclick: () => this.hd.resultNext() }, `다음: ${nextName}`, h('span', { class: 'key' }, 'N')));
    acts.appendChild(h('button', { class: 'btn', onclick: () => this.hd.resultDepot() }, '정비고', h('span', { class: 'key' }, 'G')));
    acts.appendChild(h('button', { class: out.firstClear ? 'btn' : 'btn primary', onclick: () => this.hd.resultAgain() }, '다시 출발', h('span', { class: 'key' }, 'SPACE')));
    el.appendChild(acts);
    el.classList.remove('hidden');
  }

  // ------------------------------------------------------------------ 안내
  coachAt(text: string | null, anchor?: HTMLElement | { x: number; y: number }, side: 'down' | 'left' | 'up' = 'down'): void {
    const c = this.coach;
    if (!text) {
      c.classList.add('hidden');
      return;
    }
    c.textContent = text;
    c.className = `coach ${side}`;
    const rootR = this.root.getBoundingClientRect();
    if (anchor instanceof HTMLElement) {
      const r = anchor.getBoundingClientRect();
      if (side === 'down') {
        c.style.left = '';
        c.style.right = `${rootR.right - r.right}px`;
        c.style.top = '';
        c.style.bottom = `${rootR.bottom - r.top + 14}px`;
      } else if (side === 'up') {
        c.style.left = '';
        c.style.right = `${Math.max(8, rootR.right - r.right)}px`;
        c.style.bottom = '';
        c.style.top = `${r.bottom - rootR.top + 14}px`;
      }
    } else if (anchor) {
      c.style.right = '';
      c.style.bottom = '';
      c.style.left = `${anchor.x + 16}px`;
      c.style.top = `${anchor.y - 18}px`;
    }
  }

  hideToast(): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.classList.add('hidden');
  }

  toast(title: string, body: string, ms = 3600): void {
    const t = this.toastEl;
    t.innerHTML = '';
    t.append(h('b', {}, title), body);
    t.classList.remove('hidden');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.add('hidden'), ms);
  }
}
