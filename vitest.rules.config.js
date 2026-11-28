import { defineConfig } from 'vitest/config'

// Security-rules tests. They need the Firestore emulator:
//   npm run test:rules   (starts the emulator, runs these tests, stops it)
export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.js'],
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
})
