import { defineConfig } from 'vite';

export default defineConfig({
  // The hand worker (src/input/handWorker.ts) imports MediaPipe as an ES module.
  worker: { format: 'es' },
});
