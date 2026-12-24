import { defineConfig } from 'vite';

// Relative base: the build works at a domain root and under /<repo>/ on GitHub Pages.
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
});
