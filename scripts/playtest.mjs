// 실제 브라우저(설치된 Chrome/Edge) 플레이테스트: 스크린샷·콘솔 오류·저장/새로고침 검사
// 사용: node scripts/playtest.mjs <scenario> [url]
//   scenario: first | run | portrait | reload | late
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const scenario = process.argv[2] ?? 'first';
const url = process.argv[3] ?? 'http://localhost:5173/';
const outDir = process.env.OUT ?? path.join(os.tmpdir(), 'wreck-shots');
fs.mkdirSync(outDir, { recursive: true });

const exe = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'] });
const vw = Number(process.env.VW ?? 1280);
const vh = Number(process.env.VH ?? 720);
const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

const shot = async (name) => {
  const p = path.join(outDir, `${scenario}-${name}.png`);
  await page.screenshot({ path: p });
  console.log('shot', p);
};
const state = () => page.evaluate(() => {
  const w = window.__wreck;
  if (!w) return null;
  const d = w.game.data;
  return { state: w.app.state, scrap: d.scrap, cleared: d.cleared.slice(), launches: d.stats.launches, current: d.current, mode: w.world.mode, tick: w.world.sim?.tick, fps: Math.round(w.world.game.loop.actualFps) };
});
const waitState = async (want, timeout = 60000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (s && want.includes(s.state)) return s;
    await page.waitForTimeout(200);
  }
  throw new Error('timeout waiting for ' + want);
};

await page.goto(url);
if (process.env.FRESH !== '0') {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
}
await page.waitForFunction(() => !!window.__wreck, null, { timeout: 30000 });
await page.waitForTimeout(800);

if (scenario === 'first' || scenario === 'run') {
  await shot('00-idle');
  const runs = Number(process.env.RUNS ?? 1);
  for (let r = 0; r < runs; r++) {
    await page.keyboard.press('Space');
    const times = r === 0 ? [250, 700, 1100, 1600, 2400, 3400] : [900, 2000];
    let last = 0;
    for (const t of times) {
      await page.waitForTimeout(t - last);
      last = t;
      await shot(`r${r}-t${t}`);
    }
    const s = await waitState(['result']);
    await page.waitForTimeout(500);
    await shot(`r${r}-result`);
    console.log('after run', r, JSON.stringify(s));
  }
}

if (scenario === 'late') {
  // 개발용 강제 해금 상태 주입 (정상 경제 검증 아님)
  const stage = process.env.STAGE ?? 's3';
  await page.evaluate(({ stage, loco }) => {
    const g = window.__wreck.game;
    const d = g.data;
    const all = ['tnt', 'ballast', 'magnet', 'tanker', 'rocket', 'tesla', 'relay', 'bumper', 'cryo'];
    d.cars = all.slice();
    for (const k of all) d.carLevels[k] = 4;
    d.locos = ['ironhorse', 'auger', 'ram'];
    d.loco = loco;
    d.slots = 7;
    d.chipSlots = 3;
    d.chips = ['turbo', 'fuse', 'blastcore', 'reverse', 'magcoil'];
    d.equipped = ['turbo', 'blastcore', 'fuse'];
    d.engineLevel = 9;
    d.droneLevel = 3;
    d.redlineLevel = 2;
    d.scope = true;
    const ids = ['y1', 'y2', 'y3', 'r1', 'r2', 'r3', 's1', 's2', 's3', 'u1', 'u2', 'u3', 'c1', 'c2', 'c3'];
    d.cleared = stage === 'final' ? ids.slice() : ids.slice(0, Math.max(0, ids.indexOf(stage)));
    d.consist = ['tnt', 'relay', 'tesla', 'tanker', 'cryo', 'rocket', 'ballast'];
    d.stats.launches = 20;
    d.tutorial = 3;
    g.setStage(stage);
    g.save();
  }, { stage, loco: process.env.LOCO ?? 'auger' });
  await page.reload();
  await page.waitForFunction(() => !!window.__wreck, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  if (process.env.ENTRY) await page.keyboard.press('Digit' + process.env.ENTRY);
  await page.waitForTimeout(300);
  await shot('00-idle');
  await page.keyboard.press('Space');
  let last = 0;
  const fpsLog = [];
  const times = (process.env.TIMES ?? '600,1200,2000,3000,4200,5600,7200').split(',').map(Number);
  for (const t of times) {
    await page.waitForTimeout(t - last);
    last = t;
    await shot(`t${t}`);
    const s = await state();
    fpsLog.push(s?.fps);
  }
  const s = await waitState(['result'], 90000);
  await page.waitForTimeout(500);
  await shot('result');
  console.log('fps samples', fpsLog.join(','));
  console.log('after', JSON.stringify(s));
}

if (scenario === 'portrait') {
  await page.keyboard.press('Space');
  await waitState(['result']);
  await page.waitForTimeout(400);
  await page.keyboard.press('KeyH');
  await page.waitForTimeout(300);
  await shot('00-highlights');
  await page.click('text=세로 9:16');
  let last = 0;
  for (const t of [400, 1300, 1900, 2600, 3600]) {
    await page.waitForTimeout(t - last);
    last = t;
    await shot(`t${t}`);
  }
  await page.waitForTimeout(4000);
  await shot('after');
}

if (scenario === 'flow') {
  // 정상 진행 흐름: 출발 → 다음 구조물 → 정비고 구매/편성 → 빨리 감기 → 노선도
  await page.keyboard.press('Space');
  await waitState(['result']);
  await page.waitForTimeout(700);
  await page.keyboard.press('KeyN');
  await page.waitForTimeout(600);
  await shot('01-next-stage');
  await page.keyboard.press('KeyG');
  await page.waitForTimeout(400);
  await shot('02-depot');
  const bought = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.upg-row button.good')][0];
    if (!btn) return 'none';
    const label = btn.closest('.upg-row').querySelector('b').textContent;
    btn.click();
    return label;
  });
  console.log('bought', bought);
  await page.waitForTimeout(300);
  await shot('03-depot-after-buy');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  for (let r = 0; r < 3; r++) {
    await page.keyboard.press('Digit' + (r + 1));
    await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await page.waitForTimeout(1200);
    if (r === 0) await shot('04-y2-mid');
    await page.keyboard.press('KeyF');
    const s = await waitState(['result']);
    console.log('y2 run', r, JSON.stringify(s));
    await page.waitForTimeout(500);
  }
  await shot('05-y2-result');
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(400);
  await shot('06-map');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await shot('07-settings');
}

if (scenario === 'reload') {
  // 연출 도중 새로고침: 보상이 중복되거나 사라지지 않아야 한다
  const s0 = await state();
  await page.keyboard.press('Space');
  await page.waitForTimeout(1200);
  const s1 = await state();
  const committed = await page.evaluate(() => window.__wreck.game.data.scrap);
  await page.reload();
  await page.waitForFunction(() => !!window.__wreck, null, { timeout: 30000 });
  await page.waitForTimeout(600);
  const s2 = await state();
  console.log('before', JSON.stringify(s0));
  console.log('mid-run', JSON.stringify(s1), 'committed scrap', committed);
  console.log('after reload', JSON.stringify(s2));
  console.log(s2.scrap === committed && s2.launches === s0.launches + 1 ? 'RELOAD OK' : 'RELOAD MISMATCH');
  await shot('after-reload');
}

console.log('errors:', errors.length ? '\n' + errors.join('\n') : 'none');
await browser.close();
