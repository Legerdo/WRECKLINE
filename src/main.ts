import './style.css';
import Phaser from 'phaser';
import { App } from './app';
import { OverlayScene, WorldScene } from './render/world';

async function boot(): Promise<void> {
  // 픽셀 글꼴이 준비된 뒤에 캔버스 텍스트를 만든다
  try {
    await Promise.all([document.fonts.load('12px Galmuri11'), document.fonts.load('bold 12px Galmuri11')]);
  } catch {
    /* 글꼴 실패 시 대체 글꼴 사용 */
  }
  const world = new WorldScene();
  world.onReady = () => {
    const app = new App(document.getElementById('ui')!, world);
    app.start();
  };
  new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: 640,
    height: 360,
    pixelArt: true,
    roundPixels: true,
    backgroundColor: '#0e0b1e',
    banner: false,
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    fps: { target: 60 },
    scene: [new OverlayScene(), world],
  });
}

void boot();
