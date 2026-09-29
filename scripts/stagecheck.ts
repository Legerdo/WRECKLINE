// 구조물 ASCII 미리보기 + 떠 있는 셀 검사 + 대표 편성 시뮬레이션
// 사용: npx tsx scripts/stagecheck.ts [stageId] [--map]
import { STAGES } from '../src/data/stages';
import { M } from '../src/data/materials';
import { Sim, buildStageGrid } from '../src/sim/sim';
import type { TrainConfig } from '../src/sim/types';

const CH: Record<number, string> = {
  [M.EMPTY]: '.', [M.BRICK]: 'b', [M.CONCRETE]: 'C', [M.GLASS]: 'g', [M.WOOD]: 'w', [M.STEEL]: 'S',
  [M.CRATE]: 'c', [M.RARE]: '$', [M.FUEL]: 'F', [M.PIPE]: 'p', [M.TRANSFORMER]: 'T', [M.CABLE]: '~',
  [M.RUBBER]: 'R', [M.ICE]: 'i', [M.CORE]: '@', [M.FOUNDATION]: '#', [M.ARMOR]: 'A', [M.HEART]: 'H', [M.SPRING]: '^',
};

const args = process.argv.slice(2);
const only = args.find((a) => !a.startsWith('--'));
const showMap = args.includes('--map');

const loadouts: { name: string; t: TrainConfig }[] = [
  { name: 'start', t: { loco: 'ironhorse', cars: [{ kind: 'tnt', level: 1 }], chips: [], engineLevel: 0, redlineLevel: 0, recovery: 0.45 } },
  { name: 'mid', t: { loco: 'ironhorse', cars: [{ kind: 'tnt', level: 2 }, { kind: 'ballast', level: 2 }, { kind: 'magnet', level: 1 }], chips: [], engineLevel: 3, redlineLevel: 0, recovery: 0.55 } },
  { name: 'late', t: { loco: 'auger', cars: [{ kind: 'tnt', level: 4 }, { kind: 'relay', level: 3 }, { kind: 'tesla', level: 3 }, { kind: 'tanker', level: 3 }, { kind: 'ballast', level: 3 }, { kind: 'rocket', level: 3 }], chips: ['blastcore'], engineLevel: 8, redlineLevel: 2, recovery: 0.8 } },
];

for (const st of STAGES) {
  if (only && st.id !== only) continue;
  const g = buildStageGrid(st);
  // 떠 있는 셀 검사
  const W = st.W;
  const H = st.H;
  const seen = new Uint8Array(W * H);
  const q: number[] = [];
  for (let c = 0; c < W; c++) {
    const i = (H - 1) * W + c;
    if (g[i] !== M.EMPTY) {
      seen[i] = 1;
      q.push(i);
    }
  }
  for (let i = 0; i < W * H; i++) if (g[i] === M.FOUNDATION && !seen[i]) { seen[i] = 1; q.push(i); }
  while (q.length) {
    const cur = q.pop()!;
    const col = cur % W;
    const row = Math.floor(cur / W);
    const ns = [col > 0 ? cur - 1 : -1, col < W - 1 ? cur + 1 : -1, row > 0 ? cur - W : -1, row < H - 1 ? cur + W : -1];
    for (const n of ns) if (n >= 0 && !seen[n] && g[n] !== M.EMPTY) { seen[n] = 1; q.push(n); }
  }
  let floating = 0;
  for (let i = 0; i < W * H; i++) if (g[i] !== M.EMPTY && !seen[i]) floating++;
  let cells = 0;
  let cores = 0;
  for (let i = 0; i < W * H; i++) {
    if (g[i] !== M.EMPTY) cells++;
    if (g[i] === M.CORE || g[i] === M.HEART) cores++;
  }
  console.log(`\n=== ${st.id} ${st.name} (${W}x${H}) cells=${cells} core=${cores} floating=${floating} entries=${st.entries.join(',')}`);
  if (showMap) {
    for (let r = 0; r < H; r++) {
      let line = '';
      for (let c = 0; c < W; c++) {
        const i = r * W + c;
        line += g[i] !== M.EMPTY && !seen[i] ? '?' : CH[g[i]] ?? '?';
      }
      const yb = H - 1 - r;
      const mark = st.entries.includes(yb) ? ' <' : '';
      console.log(String(yb).padStart(2, ' ') + ' ' + line + mark);
    }
  }
  for (const lo of loadouts) {
    const parts: string[] = [];
    for (let e = 0; e < st.entries.length; e++) {
      const t0 = performance.now();
      const sim = new Sim(st, { stageId: st.id, entry: e, train: lo.t, seed: 1234, rareCell: -1 });
      const r = sim.runToEnd();
      const ms = performance.now() - t0;
      parts.push(`e${e}: ${(r.pct * 100).toFixed(0)}% ${r.coreDestroyed ? 'CORE' : '----'} $${r.scrap} rx${r.reactions} ${r.redline ? 'RL' : '  '} ${(r.ticks / 60).toFixed(1)}s ${ms.toFixed(0)}ms`);
    }
    console.log(`  ${lo.name.padEnd(6)} ${parts.join(' | ')}`);
  }
}
