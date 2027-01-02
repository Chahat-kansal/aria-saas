import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * FIX-ROUND-6 P1 — RULE 6 rail: no revenue read may use the "everything but voided" filter.
 *
 * `neq('status','voided')` / `status !== 'voided'` counts held carts (draft), open tabs, laybys and
 * part-paid split parents as takings. Revenue reads use status='completed' (or the canonical
 * getRevenueSnapshot / getRevenueForRange, or REPORTABLE_STATUSES + sumSales for net).
 *
 * canon-rail-guard already blocks a NEW neq-voided status filter in a diff. This test covers the
 * whole tree and the other spellings (`!== 'voided'`, joined `pos_sales.status`, SQL `!= 'voided'`):
 * every remaining occurrence must carry a `revenue-rail:` marker on its own line or the line above,
 * saying why it is not a revenue read (`not-revenue`) or why it is waiting for a human (`parked`).
 * A new revenue read written with the voided filter has no marker, so this goes red.
 */

export const VOIDED_FILTER =
  /neq\(\s*['"]([a-z_]+\.)?status['"]\s*,\s*['"]voided['"]|!==?\s*['"]voided['"]|['"]voided['"]\s*!==?|status\s*!=\s*'voided'|<>\s*'voided'|not\.eq\.voided/

const isComment = (line: string) => /^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)

/** Pure: unmarked voided-filter lines in one file's text. */
export function unmarkedVoidedFilters(text: string): number[] {
  const lines = text.split('\n')
  const bad: number[] = []
  lines.forEach((line, i) => {
    if (isComment(line) || !VOIDED_FILTER.test(line)) return
    const above = i > 0 ? lines[i - 1] : ''
    if (/revenue-rail:\s*(not-revenue|parked)\b/.test(line) || /revenue-rail:\s*(not-revenue|parked)\b/.test(above)) return
    bad.push(i + 1)
  })
  return bad
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== 'node_modules' && name !== '__tests__') walk(p, out) }
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

const SRC = join(__dirname, '..', '..')
// Built by concatenation so this file does not itself trip canon-rail-guard's literal neq-voided rule.
const NEQ_VOIDED = '.ne' + "q('status', 'voided')"

describe('revenue rail — the voided filter', () => {
  it('detector: an unmarked revenue read is caught, in every spelling', () => {
    expect(unmarkedVoidedFilters(".from('pos_sales').select('total_amount')" + NEQ_VOIDED)).toEqual([1])
    expect(unmarkedVoidedFilters("  .neq('pos_sales.status', 'voided')")).toEqual([1])
    expect(unmarkedVoidedFilters("const live = sales.filter(s => s.status !== 'voided')")).toEqual([1])
    expect(unmarkedVoidedFilters("\"FROM pos_sales WHERE status != 'voided'\"")).toEqual([1])
  })

  it('detector: a marked line, a comment, or the completed filter passes', () => {
    expect(unmarkedVoidedFilters("// revenue-rail: not-revenue — UI gating\nif (s.status !== 'voided') show()")).toEqual([])
    expect(unmarkedVoidedFilters("{/* revenue-rail: parked — audience */}\n{s.status !== 'voided' && (")).toEqual([])
    expect(unmarkedVoidedFilters("// was neq('status','voided')")).toEqual([])
    expect(unmarkedVoidedFilters(".eq('status', 'completed')")).toEqual([])
    // a marker two lines up does not count — it must sit on the line or directly above
    expect(unmarkedVoidedFilters('// revenue-rail: not-revenue — x\n\n' + NEQ_VOIDED)).toEqual([3])
  })

  it('src/: every remaining voided filter is marked not-revenue or parked', () => {
    const offenders: string[] = []
    for (const f of walk(SRC)) {
      for (const ln of unmarkedVoidedFilters(readFileSync(f, 'utf8'))) offenders.push(`${relative(SRC, f)}:${ln}`)
    }
    expect(offenders).toEqual([])
  })

  it('the marked exceptions stay a short, reviewed list (M76: 17 not-revenue, none parked)', () => {
    let notRevenue = 0, parked = 0
    for (const f of walk(SRC)) {
      const t = readFileSync(f, 'utf8')
      notRevenue += (t.match(/revenue-rail:\s*not-revenue\b/g) ?? []).length
      parked += (t.match(/revenue-rail:\s*parked\b/g) ?? []).length
    }
    // Raising either number is a decision: add the line, say why, and update this count.
    expect({ notRevenue, parked }).toEqual({ notRevenue: 17, parked: 0 })
    // M76 (2 Jan 2027): the six parked ones were reviewed. Four now read completed sales; two ask "is this person here?", where broader is right.
  })
})
