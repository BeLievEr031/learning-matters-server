import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      include: ['src/modules/**', 'src/lib/**'],
      exclude: ['src/**/*.test.ts', 'src/db/seed.ts'],
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
    },
    projects: [
      {
        test: {
          name: 'unit',
          globals: true,
          environment: 'node',
          include: ['src/**/*.test.ts'],
          // Unit tests mock the database. Point the pool somewhere unreachable
          // so a missed mock fails instead of touching the database in .env.
          env: { DATABASE_URL: 'postgresql://no-test-db:no-test-db@127.0.0.1:1/no_test_database' },
        },
      },
      {
        test: {
          name: 'integration',
          globals: true,
          environment: 'node',
          include: ['tests/integration/**/*.test.ts'],
          globalSetup: ['tests/integration/global-setup.ts'],
          // All files share one test database and empty it between tests.
          fileParallelism: false,
          setupFiles: ['tests/integration/setup.ts'],
        },
      },
    ],
  },
});
