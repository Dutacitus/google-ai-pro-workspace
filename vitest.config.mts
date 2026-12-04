import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: {
    jsx: { runtime: 'automatic' }
  },
  test: {
    include: ['packages/**/*.test.{ts,tsx}']
  }
});
