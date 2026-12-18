// Runs the root's database tests against the LEGACY engine (better-sqlite3 9.x) instead of the modern one (Phase 333).
// Usage (from the repo root, with the ROOT's vitest):  QUOT3_LEGACY_ENGINE=<folder of better-sqlite3 9.x built for THIS Node> npx vitest run --config legacy/vitest.engine.config.ts <db test files>
// Default folder: legacy/node_modules/better-sqlite3 (CI builds / fetches it). With no engine present the run stops with a clear message; nothing is skipped silently.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const engine = resolve(process.env.QUOT3_LEGACY_ENGINE ?? 'legacy/node_modules/better-sqlite3')
if (!existsSync(resolve(engine, 'build/Release/better_sqlite3.node'))) {
  throw new Error(`Legacy engine not found: ${engine}/build/Release/better_sqlite3.node (set QUOT3_LEGACY_ENGINE to a better-sqlite3 9.x folder built for this Node)`)
}

export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared'), 'better-sqlite3': engine } },
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.ts'],
    server: { deps: { inline: [/better-sqlite3/] } }
  }
})
