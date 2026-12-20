// FIX-HONESTY-1 — the one place the cash-flow page decides what its verdict line says.
//
// Live bug (phone audit, 20 Dec 2026): a business with no sales at all was told "Cash position is
// healthy across the next 30 days." Zero revenue minus a 68%-of-zero expense estimate is a flat
// line, and a flat line never produced a runway, so the fall-through branch called it healthy.
// GROUNDING-TEETH: with nothing to forecast from, the honest verdict is "not enough data yet".

export type CashVerdict =
  | { kind: 'no_data' }
  | { kind: 'loading' }
  | { kind: 'text'; tone: 'red' | 'amber' | 'green'; text: string }

export function cashVerdict(input: {
  salesCount: number | null
  runwayDays: number | null
  usingManualExpenses: boolean
  horizon: number
}): CashVerdict {
  const { salesCount, runwayDays, usingManualExpenses, horizon } = input
  if (salesCount === null) return { kind: 'loading' }
  if (salesCount === 0) return { kind: 'no_data' }
  if (runwayDays !== null && runwayDays < 30) {
    return { kind: 'text', tone: 'red', text: '⚠ At current burn rate, you may need to top up in ' + runwayDays + ' days.' }
  }
  if (runwayDays !== null && runwayDays < 90) {
    return { kind: 'text', tone: 'amber', text: 'Cash position tightens in ' + runwayDays + ' days — plan ahead.' }
  }
  return {
    kind: 'text',
    tone: 'green',
    text: usingManualExpenses
      ? 'On the costs you entered, projected cash stays positive across the next ' + horizon + ' days.'
      : 'On estimated costs (68% of revenue), projected cash stays positive across the next ' + horizon + ' days. Add your real costs under ⚙ Expenses to confirm.',
  }
}
