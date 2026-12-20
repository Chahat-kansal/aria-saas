import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-HONESTY-1 — the phone audit (20 Dec 2026) found eight pages telling a business with NO data
 * that all was well: "Cash position is healthy", "LOW RISK", "🎉 No significant variance — your
 * stock levels are accurate", "All items have sufficient stock", "🎉 No significant profit leaks",
 * "✓ All clear", "Great retention! 🎉", "All customers visited within 60 days".
 *
 * ⚠️ WHAT THIS PROVES AND WHAT IT DOES NOT. This is a source rail: it reads the page files and fails
 * if one of those verdict phrases comes back in CODE (comments are stripped, because the fixes
 * quote the old copy to explain themselves). It does not render the pages. The branch logic that
 * decides "no data" vs "verdict" is behaviour-tested where it was extractable (cash-flow/verdict,
 * finance/honesty, lib/aria/health-inputs); the remaining pages' empty states are plain JSX.
 */
const root = join(__dirname, '..', '..', '..')
const code = (p: string) => readFileSync(join(root, p), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

const RAIL: Array<[string, RegExp[]]> = [
  ['src/app/dashboard/cash-flow/page.tsx', [/Cash position is healthy/]],
  ['src/app/dashboard/cash-flow/verdict.ts', [/healthy/i]],
  ['src/app/dashboard/variance/page.tsx', [/🎉/, /stock levels are accurate/i]],
  ['src/app/dashboard/reorder/page.tsx', [/All items have sufficient stock/]],
  ['src/app/dashboard/profit-leaks/page.tsx', [/🎉/, /No significant profit leaks detected/]],
  ['src/app/dashboard/intelligence/page.tsx', [/>All clear</]],
  ['src/app/dashboard/churn/page.tsx', [/Great retention/, /🎉/, /'Customers tracked'/]],
  ['src/app/dashboard/winback/page.tsx', [/All customers visited within/]],
  ['src/app/dashboard/finance/page.tsx', [/AI \/ external costs/, /pos_sales \(completed\)/, /WIRE-3 basis/]],
  ['src/components/dashboard/RetailDashboard.tsx', [/looks healthy today/, /All clear today/]],
  ['src/components/dashboard/ProWidgets.tsx', [/All clear/]],
  ['src/app/api/aria/variance/route.ts', [/All recorded sales match expected stock levels/]],
]

describe('FIX-HONESTY-1 · no "all good" verdict where there is nothing to judge', () => {
  for (const [file, banned] of RAIL) {
    it(file, () => {
      const src = code(file)
      const hits = banned.filter(re => re.test(src)).map(String)
      expect(hits, 'false all-clear copy is back in ' + file).toEqual([])
    })
  }

  it('MUTATION PROBE — the rail can go red', () => {
    const mutated = code('src/app/dashboard/churn/page.tsx') + "\n<p>No at-risk customers. Great retention! 🎉</p>"
    expect(/Great retention/.test(mutated)).toBe(true)
  })
})
