import { defineConfig } from 'vitest/config';

// Packages are resolved from source ("source" export condition), so tests never run against a stale build.
export default defineConfig({
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  test: {
    include: ['packages/*/{src,test}/**/*.test.ts', 'apps/client/src/**/*.test.ts'],
    environment: 'node',
  },
});
