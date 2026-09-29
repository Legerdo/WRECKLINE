// 앱 컨트롤러: 게임 상태(Game) ↔ 렌더러(WorldScene) ↔ HTML UI를 잇는다.
import { STAGES, stageById, zone } from './data/stages';
import { CARS } from './data/trains';
import { audio } from './audio/audio';
import type { WorldScene } from './render/world';
import { loadSettings, saveSettings, type Settings } from './settings';
import { Game, type HighlightRec, type LaunchOutcome, type Storage } from './state/game';
import { fmt, pct } from './ui/dom';
import { Hud } from './ui/hud';
import { makeIcons, type Icons } from './ui/icons';
import { Modal, affordableCount, renderDepot, renderEnding, renderHighlights, renderMap, renderSettings, rewardText, type AppApi } from './ui/panels';

const SAVE_KEY = 'wreckline.save.v1';
const BAK_KEY = 'wreckline.save.v1.bak';

export const browserStorage: Storage = {
  load() {
    try {
      const main = localStorage.getItem(SAVE_KEY);
      if (main) {
        JSON.parse(main);
        return main;
      }
    } catch {
      /* 손상 → 백업 */
    }
    try {
      return localStorage.getItem(BAK_KEY);
    } catch {
      return null;
    }
  },
  save(s: string) {
    const prev = localStorage.getItem(SAVE_KEY);
    if (prev) localStorage.setItem(BAK_KEY, prev);
    localStorage.setItem(SAVE_KEY, s);
  },
};

type State = 'idle' | 'running' | 'result' | 'replay';

export class App implements AppApi {
  readonly game: Game;
  settings: Settings;
  readonly icons: Icons;
  readonly world: WorldScene;
  readonly hud: Hud;
  private readonly root: HTMLElement;
  private modal: Modal | null = null;
  state: State = 'idle';
  private last: LaunchOutcome | null = null;
  private pendingGrown: number[] | undefined;
  private replayToken = 0;
  private coachTimer = 0;

  constructor(root: HTMLElement, world: WorldScene) {
    this.root = root;
    this.world = world;
    this.game = new Game(browserStorage);
    this.settings = loadSettings();
    this.icons = makeIcons();
    this.hud = new Hud(root, this.icons, {
      launch: () => this.launch(),
      openDepot: () => this.openDepot(),
      openMap: () => this.openMap(),
      openHighlights: () => this.openHighlights(),
      openSettings: () => this.openSettings(),
      resultNext: () => this.goNext(),
      resultAgain: () => this.launch(),
      resultDepot: () => this.openDepot(),
    });
    world.onEntry = (i) => this.selectEntry(i);
    world.onCollect = (v) => {
      if (this.state === 'running') this.hud.addScrap(v);
    };
    world.onGauge = (r, red) => {
      if (this.state === 'running') this.hud.setGauge(r, red, true);
    };
    world.onSimEvent = (ev) => {
      if (this.state !== 'running') return;
      if (ev.t === 'crack' && ev.i < -1) this.hud.setCoreLive(ev.ratio);
      if (ev.t === 'core' || ev.t === 'meltdown') this.hud.setCoreLive(0);
    };
    this.applySettings();
    this.bindKeys();
    window.addEventListener('resize', () => this.layoutGuide());
    setInterval(() => {
      if (document.visibilityState === 'visible') this.game.data.stats.playMs += 5000;
    }, 5000);
    setInterval(() => this.game.save(), 30000);
    document.addEventListener('visibilitychange', () => this.game.save());
    window.addEventListener('beforeunload', () => this.game.save());
    // 첫 입력에서 오디오 활성화
    const unlock = () => {
      audio.unlock();
      audio.setMusic(true);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    (window as unknown as Record<string, unknown>).__wreck = { app: this, game: this.game, world };
  }

  start(): void {
    this.hud.setScrap(this.game.data.scrap, true);
    this.showIdle();
    this.introToast();
  }

  // ------------------------------------------------------------------ 대기
  private entry(): number {
    const st = this.game.stage();
    const e = this.game.data.lastEntry[st.id];
    return e === undefined ? 0 : Math.min(st.entries.length - 1, e);
  }

  showIdle(): void {
    this.state = 'idle';
    this.hud.hideResult();
    const st = this.game.stage();
    const input = this.game.prepareInput(this.entry());
    this.world.showStage(st, input, { preview: this.game.data.scope, grown: this.pendingGrown });
    this.pendingGrown = undefined;
    this.hud.setGauge(0, false, false);
    this.refreshHud();
    this.updateCoach();
  }

  refreshHud(): void {
    const g = this.game;
    const d = g.data;
    const st = g.stage();
    if (this.state !== 'running') this.hud.setScrap(d.scrap);
    const coreLeft = this.world.sim ? this.world.sim.coreRatio() : 1;
    this.hud.setStage(st, coreLeft, d.coreCarry[st.id] ?? 0, this.goalText());
    this.hud.setConsist(d.loco, d.consist.map((k) => ({ kind: k, level: g.carLevel(k) })), d.slots, d.equipped);
    this.hud.setBadge(affordableCount(g));
    const f = g.frontier();
    this.hud.setMapBadge(g.isCleared(st.id) && f.id !== st.id && !st.persistent);
    this.hud.setLever(this.state === 'running' ? 'running' : 'ready', d.stats.launches === 0);
    this.layoutGuide();
  }

  private goalText(): string {
    const g = this.game;
    const st = g.stage();
    if (st.persistent) return g.data.ended ? '자유 운행 — 모체 주조소가 다시 세워졌다' : '목표: 모체 심장 파괴 · 손상은 출발 사이에 남는다';
    if (!g.isCleared(st.id)) {
      const carry = g.data.coreCarry[st.id];
      return `목표: 코어 파괴 → ${rewardText(st.id, false)}${carry ? ` (균열 ${pct(carry)} 누적)` : ''}`;
    }
    const f = g.frontier();
    if (f.id !== st.id) return `다음 목표: ${zone(f.zone).name} · ${f.name} — 노선도(M)`;
    return '자유 운행 — 최고 기록 갱신에 도전';
  }

  selectEntry(i: number): void {
    if (this.state !== 'idle' && this.state !== 'result') return;
    if (this.state === 'result') this.showIdle();
    const st = this.game.stage();
    if (i < 0 || i >= st.entries.length) return;
    audio.ui();
    this.game.data.lastEntry[st.id] = i;
    this.game.save();
    this.world.refreshIdle(this.game.prepareInput(i), this.game.data.scope);
    this.refreshHud();
  }

  onChange(): void {
    if (this.state === 'idle') this.world.refreshIdle(this.game.prepareInput(this.entry()), this.game.data.scope);
    this.refreshHud();
  }

  // ------------------------------------------------------------------ 출발
  launch(): void {
    audio.unlock();
    if (this.state === 'replay' || this.modal) return;
    if (this.state === 'running') {
      this.world.skip();
      return;
    }
    if (this.state === 'result') this.showIdle();
    const before = this.game.data.scrap;
    const out = this.game.launch(this.entry()); // 결과 확정 + 저장
    this.last = out;
    this.state = 'running';
    this.hud.setScrap(before, true);
    this.hud.setLever('running');
    this.hud.coachAt(null);
    this.hud.hideToast();
    this.hud.setGauge(0, false, true);
    this.world.play(out.input, { onEnd: () => this.onRunEnd(out) });
  }

  private onRunEnd(out: LaunchOutcome): void {
    if (this.state !== 'running') return;
    this.state = 'result';
    const g = this.game;
    this.hud.setScrap(g.data.scrap);
    this.hud.setGauge(out.result.gaugeRatio, out.result.redline, false);
    this.world.showTally(out.total);
    if (out.firstClear) audio.fanfare();
    if (out.chip) audio.rare();
    const st = stageById(out.input.stageId);
    const next = out.nextStage ? stageById(out.nextStage) : undefined;
    this.hud.showResult(out, st.name, next?.name);
    this.pendingGrown = out.regrown;
    this.refreshHud();
    this.hud.setLever('ready');
    if (out.ending) window.setTimeout(() => this.openEnding(), 2200);
    this.updateCoach();
  }

  private goNext(): void {
    const out = this.last;
    if (!out?.nextStage) return;
    this.travel(out.nextStage);
  }

  travel(id: string): void {
    if (!this.game.setStage(id)) return;
    this.closeModal();
    this.showIdle();
    this.introToast();
  }

  private introToast(): void {
    const st = this.game.stage();
    const d = this.game.data;
    if (d.seenIntro.includes(st.id)) return;
    d.seenIntro.push(st.id);
    this.game.save();
    const z = zone(st.zone);
    if (st.index === 0) this.hud.toast(`${z.sub} · ${z.name}`, z.rule + (st.intro ? ` ${st.intro}` : ''), 5200);
    else if (st.intro) this.hud.toast(st.name, st.intro, 4200);
  }

  // ------------------------------------------------------------------ 안내
  private updateCoach(): void {
    window.clearTimeout(this.coachTimer);
    const d = this.game.data;
    const show = () => {
      if (this.modal || this.state === 'replay' || this.state === 'running') {
        this.hud.coachAt(null);
        return;
      }
      if (d.stats.launches === 0) {
        this.hud.coachAt('레버를 당겨 출발! 선로 번호(1·2)를 누르면 진입 높이가 바뀝니다.', this.hud.lever, 'down');
      } else if (d.tutorial === 0 && this.state === 'result') {
        this.hud.coachAt(null);
      } else if (d.tutorial === 0 && affordableCount(this.game) > 0) {
        this.hud.coachAt('쏟아진 고철로 정비고에서 엔진과 객차를 개조하세요.', this.hud.depotBtn, 'up');
      } else if (d.tutorial === 1 && d.cars.length > 1 && d.stats.launches < 6) {
        this.hud.coachAt('새 객차는 편성 순서대로 발동합니다. 정비고에서 순서를 바꿔 보세요.', this.hud.depotBtn, 'up');
      } else this.hud.coachAt(null);
    };
    this.coachTimer = window.setTimeout(show, this.state === 'result' ? 600 : 250);
  }

  // ------------------------------------------------------------------ 모달
  private open(title: string, fill: (body: HTMLElement) => void): Modal {
    this.closeModal();
    if (this.state === 'result') this.showIdle();
    this.hud.coachAt(null);
    const m = new Modal(this.root, title, () => {
      if (this.modal === m) this.modal = null;
      this.refreshHud();
      this.updateCoach();
    });
    this.modal = m;
    fill(m.body);
    return m;
  }

  closeModal(): void {
    this.modal?.close();
    this.modal = null;
  }
  close(): void {
    this.closeModal();
  }

  openDepot(): void {
    if (this.state === 'running' || this.state === 'replay') return;
    audio.ui();
    const d = this.game.data;
    if (d.tutorial === 0) d.tutorial = 1;
    else if (d.tutorial === 1 && d.cars.length > 1) d.tutorial = 2;
    this.game.save();
    this.open('정비고', (b) => renderDepot(this, b));
  }

  openMap(): void {
    if (this.state === 'running' || this.state === 'replay') return;
    audio.ui();
    this.open('노선도', (b) => renderMap(this, b));
  }

  openSettings(): void {
    if (this.state === 'replay') return;
    audio.ui();
    this.open('설정', (b) => renderSettings(this, b));
  }

  openHighlights(): void {
    if (this.state === 'running' || this.state === 'replay') return;
    audio.ui();
    this.open('하이라이트 재생', (b) => renderHighlights(this, b));
  }

  private openEnding(): void {
    this.open('모체 붕괴', (b) =>
      renderEnding(this, b, () => this.closeModal(), () => {
        this.closeModal();
        this.openHighlights();
      }));
  }

  applySettings(): void {
    const s = this.settings;
    saveSettings(s);
    audio.vol.master = s.master;
    audio.vol.sfx = s.sfx;
    audio.vol.music = s.music;
    audio.applyVolume();
    this.world.applySettings(s);
    this.layoutGuide();
  }

  resetSave(): void {
    this.closeModal();
    this.game.reset();
    this.last = null;
    this.hud.setScrap(0, true);
    this.showIdle();
    this.introToast();
  }

  // ------------------------------------------------------------------ 하이라이트
  replay(rec: HighlightRec, portrait: boolean): void {
    this.closeModal();
    this.hud.coachAt(null);
    this.state = 'replay';
    const token = ++this.replayToken;
    this.hud.setVisible(false);
    this.hud.safeGuide.classList.add('hidden');
    const tag = this.hud.replayTag;
    tag.classList.remove('hidden', 'fade');
    window.setTimeout(() => tag.classList.add('fade'), 1400);
    this.world.setPortrait(portrait);
    const st = stageById(rec.input.stageId);
    this.world.showStage(st, rec.input);
    this.world.replay = true;
    window.setTimeout(() => {
      if (token !== this.replayToken) return;
      this.world.play(rec.input, {
        replay: true,
        onEnd: () => {
          if (token !== this.replayToken) return;
          this.world.showTally(this.world.sim.result().scrap);
          window.setTimeout(() => {
            if (token === this.replayToken) this.exitReplay();
          }, 2200);
        },
      });
    }, 700);
  }

  exitReplay(): void {
    this.replayToken++;
    this.world.setPortrait(false);
    this.hud.setVisible(true);
    this.hud.replayTag.classList.add('hidden');
    this.state = 'idle';
    this.showIdle();
  }

  // ------------------------------------------------------------------ 입력
  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const tgt = e.target as HTMLElement;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT')) return;
      if (this.state === 'replay') {
        if (e.key === 'Escape') this.exitReplay();
        return;
      }
      if (this.modal) {
        if (e.key === 'Escape') this.closeModal();
        return;
      }
      const st = this.game.stage();
      switch (e.code) {
        case 'Space':
        case 'Enter':
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur?.();
          this.launch();
          break;
        case 'KeyF':
          if (this.state === 'running') this.world.skip();
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
          this.selectEntry(Number(e.code.slice(5)) - 1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          this.selectEntry(Math.min(st.entries.length - 1, this.entry() + 1));
          break;
        case 'ArrowDown':
          e.preventDefault();
          this.selectEntry(Math.max(0, this.entry() - 1));
          break;
        case 'KeyG':
          this.openDepot();
          break;
        case 'KeyM':
          this.openMap();
          break;
        case 'KeyH':
          this.openHighlights();
          break;
        case 'KeyN':
          if (this.state === 'result') this.goNext();
          break;
        case 'Escape':
          if (this.state === 'result') this.showIdle();
          else this.openSettings();
          break;
      }
    });
  }

  private layoutGuide(): void {
    const g = this.hud.safeGuide;
    const canvas = document.querySelector('#game canvas') as HTMLCanvasElement | null;
    if (!canvas || !this.settings.safeGuide || this.state === 'replay') {
      g.classList.add('hidden');
      return;
    }
    const r = canvas.getBoundingClientRect();
    const rr = this.root.getBoundingClientRect();
    const w = (r.height * 9) / 16;
    g.style.left = `${r.left - rr.left + (r.width - w) / 2}px`;
    g.style.top = `${r.top - rr.top}px`;
    g.style.width = `${w}px`;
    g.style.height = `${r.height}px`;
    g.classList.remove('hidden');
  }
}

// 개발 중 콘솔에서 확인용
export function describe(app: App): string {
  const d = app.game.data;
  return `scrap=${fmt(d.scrap)} stage=${d.current} cleared=${d.cleared.length}/${STAGES.length} cars=${d.cars.map((k) => CARS[k].short).join(',')}`;
}
