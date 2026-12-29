import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  envDir: false,
  test: {
    restoreMocks: true,
    allowOnly: false,
    retry: 0,
    testTimeout: 15000,
    maxWorkers: 4,
    projects: [
      {
        extends: true,
        plugins: [
          cloudflareTest({
            config: false,
            remoteBindings: false,
            miniflare: {
              compatibilityDate: '2026-12-01',
              compatibilityFlags: ['nodejs_compat'],
              d1Databases: ['DB'],
              bindings: { MIGRATIONS: await readD1Migrations('drizzle') },
            },
          }),
        ],
        test: { name: 'workerd', include: ['tests/worker/*.test.ts'] },
      },

      {
        extends: true,
        test: { name: 'node', environment: 'node', include: ['tests/integration/**/*.test.ts'] },
      },
    ],
    coverage: {
      provider: 'v8',
      thresholds: { statements: 80, branches: 71, functions: 75, lines: 81 },
      include: ['apps/game/**/*.ts', 'modules/**/*.ts', 'apps/worker/worker.ts', 'apps/lan/server.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
    },
  },
});
