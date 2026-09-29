// 스테이지별 난이도 탐침: 도착 시점 전력(+추가 업그레이드)에서 코어 피해·과열 게이지 분포
// 사용: npx tsx scripts/probe.ts [stageId]   (REDLINE·코어 체력 무한으로 측정)
import { STAGES } from '../src/data/stages';
import type { CarKind, ChipKind, LocoKind } from '../src/data/trains';
import { RNG } from '../src/sim/rng';
import { Sim } from '../src/sim/sim';
import type { TrainConfig } from '../src/sim/types';
import { DRONE_RATES } from '../src/state/economy';

const only = process.argv.slice(2).find((a) => !a.startsWith('--'));
const chipsByStage: ChipKind[] = ['turbo', 'fuse', 'reverse'];

let cars: CarKind[] = ['tnt'];
let locos: LocoKind[] = ['ironhorse'];
let slots = 2;
let chipSlots = 1;
const rng = new RNG(5);

function perms(n: number): CarKind[][] {
  const out: CarKind[][] = [];
  const pref: CarKind[] = ['tnt', 'tanker', 'tesla', 'relay', 'ballast', 'rocket', 'cryo', 'bumper', 'magnet'];
  out.push(pref.filter((k) => cars.includes(k)).slice(0, n));
  for (let t = 0; t < 30; t++) {
    const pool = cars.slice();
    const pick: CarKind[] = [];
    while (pick.length < n && pool.length) pick.push(pool.splice(rng.int(pool.length), 1)[0]);
    out.push(pick);
  }
  return out;
}

const pct = (arr: number[], q: number) => {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
};

STAGES.forEach((st, k) => {
  if (!only || only === st.id) {
    const savedHp = st.coreHp;
    const savedRl = st.redline;
    st.coreHp = 1e6;
    st.redline = undefined;
    const row: string[] = [];
    for (const extra of [0, 3]) {
      const eng = Math.min(10, Math.round(k * 0.62) + extra);
      const lv = Math.min(5, 1 + Math.floor((k + extra) / 3));
      const dmgs: number[] = [];
      const gauges: number[] = [];
      let bestDesc = '';
      let bestD = -1;
      const nChips = Math.min(chipSlots, Math.floor(k / 2));
      for (const loco of locos) {
        for (const consist of perms(Math.min(slots, cars.length))) {
          const train: TrainConfig = {
            loco, cars: consist.map((c) => ({ kind: c, level: lv })), chips: chipsByStage.slice(0, nChips),
            engineLevel: eng, redlineLevel: 0, recovery: DRONE_RATES[Math.min(4, Math.floor(k / 3))],
          };
          for (let e = 0; e < st.entries.length; e++) {
            const r = new Sim(st, { stageId: st.id, entry: e, train, seed: 11 + e, rareCell: -1 }).runToEnd();
            const d = st.persistent ? (1 - r.coreLeft) * 16 * 2200 : (1 - r.coreLeft) * 1e6;
            dmgs.push(d);
            gauges.push(r.gauge);
            if (d > bestD) {
              bestD = d;
              bestDesc = `${loco[0]}${e}:${consist.map((c) => c.slice(0, 2)).join('')}`;
            }
          }
        }
      }
      row.push(`+${extra}(e${eng} L${lv}) dmg max=${bestD.toFixed(0).padStart(5)} p90=${pct(dmgs, 0.9).toFixed(0).padStart(5)} p50=${pct(dmgs, 0.5).toFixed(0).padStart(5)} | gauge p50=${pct(gauges, 0.5).toFixed(0)} p90=${pct(gauges, 0.9).toFixed(0)} ${bestDesc}`);
    }
    st.coreHp = savedHp;
    st.redline = savedRl;
    console.log(`${st.id.padEnd(5)} ${row.join('  ||  ')}`);
  }
  const fc = st.firstClear;
  for (const c of fc.unlockCars ?? []) if (!cars.includes(c)) cars.push(c);
  for (const l of fc.unlockLocos ?? []) if (!locos.includes(l)) locos.push(l);
  if (fc.carSlot) slots++;
  if (fc.chipSlot) chipSlots++;
});
