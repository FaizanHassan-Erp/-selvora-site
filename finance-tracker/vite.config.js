import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build`         -> dist/ (deploy to Vercel / Netlify / GitHub Pages, installable PWA)
// `npm run build:single`  -> dist-single/index.html (one self-contained file, works from disk)
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    copyPublicDir: mode !== 'single',
    chunkSizeWarningLimit: 900,
  },
}));
