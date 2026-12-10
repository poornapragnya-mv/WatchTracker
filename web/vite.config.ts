import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Builds into ../public, which the Node server serves. During development
// (`npm run dev:web`) API calls are proxied to the server on port 3000.
export default defineConfig({
  plugins: [react()],
  build: { outDir: '../public', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3000', '/img': 'http://localhost:3000' } },
});
