import { defineConfig } from 'vitest/config'
import path from 'path'
// Not part of the normal test run: it loads every route in the app. See probe.ts.
export default defineConfig({
  root: path.resolve(__dirname, '../..'),
  test: { include: ['scripts/shop-wall/probe.ts'], environment: 'node', testTimeout: 3_600_000, hookTimeout: 600_000, fileParallelism: false, pool: 'forks', execArgv: ['--max-old-space-size=6000'] },
  resolve: { alias: { '@': path.resolve(__dirname, '../../src') } },
})
