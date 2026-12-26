import { defineConfig } from 'vite';

// Relative base so the static build works at a domain root or a sub-path (GitHub Pages).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1400,
  },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
});
