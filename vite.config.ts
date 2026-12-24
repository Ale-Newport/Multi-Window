import { defineConfig } from 'vitest/config';

// Relative base: the build works at a domain root and under /<repo>/ on GitHub Pages.
export default defineConfig({
  base: './',
  test: { include: ['tests/unit/**/*.test.ts'] },
  build: { target: 'es2022', sourcemap: true },
});
