import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'fs'
import path from 'path'

// FIX-MONEY-1 P7 (TS-DEFECT-1) — aria_autopilot_actions_status_check allows exactly these. A writer
// using anything else is rejected by Postgres (23514 — proven with a rolled-back insert on
// 20 Dec 2026), and callers here historically discarded that error, so the write vanished silently.
// This rail reads every source file and fails on a literal status outside the CHECK inside an
// .insert/.update/.upsert on aria_autopilot_actions. (A status held in a variable is not seen —
// the `DecisionStatus` type is the guard for those.)
// MUTATION CHECK: put status: 'completed' back in send-scheduled-campaigns → red.
const ALLOWED = new Set(['pending', 'approved', 'rejected', 'executed', 'dismissed', 'expired', 'superseded'])
const SRC = path.resolve(__dirname, '../..')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

describe('aria_autopilot_actions status rail', () => {
  it('no writer uses a status the CHECK constraint rejects', () => {
    const bad: string[] = []
    for (const file of walk(SRC)) {
      const s = readFileSync(file, 'utf8')
      if (!s.includes('aria_autopilot_actions')) continue
      const re = /from\(\s*'aria_autopilot_actions'\s*\)\s*\.(insert|update|upsert)\(/g
      let m: RegExpExecArray | null
      while ((m = re.exec(s))) {
        let seg = s.slice(m.index + m[0].length, m.index + m[0].length + 1500)
        const next = seg.indexOf('.from(')
        if (next > 0) seg = seg.slice(0, next)
        for (const st of seg.matchAll(/status:\s*'([a-z_]+)'/g)) {
          if (!ALLOWED.has(st[1])) bad.push(path.relative(SRC, file) + ' → ' + st[1])
        }
      }
    }
    expect(bad).toEqual([])
  })
})
