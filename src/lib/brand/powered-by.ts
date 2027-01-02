/**
 * M80-2 — "Powered by Aria" on receipts and customer pages. It is shown unless the shop's plan lets the owner hide it AND the owner has. The plan
 * is asked every time: a shop that moves to a smaller plan shows it again, and its choice is still there if it comes back. Any doubt: shown.
 */
import { getEntitlement } from '@/lib/billing/entitlement'
import { PLANS } from '@/lib/billing/plans'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'

export interface MarkDoc { hide: boolean }
export const normaliseMark = (raw: unknown): MarkDoc => ({ hide: (raw as Partial<MarkDoc> | null)?.hide === true })
export interface Mark { /** Is it on the page right now? */ shown: boolean; /** May this shop hide it? */ allowed: boolean; /** What the owner picked. */ hide: boolean }

export async function readMark(bid: string): Promise<Mark> {
  const [e, d] = await Promise.all([getEntitlement(bid), loadDoc(bid, 'brand_mark')])
  const allowed = e.status !== 'none' && e.status !== 'lapsed' && PLANS[e.plan_key]?.can_hide_mark === true, { hide } = normaliseMark(d.config)
  return { allowed, hide, shown: !(allowed && hide) }
}
/** For a receipt or a page a customer is waiting for: any trouble and it is shown, as it always was. */
export const showsMark = (bid: string): Promise<boolean> => readMark(bid).then(m => m.shown, e => { console.error('[powered-by]', (e as Error).message); return true })
export const saveMark = (bid: string, hide: boolean) => mutateDoc<MarkDoc>(bid, 'brand_mark', normaliseMark, () => ({ doc: { hide } }))
