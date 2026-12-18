import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// MODEL-1 (17 Dec 2026) — docs/aria/RUN-MODEL-1.md.
//
// Anthropic retired `claude-sonnet-4-5-20250929` on 30 Nov 2026. 78 files still named it, so every
// call to it returned 404 `not_found_error` for 17 days and nothing went red: tsc cannot know a
// string is a dead model id, and the callers that logged the failure were not being read.
//
// This test is the thing that goes red. A retired id may stay in the repo ONLY where it prices or
// labels HISTORY (old rows in aria_ai_calls still carry it). It may never again be the model a
// request is sent to.
//
// ⚠ When Anthropic retires another model: add its id to RETIRED, run this, and the failure list is
// the migration's file list. Lifecycle dates come from Anthropic's model-deprecations page.

const RETIRED = [
  'claude-sonnet-4-5-20250929', // retired 2026-11-30
  'claude-sonnet-4-20250514',   // retired 2026-06-15
  // MODEL-2 (19 Dec 2026) — deprecated 2026-11-23, retires 2027-01-22. Listed BEFORE its retirement
  // on purpose: every call site moved to claude-opus-5-5, and this keeps it from coming back as a
  // call target in the five weeks it still answers (a new call to it would 404 on 22 Jan).
  'claude-opus-4-5-20251101',
] as const

/** The only files allowed to mention a retired id, and why. */
const HISTORY_ONLY: Record<string, string> = {
  'src/lib/aria/cost.ts': 'price-table key — historical rows must still price',
  'src/lib/aria-cost-guard.ts': 'budget-guard price key — historical rows must still count',
  'src/lib/aria/answer-council.ts': 'alias lookup — an old id resolves instead of throwing',
  'src/lib/ai/gateway-truncation.test.ts': 'asserts that alias line exists',
  'src/lib/aria/slim-context.test.ts': 'min-cacheable-tokens table, kept beside its replacement',
  'src/lib/aria/cost-truth.test.ts': 'asserts the historical id still prices',
  'src/lib/ai/retired-models.test.ts': 'this file',
  'src/lib/ai/model-rules.ts': 'MODEL-2 legacy-id map — a stored Opus 4.5 id is RESOLVED to claude-opus-5-5, never sent',
  'src/lib/ai/model-rules.test.ts': 'asserts that legacy id resolves to its replacement',
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|mts|js|mjs)$/.test(name)) out.push(full)
  }
  return out
}

const root = process.cwd()
const files = walk(join(root, 'src')).map((f) => ({
  rel: relative(root, f).split(sep).join('/'),
  text: readFileSync(f, 'utf8'),
}))

describe('MODEL-1 — a retired model id is never a call target', () => {
  it('retired ids appear only in the history-only files', () => {
    const offenders = files
      .filter((f) => RETIRED.some((id) => f.text.includes(id)))
      .map((f) => f.rel)
      .filter((rel) => !(rel in HISTORY_ONLY))
    expect(offenders).toEqual([])
  })

  it('even a history-only file never sends a request to a retired id', () => {
    // `model: '<id>'` and `model_id: '<id>'` are how every call site and every ledger write in this
    // repo names the model it used. Neither shape may carry a retired id anywhere under src/.
    const shape = new RegExp(`\\bmodel(_id|Id)?\\s*[:=]\\s*['"\`](${RETIRED.join('|')})['"\`]`)
    const offenders = files.filter((f) => f.rel !== 'src/lib/ai/retired-models.test.ts' && shape.test(f.text)).map((f) => f.rel)
    expect(offenders).toEqual([])
  })

  it('the allowlist is not stale — every file on it still mentions a retired id', () => {
    // An allowlist that keeps entries for files that no longer need them is how the next
    // reintroduction hides. If a file is cleaned up, take it off the list.
    const stale = Object.keys(HISTORY_ONLY).filter((rel) => {
      const f = files.find((x) => x.rel === rel)
      return !f || !RETIRED.some((id) => f.text.includes(id))
    })
    expect(stale).toEqual([])
  })
})
