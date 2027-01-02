'use client'
import { canUndoAction, CANNOT_UNDO } from '@/lib/undo/can-undo'
import { actionMoneyLines, type ActionProposal } from '@/lib/aria/action-approval'
import { changesBetween } from '@/lib/decisions/exact'
import { HoldToConfirm } from '@/components/motion/HoldToConfirm'

/**
 * PARITY-2A PHASE 2 — APPROVE / EDIT / REJECT, IN THE CONVERSATION (decision #12).
 *
 * The default surface previously DROPPED `result.action`: the planner staged an action server-side
 * and the owner saw only "Choose how to proceed:" with nothing to choose. This card is the classic
 * page's ActionPreviewCard + fork card, on this surface's own contract classes (.prop .ph .pb .ord
 * .li .tt .pf .go .gh .done), with NO new approval path — see lib/aria/action-approval.ts.
 *
 * It decides nothing. The surface owns the requests; the server owns every gate. Nothing runs
 * without the Approve tap, and a price or roster change (propose-only) has no Approve at all — the
 * same rule classic applies.
 */

export type ApprovalState = 'pending' | 'working' | 'approved' | 'rejected' | 'replaced' | 'error'

export interface ActionApprovalCardProps {
  proposal: ActionProposal
  state: ApprovalState
  note?: string | null
  onApprove: () => void
  onReject: () => void
  onEdit: () => void
  onSavePlan: () => void
}

export default function ActionApprovalCard({ proposal, state, note, onApprove, onReject, onEdit, onSavePlan }: ActionApprovalCardProps) {
  const { planned, proposeOnly } = proposal
  const money = actionMoneyLines(planned)
  const changes = proposal.was ? changesBetween({ title: proposal.was.title, ...proposal.was.payload }, { title: planned.title, ...planned.payload }) : []
  const open = state === 'pending' || state === 'error'
  const busy = state === 'working'
  const isMessage = planned.type === 'send_message'
  const head = state === 'approved' ? (isMessage ? 'Sent' : 'You approved this')
    : state === 'rejected' ? 'Not done — you said no'
    : state === 'replaced' ? 'Replaced by a newer proposal'
    : planned.title

  return (
    <div className="prop ax-approval" role="group" aria-label={'Proposed action: ' + planned.title}>
      <div className="ph">
        <span className="d">✦</span>
        <b>{head}</b>
        {planned.risk && open && <em>{planned.risk} risk</em>}
      </div>
      {planned.description && <div className="pb" style={isMessage ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } : undefined}>{planned.description}</div>}

      {/* S5-2 — asked again because it changed: what was pressed, beside what it says now. */}
      {changes.length > 0 && <div className="ord" aria-label="What changed">{changes.map(c => <div className="li" key={c.what}><span>{c.what}</span><span>was {c.was}, now <b>{c.now}</b></span></div>)}</div>}
      <div className="ord">
        <div className="oh">{open || busy ? (isMessage ? '⚑ Not sent — waiting for you' : '⚑ Nothing has run — waiting for you') : state === 'approved' ? (isMessage ? '✓ Sent' : '✓ Sent to Aria to carry out') : '✕ Nothing was changed'}</div>
        {planned.preview.map((line, i) => (
          <div className="li" key={'p' + i}><span>{line}</span><span /></div>
        ))}
        {money.map((m, i) => (
          <div className="li" key={'m' + i}><span>{m.label}</span><span><b>{m.value}</b></span></div>
        ))}
        {!isMessage && <div className="li">
          <span>{planned.affected_count} item{planned.affected_count === 1 ? '' : 's'} affected</span>
          <span>{canUndoAction(planned.type) ? 'Can be undone within 1 hour' : (planned.estimated_impact ?? '')}</span>
        </div>}
        {open && !proposeOnly && !canUndoAction(planned.type) && <div className="li"><span><b>{isMessage ? 'Once it is sent it cannot be taken back.' : CANNOT_UNDO}</b></span><span /></div>}
      </div>

      {(open || busy) && (
        <div className="pf">
          {proposeOnly ? (
            <button className="go" onClick={onSavePlan} disabled={busy}>Save as plan</button>
          ) : money.length > 0 ? (
            // MICRO-10 02 — a proposal that moves money asks for one more deliberate act: hold Approve (or
            // tap it twice). This is IN FRONT OF the existing path, never instead of it: the same onApprove,
            // the same server gate, and nothing runs until it fires.
            <HoldToConfirm className="go" onConfirm={onApprove} disabled={busy} armedLabel="Tap again to approve"
              hint="Hold Approve, or tap it twice — money moves only after this.">{busy ? 'Working…' : 'Approve'}</HoldToConfirm>
          ) : (
            <button className="go" onClick={onApprove} disabled={busy}>{busy ? (isMessage ? 'Sending…' : 'Working…') : isMessage ? 'Send' : 'Approve'}</button>
          )}
          <button className="gh" onClick={onEdit} disabled={busy}>Edit</button>
          <button className="gh" onClick={onReject} disabled={busy}>Reject</button>
        </div>
      )}
      {proposeOnly && (open || busy) && (
        <div className="pb ax-approval-note">{planned.type === 'receive_delivery' || planned.type === 'stock_count'
          ? 'Stock and supplier costs never change from a photo — this is saved as a plan for you to apply.'
          : 'Price and roster changes are saved for review — they are never run from chat.'}</div>
      )}
      {note && <div className={state === 'approved' ? 'pb' : 'pb errline'} role="status">{note}</div>}
    </div>
  )
}
