import { existsSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// Discover conventional filenames at dev startup/build without generating
// speculative 404s or bundling any model into the title screen.
const models = new URL('./public/models/', import.meta.url);
const files = existsSync(models) ? readdirSync(models).filter(name => /\.gl(b|tf)$/i.test(name)) : [];

export default defineConfig({
  base: './',
  define: { 'import.meta.env.MODEL_FILES': JSON.stringify(files) },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three';
        },
      },
    },
  },
});
