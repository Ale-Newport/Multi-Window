import { defineConfig } from 'vitest/config';

// Relative base: the build works at a domain root and under /<repo>/ on GitHub Pages.
export default defineConfig({
  base: './',
  // Some tests simulate minutes of play: allow for a slow machine.
  test: { include: ['tests/unit/**/*.test.ts'], testTimeout: 30_000 },
  build: { target: 'es2022', sourcemap: true },
});
