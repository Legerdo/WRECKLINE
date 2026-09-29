// 최종 요새 연속 공략 시뮬: 손상이 누적되는지, 몇 번 만에 심장이 무너지는지
import { stageById } from '../src/data/stages';
import { Sim } from '../src/sim/sim';
import type { TrainConfig } from '../src/sim/types';
import { regrowShell } from '../src/state/game';

const train: TrainConfig = {
  loco: (process.argv[2] as TrainConfig['loco']) ?? 'ironhorse',
  cars: [{ kind: 'tnt', level: 5 }, { kind: 'relay', level: 5 }, { kind: 'tesla', level: 5 }, { kind: 'tanker', level: 5 }, { kind: 'cryo', level: 5 }, { kind: 'rocket', level: 5 }, { kind: 'ballast', level: 5 }],
  chips: ['blastcore', 'turbo', 'fuse'], engineLevel: 10, redlineLevel: 3, recovery: 0.86,
};
const st = stageById('final');
let grid: { mat: number[]; hp: number[] } | undefined;
const regrow = !process.argv.includes('--noregrow');
for (let n = 1; n <= 20; n++) {
  let best: ReturnType<Sim['runToEnd']> | null = null;
  let bestE = 0;
  for (let e = 0; e < st.entries.length; e++) {
    const r = new Sim(st, { stageId: 'final', entry: e, train, seed: 100 + n, rareCell: -1, grid }).runToEnd();
    if (!best || r.coreLeft < best.coreLeft) {
      best = r;
      bestE = e;
    }
  }
  grid = { mat: best!.finalMat!, hp: best!.finalHp! };
  const grown = regrow && !best!.heartDestroyed ? regrowShell(st, grid, best!.coreLeft).length : 0;
  const left = grid.mat.filter((m) => m !== 0 && m !== 15).length;
  if (grown) console.log(`   regrown ${grown} cells`);
  console.log(`launch ${n}: e${bestE} heart=${(best!.coreLeft * 100).toFixed(0)}% destroyed=${best!.destroyed} cellsLeft=${left} sim=${(best!.ticks / 60).toFixed(1)}s rl=${best!.redline}`);
  if (best!.heartDestroyed) {
    console.log('HEART DESTROYED');
    break;
  }
}
