import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Relative base so the built app works from any folder or sub-path.
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  build: {
    outDir: 'dist',
    // Keep the bundle self-contained: no CDN, no remote fonts.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
});
