import { defineConfig } from 'vite';

// Phaser 번들이 크기 때문에 경고 한도를 올리고, 상대 경로 base로 어디서든 열 수 있게 한다.
export default defineConfig({
  base: './',
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0,
  },
});
