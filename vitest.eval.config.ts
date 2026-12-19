import { defineConfig } from 'vitest/config'
import path from 'path'

// BRAIN-SUBSTRATE-A P3 (BRAIN-2) — the Ask eval's own runner: `npm run eval:ask`.
//
// Collects ONLY `src/**/*.eval.ts`. The default config (vitest.config.ts) collects only `*.test.ts`,
// so the eval never runs in `npx vitest run` or the pre-push hook — it is run on purpose, like
// `npm run check:live`. Same setup file as the unit suite: provider keys are scrubbed, so the eval
// cannot spend money even if an environment supplies a key.
export default defineConfig({
  test: {
    include: ['src/**/*.eval.ts'],
    exclude: ['**/node_modules/**', 'e2e/**', 'tests/**', '**/*.spec.ts'],
    environment: 'node',
    // The report IS the output: print it whether the floor holds or not.
    silent: false,
    setupFiles: ['./vitest.setup.ts'],
  },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
})
