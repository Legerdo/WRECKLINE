// 시뮬레이션 사건 → 연출. 사건의 체급(작은 파손 < 일반 연쇄 < 시너지 < 대형 붕괴 < 최종 파괴)에 따라 강도를 나눈다.
import { M, MATERIALS } from '../data/materials';
import { CARS, LOCOS } from '../data/trains';
import { audio } from '../audio/audio';
import type { SimEvent } from '../sim/types';
import { P } from './palette';
import { PK } from './particles';
import { CELL } from './textures';
import type { WorldScene } from './world';

const CAR_COLOR: Record<string, number> = {
  tnt: P.red, ballast: P.silver, magnet: P.sky, tanker: P.orange, rocket: P.pale,
  tesla: P.cyan, relay: P.amber, bumper: P.pink, cryo: P.ice,
};

const BLAST_SIZE: Record<string, number> = {
  tnt: 1.2, fuel: 1, core: 2.5, shock: 0.6, rocket: 1, tanker: 1.2, overload: 1, meltdown: 3, bounce: 0.4, weight: 0.7,
};

let coreBannerShown = false;

export function handleEvent(w: WorldScene, ev: SimEvent): void {
  const ps = w.particles;
  const fx = w.fx;
  const dir = w.dir;
  const sim = w.sim;
  switch (ev.t) {
    case 'launch': {
      coreBannerShown = false;
      audio.chug(4);
      dir.shake(0.05);
      const lp = sim.locoPose();
      ps.burst(PK.SPARK, lp.rx * CELL, lp.ry * CELL + 6, 10, 70, P.yellow, { color2: P.orange, life: 0.3, dir: Math.PI, spread: 1 });
      break;
    }
    case 'depart': {
      const lp = sim.locoPose();
      ps.burst(PK.DUST, lp.rx * CELL, lp.ry * CELL + 6, 8, 30, P.sand, { life: 0.6, size: 2, dir: Math.PI, spread: 0.8, grav: -10 });
      break;
    }
    case 'firstContact': {
      const loco = LOCOS[sim.input.train.loco];
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      const pw = Math.min(1.6, ev.power / 900);
      w.stop(0.07 + 0.05 * pw);
      dir.shake(0.3 + 0.25 * pw);
      dir.impulse(sim.loco.face * (1 + pw), 0);
      dir.zoomPunch(0.035);
      dir.doFlash(0.22 + 0.1 * pw);
      audio.impact(0.6 + pw * 0.6);
      w.locoFlash = 0.06;
      w.jolt = [4];
      w.joltDelay = [0];
      sim.cars.forEach((_, k) => {
        w.jolt[k + 1] = 4 - Math.min(3, k * 0.4);
        w.joltDelay[k + 1] = 0.03 * (k + 1);
      });
      ps.burst(PK.SPARK, x, y, 26, 150, P.yellow, { color2: P.orange, life: 0.35, dir: 0, spread: 1.6 });
      ps.burst(PK.DUST, x, y + 4, 14, 60, P.sand, { life: 0.8, size: 3, dir: Math.PI, spread: 1.4, grav: -5 });
      if (loco.shock.r > 0) fx.ring(x, y, 4, loco.shock.r * CELL * 1.2, P.white, 0.3, 2);
      fx.label(x, y - 14, loco.kind === 'auger' ? '관통!' : loco.kind === 'ram' ? '파성추 강타!' : '충격파!', P.white, { key: 'contact' });
      w.attend(x, y, 2);
      break;
    }
    case 'destroy': {
      const def = MATERIALS[ev.m];
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      w.destroyThisFrame++;
      const heavy = w.destroyThisFrame > 40;
      const n = heavy ? 1 : ev.cause === 'train' ? 5 : 4;
      const dirA = ev.dx || ev.dy ? Math.atan2(ev.dy - 0.4, ev.dx) : -Math.PI / 2;
      const spread = ev.dx || ev.dy ? 1.3 : Math.PI * 2;
      const speed = ev.cause === 'train' ? 110 : ev.cause === 'blast' || ev.cause === 'meltdown' ? 130 : 70;
      const [c0, c1, c2] = def.debris;
      switch (def.sound) {
        case 'glass':
        case 'ice':
          ps.burst(PK.SHARD, x, y, n + 3, speed * 1.2, c0, { colors: [c0, c1, c1], life: 0.7, bounce: 0.5, dir: dirA, spread: spread + 0.4 });
          if (ev.m === M.ICE && !heavy) ps.burst(PK.DUST, x, y, 2, 14, P.frost, { life: 0.6, size: 2, grav: -6 });
          break;
        case 'wood':
        case 'crate':
          ps.burst(PK.DEBRIS, x, y, n + 1, speed, c0, { colors: [c0, c1, c2], life: 0.9, size: 2, dir: dirA, spread });
          break;
        case 'steel':
          ps.burst(PK.DEBRIS, x, y, n, speed * 0.8, c0, { colors: [c0, c2], life: 1, size: 2, dir: dirA, spread });
          if (!heavy) ps.burst(PK.SPARK, x, y, 4, 120, P.yellow, { color2: P.orange, life: 0.3 });
          break;
        case 'rubber':
          ps.burst(PK.DEBRIS, x, y, n, speed, c0, { colors: [c0, c1], life: 1.1, size: 2, bounce: 0.75, dir: dirA, spread });
          break;
        case 'electric':
          ps.burst(PK.ELEC, x, y, n + 2, 90, P.cyan, { color2: P.white, life: 0.3 });
          ps.burst(PK.DEBRIS, x, y, n - 1, speed, c0, { life: 0.8, size: 2 });
          break;
        case 'core':
          ps.burst(PK.ELEC, x, y, 14, 140, P.cyan, { color2: P.white, life: 0.6 });
          fx.ring(x, y, 2, 20, P.cyan, 0.4, 2);
          break;
        default:
          ps.burst(PK.DEBRIS, x, y, n, speed, c0, { colors: [c0, c1, c2], life: 0.9, size: 2, dir: dirA, spread });
          if (!heavy && (def.sound === 'concrete' || def.sound === 'brick')) ps.burst(PK.DUST, x, y, 2, 20, c1, { life: 0.7, size: 3, grav: -8 });
      }
      if (ev.cause === 'fire' && !heavy) ps.burst(PK.EMBER, x, y, 3, 40, P.amber, { color2: P.crimson, life: 0.5, dir: -Math.PI / 2, spread: 1.2 });
      if (ev.cause === 'shatter' && !heavy) ps.burst(PK.SPARK, x, y, 2, 50, P.white, { color2: P.ice, life: 0.25 });
      if (ev.m === M.RARE) {
        audio.rare();
        fx.label(x, y - 8, '희귀 화물!', P.yellow, { big: true, key: 'rare' });
        fx.ring(x, y, 2, 28, P.yellow, 0.6, 2);
        ps.burst(PK.SPARK, x, y, 30, 120, P.yellow, { color2: P.white, life: 0.8 });
        const chip = w.add.image(x, y, 'chip').setDepth(85).setScale(2);
        w.tweens.add({ targets: chip, y: y - 40, duration: 900, ease: 'Cubic.Out', onComplete: () => w.tweens.add({ targets: chip, alpha: 0, duration: 300, onComplete: () => chip.destroy() }) });
        w.stop(0.08);
      }
      audio.breakMat(def.sound, ev.cause === 'train');
      w.attend(x, y, 0.15);
      break;
    }
    case 'crack': {
      if (ev.i === -2 || ev.i === -3) {
        const heart = ev.i === -3;
        let sx = 0;
        let sy = 0;
        let n = 0;
        for (let i = 0; i < sim.N; i++)
          if (sim.mat[i] === (heart ? M.HEART : M.CORE)) {
            sx += (i % sim.W) + 0.5;
            sy += Math.floor(i / sim.W) + 0.5;
            n++;
          }
        if (n === 0) break;
        const x = (sx / n) * CELL;
        const y = (sy / n) * CELL;
        const pct = Math.round(ev.ratio * 100);
        fx.label(x, y - 10, `${heart ? '심장' : '코어'} ${pct}%`, heart ? P.hot : P.cyan, { key: 'corepct', gap: 0.2 });
        fx.ring(x, y, 3, 18, heart ? P.hot : P.cyan, 0.3, 1);
        ps.burst(PK.ELEC, x, y, 6, 80, heart ? P.hot : P.cyan, { color2: P.white, life: 0.3 });
        dir.shake(0.08);
        audio.zap(0.5);
        w.attend(x, y, 1.2);
      } else if (ev.i >= 0) {
        const x = ((ev.i % sim.W) + 0.5) * CELL;
        const y = (Math.floor(ev.i / sim.W) + 0.5) * CELL;
        ps.burst(PK.DEBRIS, x, y, 1, 40, MATERIALS[sim.mat[ev.i]]?.debris[2] ?? P.ink, { life: 0.5 });
      }
      break;
    }
    case 'blast': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      const size = BLAST_SIZE[ev.kind] ?? 1;
      const R = ev.r;
      switch (ev.kind) {
        case 'shock':
          fx.ring(x, y, 4, R * CELL, P.white, 0.28, 2);
          ps.burst(PK.DUST, x, y, 10, 70, P.sand, { life: 0.6, size: 3, grav: -6 });
          dir.shake(0.12);
          break;
        case 'bounce':
          fx.ring(x, y, 3, R * CELL, P.pink, 0.25, 2);
          ps.burst(PK.DEBRIS, x, y, 6, 90, P.magenta, { colors: [P.magenta, P.pink], life: 0.6, bounce: 0.8 });
          dir.shake(0.1);
          break;
        case 'overload':
          fx.blast(x, y, R * 0.8, 1, 0.35);
          fx.ring(x, y, 4, R * CELL * 1.3, P.cyan, 0.4, 2);
          ps.burst(PK.ELEC, x, y, 18, 150, P.cyan, { color2: P.white, life: 0.45 });
          fx.label(x, y - 12, '과부하!', P.cyan, { key: 'overload', gap: 0.4 });
          audio.overload();
          dir.shake(0.25);
          dir.doFlash(0.1, P.cyan);
          break;
        case 'weight':
          fx.ring(x, y, 3, R * CELL, P.silver, 0.3, 2);
          ps.burst(PK.DUST, x, y, 16, 80, P.silver, { life: 0.8, size: 3, grav: -4 });
          dir.shake(0.3);
          audio.impact(0.8);
          break;
        case 'meltdown':
          if (ev.r < 3) {
            fx.blast(x, y, 5, 1.5, 0.8);
          }
          fx.ring(x, y, Math.max(1, (ev.r - 1.6) * CELL), ev.r * CELL, P.white, 0.25, 2);
          dir.shake(0.18);
          break;
        case 'core':
          fx.blast(x, y, R * 1.2, 2, 0.7);
          fx.ring(x, y, 4, R * CELL * 2.2, P.cyan, 0.6, 3);
          ps.burst(PK.ELEC, x, y, 60, 220, P.cyan, { color2: P.white, life: 0.9 });
          ps.burst(PK.SMOKE, x, y, 20, 50, P.slate, { color2: P.navy, life: 1.6, size: 4, grav: -12 });
          break;
        default: {
          fx.blast(x, y, R, 1, 0.38 + size * 0.08);
          ps.burst(PK.FIRE, x, y, 14 * size, 110 * Math.sqrt(R / 3), P.orange, { color2: P.choco, life: 0.5, size: 2, grav: -40 });
          ps.burst(PK.SMOKE, x, y, 6 * size, 40, P.steel, { color2: P.navy, life: 1.4, size: 4, grav: -16 });
          ps.burst(PK.SPARK, x, y, 10, 160, P.yellow, { color2: P.orange, life: 0.4, grav: 200 });
          dir.shake(0.16 + 0.1 * size + (ev.depth > 3 ? 0.05 : 0));
          if (R >= 3.5) dir.doFlash(0.08);
          audio.explosion(size + (R > 4 ? 1 : 0));
          if (ev.kind === 'fuel') fx.label(x, y - 12, '유폭!', P.orange, { key: 'fuel', gap: 0.6 });
        }
      }
      w.attend(x, y, 1 + size);
      break;
    }
    case 'arc': {
      const pts = ev.pts.map((v) => v * CELL);
      fx.bolt(pts, P.cyan);
      const tx = pts[pts.length - 2];
      const ty = pts[pts.length - 1];
      ps.burst(PK.ELEC, tx, ty, 5, 80, P.cyan, { color2: P.white, life: 0.25 });
      audio.zap();
      w.attend(tx, ty, 0.6);
      break;
    }
    case 'surge':
      if (ev.cells.length > 1) fx.cells(ev.cells, sim.W, P.cyan, 0.28);
      break;
    case 'jet':
      if (ev.cells.length > 4) {
        fx.jet(ev.cells, sim.W);
        audio.whoosh();
        if (ev.cells.length > 30) {
          const last = ev.cells[ev.cells.length - 2];
          fx.label(((last % sim.W) + 0.5) * CELL, Math.floor(last / sim.W) * CELL, '폭압 질주!', P.amber, { key: 'jet', gap: 0.8 });
        }
      }
      break;
    case 'ignite':
      audio.ignite();
      fx.label(ev.x * CELL, ev.y * CELL - 8, '점화!', P.orange, { key: 'ignite', gap: 1.4 });
      ps.burst(PK.FIRE, ev.x * CELL, ev.y * CELL, 8, 50, P.orange, { color2: P.crimson, life: 0.4, size: 2, grav: -60 });
      break;
    case 'freeze': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      fx.ring(x, y, 3, ev.r * CELL, P.frost, 0.5, 2);
      fx.ring(x, y, 2, ev.r * CELL * 0.6, P.white, 0.35, 1);
      ps.burst(PK.SHARD, x, y, 22, 110, P.frost, { colors: [P.frost, P.white, P.ice], life: 0.7, grav: 60 });
      ps.burst(PK.DUST, x, y, 12, 50, P.frost, { life: 1, size: 3, grav: -4 });
      audio.freeze();
      fx.label(x, y - 12, '빙결!', P.ice, { key: 'freeze' });
      dir.doFlash(0.06, P.frost);
      w.attend(x, y, 1.2);
      break;
    }
    case 'bounce': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      fx.ring(x, y, 2, 16, P.pink, 0.25, 2);
      audio.boing();
      fx.label(x, y - 10, '튕김!', P.pink, { key: 'bounce', gap: 0.5 });
      dir.shake(0.12);
      w.attend(x, y, 0.8);
      break;
    }
    case 'spring': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      fx.ring(x, y, 2, 20, P.yellow, 0.3, 2);
      ps.burst(PK.SPARK, x, y, 10, 90, P.yellow, { color2: P.pink, life: 0.3, dir: -Math.PI / 2, spread: 1.2 });
      audio.boing(1.2);
      fx.label(x, y - 12, '반동!', P.yellow, { key: 'spring', gap: 0.5 });
      w.attend(x, y, 0.8);
      break;
    }
    case 'stop': {
      audio.brake();
      const lp = sim.locoPose();
      ps.burst(PK.SPARK, lp.fx * CELL - 8, lp.fy * CELL + 6, 8, 60, P.yellow, { color2: P.orange, life: 0.25, dir: Math.PI, spread: 0.8 });
      ps.burst(PK.DUST, ev.x * CELL, ev.y * CELL + 4, 8, 30, P.sand, { life: 0.7, size: 3, grav: -6 });
      break;
    }
    case 'carTrigger': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      const col = CAR_COLOR[ev.kind] ?? P.white;
      w.carFlash[ev.car] = 0.08;
      fx.ring(x, y, 2, 12, col, 0.22, 1);
      if (ev.kind === 'relay') {
        const src = ev.copied === 'loco' ? '기관차' : ev.copied ? CARS[ev.copied].short : '?';
        fx.label(x, y - 16, `연결: ${src} 재발동`, P.amber, { key: 'relay' + ev.car, gap: 0.3 });
        fx.line(x - 20, y - 4, x, y - 4, P.amber, 0.3);
      } else {
        fx.label(x, y - 16, `${CARS[ev.kind].short}!`, col, { key: 'car' + ev.car, gap: 0.3 });
      }
      w.attend(x, y, 1.5);
      break;
    }
    case 'detach': {
      const [x, y] = w.carCenter(ev.car);
      audio.whoosh();
      fx.label(x, y - 16, '로켓 분리!', P.pale, { key: 'detach' });
      ps.burst(PK.SPARK, x, y, 14, 90, P.yellow, { color2: P.orange, life: 0.35 });
      break;
    }
    case 'chunkFall': {
      if (ev.size >= 16) {
        const ch = sim.chunks.find((c) => c.id === ev.id);
        if (ch) {
          let sx = 0;
          let top = 1e9;
          for (let k = 0; k < ch.cols.length; k++) {
            sx += ch.cols[k];
            top = Math.min(top, ch.rows[k]);
          }
          fx.label((sx / ch.cols.length + 0.5) * CELL, top * CELL - 4, ev.size >= 60 ? '대붕괴!' : '붕괴!', P.pale, { key: 'fall', gap: 0.5, big: ev.size >= 60 });
        }
      }
      break;
    }
    case 'chunkLand': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      const e = Math.min(1.6, (ev.size * ev.speed) / 700);
      ps.burst(PK.DUST, x, y, 6 + ev.size * 0.4, 50 + e * 40, P.sand, { life: 0.9, size: 3, dir: -Math.PI / 2, spread: 2.6, grav: -4 });
      ps.burst(PK.DEBRIS, x, y, 3 + ev.size * 0.15, 90, P.steel, { colors: [P.steel, P.brown, P.silver], life: 0.8 });
      dir.shake(0.08 + 0.3 * e);
      if (ev.size >= 30 && ev.speed > 14) {
        w.stop(0.035);
        dir.doFlash(0.06);
        dir.impulse(0, 0.8);
      }
      audio.crumble(ev.size);
      w.attend(x, y, 0.5 + e);
      break;
    }
    case 'collect':
      w.fly(ev.x * CELL, ev.y * CELL, ev.car, ev.v);
      break;
    case 'pulse': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      fx.ring(x, y, 4, ev.r * CELL, P.sky, 0.45, 2);
      fx.ring(x, y, 2, ev.r * CELL * 0.6, P.cyan, 0.35, 1);
      fx.label(x, y - 16, '자력 회수!', P.sky, { key: 'pulse' });
      audio.zap(0.4);
      break;
    }
    case 'weightDrop':
      fx.label(ev.x * CELL, ev.y * CELL - 12, '쇠추 낙하!', P.silver, { key: 'weight', gap: 0.5 });
      audio.whoosh();
      break;
    case 'redline': {
      w.stop(0.1);
      w.slowmo(0.35, 0.7);
      dir.doFlash(0.45, P.hot);
      dir.shake(0.4);
      dir.redline(true);
      audio.redline();
      audio.intensity = 2;
      w.banner('REDLINE', P.hot);
      const lp = sim.locoPose();
      ps.burst(PK.EMBER, lp.fx * CELL, lp.fy * CELL, 40, 160, P.hot, { color2: P.amber, life: 0.7 });
      break;
    }
    case 'reignite': {
      audio.horn();
      audio.impact(0.7);
      const L = sim.loco;
      dir.impulse(Math.sign(L.vx) * 1.2, Math.sign(L.vy) * 0.6);
      fx.label(L.x * CELL, L.y * CELL - 16, '과출력 돌격!', P.hot, { key: 'reignite', big: true });
      break;
    }
    case 'core': {
      if (!coreBannerShown && sim.coreDestroyed) {
        coreBannerShown = true;
        const x = ev.x * CELL;
        const y = ev.y * CELL;
        w.stop(0.14);
        w.slowmo(0.4, 0.8);
        dir.doFlash(0.7);
        dir.shake(0.7);
        dir.zoomPunch(0.05);
        audio.coreBreak();
        if (!sim.heartDestroyed) w.banner('코어 파괴!', P.cyan);
        fx.ring(x, y, 4, 90, P.white, 0.6, 3);
        w.attend(x, y, 4);
      }
      break;
    }
    case 'meltdown': {
      const x = ev.x * CELL;
      const y = ev.y * CELL;
      w.stop(0.2);
      w.slowmo(0.3, 2.2);
      dir.doFlash(0.85);
      dir.shake(1);
      audio.meltdown();
      audio.intensity = 0;
      w.banner('모체 붕괴', P.hot);
      fx.ring(x, y, 4, 260, P.hot, 1.4, 4);
      fx.ring(x, y, 4, 180, P.white, 1, 2);
      ps.burst(PK.EMBER, x, y, 120, 260, P.hot, { color2: P.white, life: 1.4 });
      w.attend(x, y, 8);
      break;
    }
    case 'heart':
      ps.burst(PK.EMBER, ev.x * CELL, ev.y * CELL, 10, 120, P.hot, { color2: P.pink, life: 0.6 });
      break;
    case 'chain': {
      w.bumpChain(ev.n);
      if ([10, 25, 50, 100, 200, 400].includes(ev.n)) {
        dir.doFlash(0.05);
        audio.collect();
      }
      break;
    }
    case 'drones':
    case 'end':
      break;
  }
}
