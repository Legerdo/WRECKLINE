// 단일 실행 추적: npx tsx scripts/simdebug.ts <stageId> <entry> [loadout]
import { stageById } from '../src/data/stages';
import { Sim } from '../src/sim/sim';
import type { TrainConfig } from '../src/sim/types';

const [id = 'y1', e = '0', lo = 'start'] = process.argv.slice(2);
const trains: Record<string, TrainConfig> = {
  start: { loco: 'ironhorse', cars: [{ kind: 'tnt', level: 1 }], chips: [], engineLevel: 0, redlineLevel: 0, recovery: 0.45 },
  bump: { loco: 'ram', cars: [{ kind: 'bumper', level: 2 }, { kind: 'tnt', level: 2 }, { kind: 'rocket', level: 2 }], chips: [], engineLevel: 4, redlineLevel: 0, recovery: 0.5 },
  r1: { loco: 'ironhorse', cars: [{ kind: 'tnt', level: 3 }, { kind: 'ballast', level: 3 }, { kind: 'tanker', level: 2 }], chips: ['turbo'], engineLevel: 6, redlineLevel: 0, recovery: 0.6 },
  late: {
    loco: 'auger',
    cars: [{ kind: 'tnt', level: 5 }, { kind: 'relay', level: 5 }, { kind: 'tesla', level: 5 }, { kind: 'tanker', level: 5 }, { kind: 'cryo', level: 5 }, { kind: 'rocket', level: 5 }, { kind: 'ballast', level: 5 }],
    chips: ['blastcore', 'turbo', 'fuse'], engineLevel: 10, redlineLevel: 3, recovery: 0.86,
  },
};
const sim = new Sim(stageById(id), { stageId: id, entry: Number(e), train: trains[lo], seed: 7, rareCell: -1 });
const counts: Record<string, number> = {};
while (!sim.done) {
  sim.step();
  for (const ev of sim.events) {
    counts[ev.t] = (counts[ev.t] ?? 0) + 1;
    if (['firstContact', 'stop', 'bounce', 'redline', 'reignite', 'carTrigger', 'core', 'detach', 'spring', 'end'].includes(ev.t)) {
      console.log(sim.tick, JSON.stringify(ev));
    }
    if (ev.t === 'stop') {
      const poses = sim.cars.map((c) => {
        const p = sim.carPose(c);
        return `${c.kind}@(${p.cx.toFixed(1)},${p.cy.toFixed(1)})`;
      });
      console.log('   cars:', poses.join(' '), 'core%', (sim.coreRatio() * 100).toFixed(0));
    }
  }
  sim.events.length = 0;
  if (sim.tick % 120 === 0) {
    const L = sim.loco;
    console.log(`t=${sim.tick} phase=${sim.phase} loco x=${L.x.toFixed(2)} y=${L.y.toFixed(2)} vx=${L.vx.toFixed(2)} vy=${L.vy.toFixed(2)} stopped=${L.stopped} chunks=${sim.chunks.length} burning=${sim.burning.length} proj=${sim.projectiles.filter((p) => p.alive).length}`);
  }
}
console.log(counts);
console.log(sim.result());
