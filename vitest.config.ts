import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // TRD 4.8: services >= 90%. Run with `npm run test:coverage`.
    coverage: {
      provider: 'v8',
      include: ['src/server/services/**'],
      reporter: ['text'],
      thresholds: { statements: 90, branches: 90, functions: 90, lines: 90 },
    },
  },
});
