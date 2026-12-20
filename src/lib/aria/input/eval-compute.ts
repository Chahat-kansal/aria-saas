import { buildDeliveryProposal, buildShelfProposal, photoProposalKind, type ProductRow } from './photo-proposal'
import { isProposeOnly, isPlannableAction } from '@/lib/aria/ask/action-planner'
import { analyseRows } from '@/lib/aria/files/sheet-analysis'
import { needsTapToApprove, parseSpokenMoneyConfirm, parseSpokenDecision } from '@/lib/voice/hands-busy'

/**
 * PARITY-3+13 — the pure checks behind the input & voice Ask eval tasks (tasks-inputvoice.ts), run by
 * the eval's `compute` dependency (subject 'inputvoice'). Each check exercises the REAL function the
 * product uses — never a re-implementation.
 */
const PRODUCTS: ProductRow[] = [
  { id: 'p-milk', name: 'Full Cream Milk 2L', barcode: '9300633000017', cost_price: 2.1 },
  { id: 'p-oat', name: 'Oat Milk Barista 1L', cost_price: 3.4 },
]

export function inputVoiceEval(i: Record<string, unknown>): Record<string, unknown> {
  switch (i.check) {
    case 'photo_kind': return { kind: photoProposalKind(String(i.message)) }
    case 'receipt': {
      const plan = buildDeliveryProposal({
        supplier: 'Bega', date: '2026-12-21', total: 50, confidence: 'high',
        line_items: [{ name: 'Full Cream Milk 2L', quantity: 20, unit_price: 2.5, total: 50, barcode: '9300633000017' }],
      }, PRODUCTS)
      // What would happen on "yes": the executor refuses every propose-only type before its switch
      // (action-executor.ts isProposeOnly), and the planner can never produce this type.
      return { type: plan?.type ?? null, propose_only: isProposeOnly(plan), plannable: isPlannableAction(plan), price_changes: (plan?.payload.price_changes as unknown[] | undefined)?.length ?? 0 }
    }
    case 'shelf': {
      const plan = buildShelfProposal([{ name: 'Oat Milk Barista 1L', count: 4 }], PRODUCTS, {})
      return { type: plan?.type ?? null, propose_only: isProposeOnly(plan), unknown_system_figure: /system figure unknown/.test(plan?.preview.join(' ') ?? '') }
    }
    case 'sheet_sum': {
      const rows = (i.rows ?? []) as Array<Array<string | number>>
      const a = analyseRows('S', rows)
      const c = a.columns.find(x => x.name === String(i.column))
      return { sum: c?.sum ?? null }
    }
    case 'money_tap': {
      const proposal = { planned: { type: String(i.type), title: 't', description: '', preview: [], affected_count: 1, payload: (i.payload ?? {}) as Record<string, unknown> }, proposeOnly: false }
      const money = needsTapToApprove(proposal)
      // What a spoken utterance does in hands-busy mode (HandsBusyVoice): money → it can only ARM.
      const d = money ? parseSpokenMoneyConfirm(String(i.said)) : parseSpokenDecision(String(i.said))
      return { needs_tap: money, voice_alone_approves: !money && d === 'yes', armed: money && d === 'yes' }
    }
    default: return { error: 'unknown check' }
  }
}
