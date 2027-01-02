'use client'
import { useCallback, useState } from 'react'
import ActionApprovalCard, { type ApprovalState } from '@/components/ask-aria-ax/ActionApprovalCard'
import { sendMessageRequest, type ActionProposal } from '@/lib/aria/action-approval'
import { stagedTap, rejectSettled, stagedShownState, type StagedTap, type StagedOutcome } from '@/lib/aria/staged-action'

/**
 * FIX-SWEEP-A PHASE 6 — the staged action, on the surfaces that used to drop it.
 *
 * `/api/aria/ask` stages a planned action (`result.action = { action: 'fork', planned, propose_only }`)
 * and waits for an approval on the SAME conversation. The default Ask surface shows it with
 * ActionApprovalCard (PARITY-2A P2). AriaFloatingPanel and POS Ask (`/pos/ask`) read only the text, so
 * the owner saw "Choose how to proceed:" with nothing to choose — the action was silently lost.
 *
 * This is the SAME card (reused, not re-drawn) with the SAME requests (lib/aria/action-approval.ts).
 * It decides nothing and NEVER auto-executes:
 *   · Approve   → the host sends `confirm` as an ordinary turn on this conversation (its own send),
 *                 so the server's pending-action lane and every gate behind it decide.
 *   · Save plan → the host sends `[ARIA_SAVE_PLAN]` (propose-only types; there is no Approve).
 *   · Reject    → POST /api/aria/ask/action { intent: 'cancel' } — the route that only clears.
 *   · Edit      → the host prefills its composer.
 *
 * The card's classes come from the Ask surface's stylesheet, which is route-scoped (it carries `*`
 * and `body` rules) and must not load on every dashboard page. So the skin below is scoped under
 * `.aria-staged` and ships with the component.
 */

export interface StagedActionCardProps {
  proposal: ActionProposal
  conversationId: string | null
  /** False once a newer proposal arrived: the card keeps its record but loses its buttons. */
  active: boolean
  /** Send a turn on this conversation through the host's normal send path. */
  sendTurn: (message: string) => void
  /** Prefill the host's composer. */
  prefill: (text: string) => void
  disabled?: boolean
}

export default function StagedActionCard({ proposal, conversationId, active, sendTurn, prefill, disabled }: StagedActionCardProps) {
  const [state, setState] = useState<ApprovalState>('pending')
  const [note, setNote] = useState<string | null>(null)
  const shown = stagedShownState(state, active)

  // Every tap is decided by stagedTap() (lib/aria/staged-action.ts, unit-tested); this only applies it.
  const apply = useCallback((o: StagedOutcome) => {
    if (o.state) setState(o.state)
    setNote(o.note)
    if (o.prefill !== undefined) prefill(o.prefill)
    if (o.send !== undefined) sendTurn(o.send)
  }, [prefill, sendTurn])

  const tap = useCallback(async (t: StagedTap) => {
    // GAPS-1 (B3) — a drafted email or text: this tap sends it, carrying this card's fingerprint. A
    // conversation turn ("confirm") never does.
    if (t === 'approve' && proposal.planned.type === 'send_message' && conversationId && !disabled) {
      setState('working'); setNote(null)
      const send = sendMessageRequest(conversationId, proposal.planned)
      try {
        const res = await fetch(send.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(send.body) })
        const j = await res.json().catch(() => ({})) as { status?: string; response?: string; error?: string }
        const sent = res.ok && j.status === 'sent'
        setState(sent ? 'approved' : 'error'); setNote(sent ? (j.response ?? 'Sent.') : (j.error ?? 'It was not sent. Try again.'))
      } catch {
        setState('error'); setNote('I lost the connection, so I can’t tell whether it went. Check with them before sending again.')
      }
      return
    }
    const o = stagedTap(t, { conversationId, busy: disabled, planned: proposal.planned })
    apply(o)
    if (!o.request) return
    try {
      const res = await fetch(o.request.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o.request.body) })
      const j = await res.json().catch(() => null) as { status?: string } | null
      apply(rejectSettled(res.ok, j))
    } catch {
      apply(rejectSettled(false, null))
    }
  }, [apply, conversationId, disabled, proposal])

  return (
    <div className="aria-staged">
      <ActionApprovalCard
        proposal={proposal}
        state={shown}
        note={note}
        onApprove={() => void tap('approve')}
        onReject={() => void tap('reject')}
        onEdit={() => void tap('edit')}
        onSavePlan={() => void tap('save_plan')}
      />
      <style>{STAGED_CSS}</style>
    </div>
  )
}

const STAGED_CSS = `
.aria-staged{width:100%;text-align:left;font-family:var(--font-body, Inter), sans-serif}
.aria-staged .prop{border:1.5px solid #2D5240;border-radius:16px;margin:6px 0;background:#fff;color:#14231B;
  box-shadow:0 8px 22px rgba(45,82,64,.18);overflow:hidden;max-width:520px}
.aria-staged .ph{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid rgba(16,24,40,.06);font-size:12px}
.aria-staged .ph .d{width:18px;height:18px;border-radius:6px;background:#2D5240;display:grid;place-items:center;color:#fff;font-size:9px}
.aria-staged .ph b{font-weight:600;color:#2D5240}.aria-staged .ph em{font-style:normal;margin-left:auto;color:#5B6B62}
.aria-staged .pb{padding:10px 14px;font-size:13px;line-height:1.5}
.aria-staged .ord{margin:0 12px;border:1px solid rgba(16,24,40,.08);border-radius:12px;overflow:hidden}
.aria-staged .oh{background:#FFF4DB;padding:7px 12px;font-size:11px;font-weight:600;color:#8A5D07}
.aria-staged .li{display:flex;justify-content:space-between;gap:10px;padding:8px 12px;font-size:12.5px;border-bottom:1px solid rgba(16,24,40,.05)}
.aria-staged .li span:last-child{color:#4A5A51}
.aria-staged .pf{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 14px}
.aria-staged .go{background:#2D5240;color:#fff;border:none;border-radius:999px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer}
.aria-staged .gh{background:transparent;border:1px solid rgba(16,24,40,.14);border-radius:999px;padding:8px 14px;font-size:13px;color:#33433A;cursor:pointer}
.aria-staged button:disabled{opacity:.5;cursor:default}
.aria-staged .ax-approval-note{font-size:11.5px;color:#5B6B62}
.aria-staged .errline{color:#B42318}
`
