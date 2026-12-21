import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: process.env.NIGHTSHIELD_DOCKER_TEST === '1' ? [] : ['tests/docker.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['quickstart.ts', 'tools.ts', 'skills.ts', 'scripts/**/*.ts', 'docker/**/*.cjs'],
      reporter: ['text', 'lcov'],
    },
  },
});
