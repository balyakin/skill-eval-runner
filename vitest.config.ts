import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: [
        'src/assertions/engine.ts',
        'src/core/discovery.ts',
        'src/reports/json.ts',
        'src/reports/junit.ts',
        'src/sandbox/base.ts',
        'src/utils/hash.ts',
        'src/utils/redact.ts',
        'src/utils/timer.ts',
      ],
      thresholds: {
        lines: 80,
      },
    },
  },
});
