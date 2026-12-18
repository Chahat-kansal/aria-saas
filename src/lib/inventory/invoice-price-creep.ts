// MB2 INVOICE-VS-DOCK — P2 PRICE CREEP AGAINST CONTRACT AND HISTORY. Pure.
//
// A billed unit price is checked against two references:
//   1. the contract price, when one is on file;
//   2. the trailing 90-day median of what this supplier was paid for this item (received PO
//      unit_cost — real data today; supplier bill lines join it once V6 lands).
//
// GROUNDING-TEETH: no contract price → that reference is 'unknown', not 0%. Fewer than
// MIN_HISTORY_POINTS prices in 90 days → the median is unknown, not "no creep".
//
// supplier_price_variances: plan says reuse its writer if it exists. It does NOT — grep finds no
// writer in src/ (supplier-negotiation-agent only reads it). A first writer is not added here: the
// owner card (P3) is the output. supplier_contracts has 0 rows and an undefined `terms` shape, so
// no reader of contract prices is invented — the caller passes contractPrice or null.

export const CREEP_BAND_PCT = 3
export const MIN_HISTORY_POINTS = 3
export const HISTORY_DAYS = 90

export interface CreepInput {
  unitPrice: number | null
  contractPrice: number | null
  /** Unit prices paid in the trailing window (dollars). Non-finite / non-positive values are ignored. */
  history: number[]
}

export interface CreepResult {
  flagged: boolean
  vsContractPct: number | null
  vsMedianPct: number | null
  median: number | null
  /** Which reference(s) tripped the flag. */
  basis: Array<'contract' | 'history'>
  reason: string
}

function round2(n: number): number { return Math.round(n * 100) / 100 }

export function median(values: number[]): number | null {
  const v = values.filter(x => Number.isFinite(x) && x > 0).sort((a, b) => a - b)
  if (v.length < MIN_HISTORY_POINTS) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

export function assessPriceCreep(input: CreepInput): CreepResult {
  const price = typeof input.unitPrice === 'number' && Number.isFinite(input.unitPrice) && input.unitPrice > 0 ? input.unitPrice : null
  const contract = typeof input.contractPrice === 'number' && Number.isFinite(input.contractPrice) && input.contractPrice > 0 ? input.contractPrice : null
  const med = median(input.history)
  const out: CreepResult = { flagged: false, vsContractPct: null, vsMedianPct: null, median: med, basis: [], reason: '' }

  if (price == null) {
    out.reason = 'Unit price not on the bill — creep unknown.'
    return out
  }
  if (contract != null) {
    out.vsContractPct = round2(((price - contract) / contract) * 100)
    if (out.vsContractPct > CREEP_BAND_PCT) out.basis.push('contract')
  }
  if (med != null) {
    out.vsMedianPct = round2(((price - med) / med) * 100)
    if (out.vsMedianPct > CREEP_BAND_PCT) out.basis.push('history')
  }
  out.flagged = out.basis.length > 0

  const parts: string[] = []
  parts.push(out.vsContractPct != null ? `${out.vsContractPct}% vs contract $${contract!.toFixed(2)}` : 'no contract price on file')
  parts.push(out.vsMedianPct != null ? `${out.vsMedianPct}% vs ${HISTORY_DAYS}-day median $${med!.toFixed(2)}` : `under ${MIN_HISTORY_POINTS} prices in ${HISTORY_DAYS} days`)
  out.reason = (out.flagged ? 'Price crept: ' : 'Within band: ') + parts.join('; ') + '.'
  return out
}
