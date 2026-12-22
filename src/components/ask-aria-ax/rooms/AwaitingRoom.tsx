'use client'
import type { ReactNode } from 'react'
import ApprovalsList from '@/components/aria/ApprovalsList'
import { askAboutText } from '@/lib/aria/approvals-shared'
import type { AxContext } from '@/lib/aria/ax-context-types'

/**
 * The "Awaiting you" room.
 *
 * Real: it renders the pending rows of `aria_actions`, which held 55 pending decisions for Sip when
 * this was written and is written to daily. The tab badge is a live server-side COUNT of those rows.
 *
 * ⚠️ ONE .ax-room, AND ONLY ONE. This component owns the room's scroll container. The first version
 * was wrapped in a second `<div className="ax-room">` by its caller so the audit log could sit
 * beside it, and because `.ax-room` is `flex:1` + `overflow-y:auto` + padding, nesting two of them
 * produced two competing scroll areas — the content collapsed to a sliver with a dead white gap
 * below it, which is what the founder saw on screen. Extra content now comes in as `children`, so
 * there is exactly one container.
 *
 * Approving from here (GAPS-1) is still not a second approval path: ApprovalsList posts to the same two
 * routes the phone app and the Actions page already use, and those routes keep every gate.
 */

export interface AwaitingRoomProps {
  ctx: AxContext | null
  loading?: boolean
  unreadable?: boolean
  /** S8 PHASE 3 — the record a click came from, when there is one. */
  onPrompt: (prompt: string, noticeRef?: { id: string; source: 'aria_action' | 'deliverable' }) => void
  /** Rendered inside this room's single container — e.g. the audit log. */
  children?: ReactNode
}

export default function AwaitingRoom({ ctx, loading, unreadable, onPrompt, children }: AwaitingRoomProps) {
  if (loading) {
    return <div className="ax-room"><div className="ax-room-note">Reading what&apos;s waiting…</div></div>
  }

  if (unreadable || !ctx) {
    return (
      <div className="ax-room">
        <div className="ax-room-note warn">
          Your decisions couldn&apos;t be read just now, so this is showing nothing rather than
          guessing. That&apos;s a problem at our end, not an empty queue.
        </div>
        {children}
      </div>
    )
  }

  // GAPS-1 (K11) — both queues, with Approve and Not now, through the routes that already own them. The
  // older list below stays for a page whose context predates this, or when that count could not be read.
  if (ctx.approvalsTotal != null) {
    return (
      <div className="ax-room">
        <div className="ax-room-h">Awaiting you</div>
        <ApprovalsList light onAsk={a => onPrompt(askAboutText(a), a.queue === 'idea' ? { id: a.ids[0], source: 'aria_action' } : undefined)} />
        {children}
      </div>
    )
  }

  const shown = ctx.awaiting.length
  const total = ctx.awaitingTotal

  return (
    <div className="ax-room">
      <div className="ax-room-h">
        Awaiting you
        {total > 0 && <span>{total}</span>}
      </div>

      {total === 0 ? (
        <div className="ax-room-note">Nothing is waiting on you.</div>
      ) : (
        <>
          {/* Say plainly that this is a page, not the whole queue. Showing six of fifty-five
              without saying so is how a count turns into a wrong impression. */}
          {total > shown && (
            <div className="ax-room-note">
              Showing the {shown} most recent of {total}.
            </div>
          )}

          {ctx.awaiting.map(a => (
            <button
              className="nt"
              key={a.id}
              onClick={() => onPrompt(a.prompt,
                a.source === 'aria_action' ? { id: a.id, source: 'aria_action' } : undefined)}
            >
              <span className={a.tone === 'amber' ? 'p' : 'p c'} />
              <span>
                <span className="h">{a.title}</span>
                {a.subtitle && <span className="s">{a.subtitle}</span>}
              </span>
              <span className="arrow">→</span>
            </button>
          ))}
        </>
      )}

      {children}
    </div>
  )
}
