import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Each test file starts its own in-memory MongoDB; run files one at a time to keep it light.
    fileParallelism: false,
    testTimeout: 30_000,
    // The first run downloads a MongoDB binary for mongodb-memory-server.
    hookTimeout: 300_000,
  },
});
