import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    reporters: ['default'],
    // Worker threads can stall on this Windows setup; forks are reliable.
    pool: 'forks',
    testTimeout: 30000,
  },
});
