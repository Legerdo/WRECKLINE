// 밸런스 봇 공용 로직: 정상 경제만 사용 (강제 해금 없음)
import { STAGES } from '../src/data/stages';
import type { CarKind, LocoKind } from '../src/data/trains';
import { Game, freshSave } from '../src/state/game';
import { RNG } from '../src/sim/rng';
import { Sim } from '../src/sim/sim';

export interface BotOptions {
  human: number; // 최적이 아닌 선택 확률
  seed: number;
  maxLaunches: number;
  stuckLimit: number;
  oracle?: boolean;
  log?: (s: string) => void;
}

export interface BotReport {
  ended: boolean;
  launches: number;
  purchases: number;
  simSec: number;
  estMin: number;
  perStage: Record<string, { launches: number; sec: number; bestCoreLeft: number }>;
  stuckAt?: string;
  finalScrap: number;
  totalEarned: number;
  chipsAt: number[];
  redlineRate: number;
}

const PREF: CarKind[] = ['tnt', 'tanker', 'tesla', 'relay', 'ballast', 'rocket', 'cryo', 'bumper', 'magnet'];

export function runBot(opt: BotOptions): BotReport {
  const game = new Game(undefined, freshSave());
  game.data.createdAt = 1000 + opt.seed;
  game.rollNext();
  const rng = new RNG(opt.seed * 7919 + 13);
  const log = opt.log ?? (() => {});

  const candidates = (): CarKind[][] => {
    const owned = game.data.cars.slice();
    const n = Math.min(game.data.slots, owned.length);
    const out: CarKind[][] = [PREF.filter((k) => owned.includes(k)).slice(0, n)];
    for (let t = 0; t < 5; t++) {
      const pool = owned.slice();
      const pick: CarKind[] = [];
      while (pick.length < n && pool.length) pick.push(pool.splice(rng.int(pool.length), 1)[0]);
      out.push(pick);
    }
    return out;
  };

  interface Choice { loco: LocoKind; consist: CarKind[]; entry: number; score: number }
  // 사람 모드: 스테이지마다 가장 좋았던 선택을 기억하고, 가끔 새 조합을 시험한다 (숨은 시뮬 없음)
  const memory = new Map<string, Choice>();
  const tried = new Map<string, Set<number>>();
  const fillConsist = (c: CarKind[]): CarKind[] => {
    const out = c.filter((k) => game.data.cars.includes(k));
    for (const k of PREF) if (out.length < game.data.slots && game.data.cars.includes(k) && !out.includes(k)) out.push(k);
    return out.slice(0, game.data.slots);
  };
  const humanChoose = (): Choice => {
    const st = game.stage();
    const best = memory.get(st.id);
    const t = tried.get(st.id) ?? new Set<number>();
    tried.set(st.id, t);
    const baseConsist = fillConsist(best?.consist ?? game.data.consist);
    const baseLoco = best?.loco ?? game.data.loco;
    // 1) 새 구조물: 약점을 하나씩 시험
    if (t.size < st.entries.length) {
      let e = 0;
      while (t.has(e)) e++;
      t.add(e);
      return { loco: baseLoco, consist: baseConsist, entry: e, score: 0 };
    }
    // 2) 가장 좋았던 조합을 쓰되, 가끔 한 가지를 바꿔 본다
    if (!best || rng.next() >= opt.human) return { ...best!, consist: baseConsist };
    const c = baseConsist.slice();
    const roll = rng.next();
    let loco = baseLoco;
    let entry = best.entry;
    if (roll < 0.45 && c.length >= 2) {
      const a = rng.int(c.length);
      const b = rng.int(c.length);
      [c[a], c[b]] = [c[b], c[a]];
    } else if (roll < 0.75) {
      const unused = game.data.cars.filter((k) => !c.includes(k));
      if (unused.length && c.length) c[rng.int(c.length)] = unused[rng.int(unused.length)];
      else if (unused.length) c.push(unused[0]);
    } else if (roll < 0.88) {
      loco = game.data.locos[rng.int(game.data.locos.length)];
    } else {
      entry = rng.int(st.entries.length);
    }
    return { loco, consist: c, entry, score: 0 };
  };
  const remember = (c: Choice, score: number) => {
    const id = game.stage().id;
    const prev = memory.get(id);
    if (!prev || score >= prev.score * 0.98) memory.set(id, { ...c, score });
  };
  const evaluate = (): Choice => {
    const st = game.stage();
    let best: Choice | null = null;
    const all: Choice[] = [];
    const oldLoco = game.data.loco;
    const oldConsist = game.data.consist.slice();
    for (const loco of game.data.locos) {
      for (const consist of candidates()) {
        game.data.loco = loco;
        game.data.consist = consist;
        for (let e = 0; e < st.entries.length; e++) {
          const r = new Sim(st, game.prepareInput(e)).runToEnd();
          const score = (r.coreDestroyed ? 1e6 : 0) + (1 - r.coreLeft) * 5e4 + r.scrap;
          const c: Choice = { loco, consist, entry: e, score };
          all.push(c);
          if (!best || score > best.score) best = c;
        }
      }
    }
    game.data.loco = oldLoco;
    game.data.consist = oldConsist;
    if (rng.next() < opt.human) return all[rng.int(all.length)];
    return best!;
  };

  const shop = (): number => {
    let bought = 0;
    for (let guard = 0; guard < 200; guard++) {
      const opts: { cost: number; buy: () => boolean }[] = [];
      opts.push({ cost: game.engineNextCost(), buy: () => game.buyEngine() });
      for (const k of game.data.cars) {
        const inUse = game.data.consist.includes(k);
        opts.push({ cost: game.carNextCost(k) * (inUse ? 1 : 1.8), buy: () => game.buyCarLevel(k) });
      }
      opts.push({ cost: game.droneNextCost() * 1.2, buy: () => game.buyDrone() });
      opts.push({ cost: game.freightNextCost() * 1.1, buy: () => game.buyFreight() });
      opts.push({ cost: game.redlineNextCost() * 1.3, buy: () => game.buyRedline() });
      const ok = opts.filter((o) => isFinite(o.cost) && o.cost <= game.data.scrap);
      if (!ok.length) break;
      ok.sort((a, b) => a.cost - b.cost);
      if (!ok[0].buy()) break;
      bought++;
    }
    return bought;
  };

  let launches = 0;
  let simSec = 0;
  let purchases = 0;
  let clears = 0;
  let redlines = 0;
  const chipsAt: number[] = [];
  const perStage: BotReport['perStage'] = {};
  let stuckAt: string | undefined;
  while (!game.data.ended && launches < opt.maxLaunches) {
    const st = game.frontier();
    game.setStage(st.id);
    const ch = opt.oracle ? evaluate() : humanChoose();
    game.data.loco = ch.loco;
    game.data.consist = ch.consist;
    const out = game.launch(ch.entry);
    remember(ch, (out.result.coreDestroyed ? 1e6 : 0) + (1 - out.result.coreLeft) * 5e4 + out.result.scrap);
    launches++;
    const sec = out.result.ticks / 60;
    simSec += sec;
    if (out.result.redline) redlines++;
    if (out.chip) chipsAt.push(launches);
    const ps = (perStage[st.id] ??= { launches: 0, sec: 0, bestCoreLeft: 1 });
    ps.launches++;
    ps.sec += sec;
    ps.bestCoreLeft = Math.min(ps.bestCoreLeft, out.result.coreLeft);
    if (out.firstClear) clears++;
    purchases += shop();
    if (out.firstClear || out.ending || launches % 10 === 0) {
      log(
        `#${launches} ${st.id} e${ch.entry} ${ch.loco} [${ch.consist.join(',')}] ${(out.result.pct * 100).toFixed(0)}% core=${(out.result.coreLeft * 100).toFixed(0)}% ` +
          `+${out.total} scrap=${game.data.scrap} eng=${game.data.engineLevel} drone=${game.data.droneLevel} rl=${out.result.redline ? 'Y' : '-'} chips=${game.data.chips.length}` +
          `${out.firstClear ? '  <<< CLEAR' : ''}${out.ending ? '  <<< ENDING' : ''}`,
      );
    }
    if (ps.launches > opt.stuckLimit) {
      stuckAt = st.id;
      break;
    }
  }
  const estSec = simSec * 1.4 + launches * 6 + purchases * 2.5 + clears * 12;
  return {
    ended: game.data.ended, launches, purchases, simSec, estMin: estSec / 60, perStage, stuckAt,
    finalScrap: game.data.scrap, totalEarned: game.data.totalScrap, chipsAt, redlineRate: redlines / Math.max(1, launches),
  };
}

export function printReport(r: BotReport): void {
  let cum = 0;
  for (const s of STAGES) {
    const p = r.perStage[s.id];
    if (!p) continue;
    cum += p.launches;
    console.log(`${s.id.padEnd(6)} launches=${String(p.launches).padStart(3)} cum=${String(cum).padStart(4)} avgSim=${(p.sec / p.launches).toFixed(1)}s bestCoreLeft=${(p.bestCoreLeft * 100).toFixed(0)}%`);
  }
  console.log(`ended=${r.ended} stuck=${r.stuckAt ?? '-'} launches=${r.launches} purchases=${r.purchases} est=${r.estMin.toFixed(1)}min earned=${r.totalEarned} left=${r.finalScrap} redline=${(r.redlineRate * 100).toFixed(0)}% chipsAt=${r.chipsAt.join(',')}`);
}
