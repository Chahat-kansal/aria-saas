import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { provenanceTail } from './turn-persistence'

/**
 * ASK-QUALITY-2 P5 — "Ask again" / edit must SUPERSEDE on every lane, not only main.
 *
 * Found PARITY-2A: only main.ts passed `branchIntent` to upsertConversation, so a regenerate of a
 * council / general / inventory / planner answer APPENDED a second question+answer to the stored
 * thread. And main.ts saved a SECOND pair whenever a turn produced a download.
 */
const DIR = join(__dirname, '..', 'strategies')
/** `upsertConversation(` calls, comments stripped, each with the text up to its closing line. */
function calls(file: string): string[] {
  const src = readFileSync(join(DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const out: string[] = []
  let i = src.indexOf('upsertConversation(')
  while (i >= 0) {
    if (!/import|function\s+$/.test(src.slice(Math.max(0, i - 30), i))) out.push(src.slice(i, src.indexOf(')\n', i) + 1 || i + 400))
    i = src.indexOf('upsertConversation(', i + 1)
  }
  return out
}

describe('ASK-QUALITY-2 P5 · branch intent reaches every save', () => {
  it('provenanceTail carries the branch into the 9th argument', () => {
    const g = { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'x' } } as never
    expect(provenanceTail(g, { mode: 'regenerate' })[2]).toEqual({ mode: 'regenerate' })
    expect(provenanceTail(g)[2]).toBeUndefined() // omitted → append, as before
  })

  it('every lane save passes the turn\'s branchIntent (save-plan\'s UI sentinel is the one exemption)', () => {
    const files = readdirSync(DIR).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'save-plan.ts')
    const missing: string[] = []
    let n = 0
    for (const f of files) for (const c of calls(f)) { n++; if (!/branchIntent/.test(c)) missing.push(f + ': ' + c.slice(0, 120)) }
    expect(n).toBeGreaterThanOrEqual(20) // anti-vacuity: the scan really found the call sites
    expect(missing).toEqual([])
  })

  it('main.ts never saves the same turn twice (the downloads double-append)', () => {
    const main = calls('main.ts')
    expect(main.filter(c => /upsertConversation\(\s*bid,\s*userId,\s*savedConvId/.test(c))).toEqual([])
  })
})
