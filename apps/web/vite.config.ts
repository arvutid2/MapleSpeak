import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { localOcrSamplePlugin } from './dev/localOcrSamples.ts';
export default defineConfig({
  root: 'apps/web',
  cacheDir: process.env.API_PROXY ? '../../node_modules/.vite-e2e' : '../../node_modules/.vite',
  plugins: [
    react(),
    localOcrSamplePlugin(
      fileURLToPath(new URL('../..', import.meta.url)),
      Boolean(process.env.API_PROXY),
    ),
  ],
  worker: { format: 'es' },
  server: {
    host: process.env.MAPLE_LAN === '1' ? '0.0.0.0' : '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': process.env.API_PROXY ?? 'http://127.0.0.1:3001' },
  },
  build: { outDir: 'dist', sourcemap: false },
});
