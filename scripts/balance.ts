// 정상 경제만으로 처음부터 엔딩까지 가는 봇 실행 보고서.
// 사용: npx tsx scripts/balance.ts [--human=0.35] [--seed=1] [--quiet]
import { printReport, runBot } from './botlib';

const args = process.argv.slice(2);
const get = (k: string, d: number) => {
  const a = args.find((x) => x.startsWith(`--${k}=`));
  return a ? Number(a.split('=')[1]) : d;
};
const quiet = args.includes('--quiet');
const seeds = get('seeds', 1);
for (let s = 0; s < seeds; s++) {
  const seed = get('seed', 1) + s;
  console.log(`\n##### seed ${seed}`);
  const r = runBot({
    human: get('human', 0.4), seed, maxLaunches: 600, stuckLimit: 80, oracle: args.includes('--oracle'),
    log: quiet ? undefined : (x) => console.log(x),
  });
  printReport(r);
}
