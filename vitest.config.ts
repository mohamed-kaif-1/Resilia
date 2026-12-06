import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        'src/domain/eligibility.ts': {
          lines: 100,
          branches: 100,
        },
        'src/domain/reserve.ts': {
          lines: 100,
          branches: 100,
        },
        'src/domain/allocation.ts': {
          lines: 100,
          branches: 100,
        },
        'src/domain/verification.ts': {
          lines: 100,
          branches: 100,
        },
        'src/domain/procurement.ts': {
          lines: 100,
          branches: 100,
        },
      },
    },
  },
});
