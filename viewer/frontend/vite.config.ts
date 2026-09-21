import { defineConfig } from 'vite';
export default defineConfig({
  base: '/static/workbench/',
  build: { outDir: '../static/workbench', emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});
