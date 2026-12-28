import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Behind MaselCorp Games the page lives in a folder of the store's address (/deadwood/), not at its root.
const base = `/${process.env.VITE_BASE ?? ''}/`.replace(/\/{2,}/g, '/');
const server = process.env.DEADWOOD_SERVER ?? 'http://localhost:4100';

export default defineConfig({
  base,
  plugins: [react()],
  // Workspace packages are consumed from source in dev and build.
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/api': server, '/socket.io': { target: server, ws: true } },
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
});
