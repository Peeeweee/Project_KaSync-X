/// <reference types="vitest" />
import { classicTrackingWorker } from './build/classicTrackingWorker.ts';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

// https://vite.dev/config/
export default defineConfig({
  plugins: [classicTrackingWorker(), tailwindcss(), react()],
  test: {
    pool: 'threads',
    maxWorkers: 4,
    // Keep transformed modules in the workspace: sandboxed child processes
    // can resolve Windows temporary directories to different locations.
    fsModuleCache: true,
    fsModuleCachePath: 'node_modules/.cache/vitest',
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/tests/setup.ts'],
  },
  optimizeDeps: {
    // Pre-bundle heavy deps so cold-start latency is eliminated on first dev load
    include: ['tone', '@mediapipe/tasks-vision'],
  },
  build: {
    target: 'es2022',
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          // MediaPipe WASM + JS loader in its own async chunk
          if (id.includes('@mediapipe/tasks-vision')) return 'mediapipe';
          // Tone.js in its own async chunk — large dep, rarely changes
          if (id.includes('/tone/') || id.includes('\\tone\\')) return 'tone';
          return undefined;
        },
      },
    },
  },
});
