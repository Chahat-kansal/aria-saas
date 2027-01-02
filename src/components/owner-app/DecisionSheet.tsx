'use client'
import { cannotUndoDecision, CANNOT_UNDO } from '@/lib/undo/can-undo'
import { useEffect, useRef, useState } from 'react'
import { INK, SUBTEXT, BORDER, FONT_MONO, DOMAIN_LABELS, formatDollars } from '@/app/owner/theme'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import { enqueueDecisionAction, needsConnection } from '@/lib/owner-app/offline-queue'
import { changesBetween, type Change } from '@/lib/decisions/exact'
import { StepUpSheet } from './StepUpSheet'
import { DecisionDraft } from './decision-draft-view'

interface Props {
  decision: OwnerDecision
  business_id: string
  onClose: () => void
  onResolved: (updated: OwnerDecision) => void
}

// OWNER-APP PH-1 — the bottom sheet the brief describes: payload.rows / payload.diff (before/
// after) / aria_reason, approve/decline, and the step-up sheet for money kinds before approve.
const seen = (d: OwnerDecision) => ({ title: d.title, detail: d.subtitle, amount: d.amount_cents == null ? null : formatDollars(d.amount_cents), ...d.payload })
export function DecisionSheet({ decision: opened, business_id, onClose, onResolved }: Props) {
  // S5-2 — it changed while this sheet was open: the sheet shows it as it is now, with the old beside the new, and asks again.
  const [now, setNow] = useState<{ decision: OwnerDecision; changes: Change[] } | null>(null)
  const decision = now?.decision ?? opened
  /** M11P2 — what the owner has just been told was done first; the next Approve goes ahead. */
  const even = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [kept, setKept] = useState<string | null>(null)
  const [showStepup, setShowStepup] = useState(false)
  // M186 — the kept answer has gone, so this sheet would be saying something that is no longer true.
  const shut = useRef(onClose); shut.current = onClose
  useEffect(() => { if (!kept) return; const gone = () => shut.current(); window.addEventListener('aria-owner-sent', gone); return () => window.removeEventListener('aria-owner-sent', gone) }, [kept])

  // AUTH-HARDEN-1 P5 — the "Was this you?" sign-in card gets a one-tap "Not me": every other
  // device is signed out at once, the card closes, and the owner lands on "change password".
  const isSignInAlert = decision.kind === 'security_new_sign_in'
  async function notMe() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/security/not-me', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision_id: decision.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setError('Could not sign the other devices out — open Account security and use Sign out everywhere.'); setBusy(false); return }
      window.location.href = typeof json.next === 'string' && json.next.startsWith('/') ? json.next : '/profile#password'
    } catch {
      setError('Network error — try again')
      setBusy(false)
    }
  }

  async function act(action: 'approve' | 'decline', stepup_token?: string) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/owner/decisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ business_id, id: decision.id, action, stepup_token, shown: decision.print, ...(even.current ? { even: even.current } : {}) }),
      })
      const json = await res.json()
      if (res.status === 428) { setShowStepup(true); setBusy(false); return }
      if (res.status === 409 && json.changed && json.decision) { setNow({ decision: json.decision, changes: changesBetween(seen(decision), seen(json.decision)) }); setError(json.error); setBusy(false); return }
      if (json.already && json.even) even.current = json.even
      if (!res.ok) { setError(json.error ?? 'Something went wrong'); setBusy(false); return }
      // STEAL-1 P2 — approved but not carried out: say so instead of closing as if it had been.
      if (json.reward_window_result?.ok === false) { setError(json.reward_window_result.message); setBusy(false); return }
      onResolved(json.decision)
    } catch {
      // M186 — no signal. What is safe to answer later is kept on this phone; the rest says why it cannot be.
      const online = needsConnection(decision, action)
      const ok = !online && await enqueueDecisionAction({ business_id, decision_id: decision.id, decision_title: decision.title ?? 'A decision', action, shown: decision.print }, online).catch(() => false)
      if (ok) window.dispatchEvent(new Event('aria-owner-kept'))
      if (ok) setKept(`${action === 'approve' ? 'Your yes' : 'Your no'} is kept on this phone and goes when you are back online.`)
      else setError(online ? 'No connection. This one has to be answered online, so nothing was sent.' : 'No connection, and this phone could not keep your answer. Nothing was sent.')
      setBusy(false)
    }
  }

  const rows = (decision.payload?.rows as Array<Record<string, unknown>> | undefined) ?? null
  const diff = decision.payload?.diff as { before?: string; after?: string } | undefined
  // MB2 P3 — a copyable draft (e.g. a supplier dispute note). Aria never sends it; the owner copies it.
  const draftText = typeof decision.payload?.draft_text === 'string' ? (decision.payload.draft_text as string) : null
  const draftLabel = typeof decision.payload?.draft_label === 'string' ? (decision.payload.draft_label as string) : 'Draft — copy it if you want to use it.'

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(10,10,10,0.4)' }} />
      <div style={{ position: 'relative', width: '100%', background: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, maxHeight: '85vh', overflowY: 'auto' }}>
        <div style={{ width: 36, height: 4, borderRadius: 999, background: BORDER, margin: '0 auto 16px' }} />

        <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: '0.06em', color: SUBTEXT, textTransform: 'uppercase' }}>
          {decision.domain ? DOMAIN_LABELS[decision.domain] : '—'}
        </div>
        <div style={{ fontWeight: 700, fontSize: 20, color: INK, marginTop: 4 }}>{decision.title}</div>
        {decision.subtitle && <div style={{ fontSize: 14, color: SUBTEXT, marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{decision.subtitle}</div>}
        {decision.amount_cents != null && (
          <div style={{ fontWeight: 700, fontSize: 28, color: INK, marginTop: 12, fontVariantNumeric: 'tabular-nums' }}>
            {formatDollars(decision.amount_cents)}
          </div>
        )}

        {rows && rows.length > 0 && (
          <div style={{ marginTop: 20, border: '1px solid ' + BORDER, borderRadius: 12, overflow: 'hidden' }}>
            {rows.map((r, i) => (
              <div key={i} style={{ padding: '10px 14px', fontSize: 13, color: INK, borderTop: i > 0 ? '1px solid ' + BORDER : undefined, display: 'flex', justifyContent: 'space-between' }}>
                <span>{Object.values(r)[0] as string}</span>
                <span style={{ color: SUBTEXT }}>{Object.values(r).slice(1).join(' · ')}</span>
              </div>
            ))}
          </div>
        )}

        {diff && (
          <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#f3f3f3', color: SUBTEXT }}>{diff.before}</span>
            <span style={{ color: SUBTEXT }}>→</span>
            <span style={{ padding: '4px 10px', borderRadius: 999, background: '#d9f54e', color: INK, fontWeight: 600 }}>{diff.after}</span>
          </div>
        )}

        {decision.aria_reason && (
          <div style={{ marginTop: 20, padding: 14, background: '#fafafa', borderRadius: 12, fontSize: 13, color: INK, lineHeight: 1.5 }}>
            <span style={{ fontWeight: 600 }}>Aria's reasoning: </span>{decision.aria_reason}
          </div>
        )}

        {draftText && <DecisionDraft text={draftText} label={draftLabel} />}

        {/* M99 — what the shop can show the bank, on one page to check and send. */}
        {decision.kind === 'card_dispute' && <a href={'/owner?to=dispute&id=' + decision.id} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, marginTop: 12, color: INK, fontSize: 15, fontWeight: 600 }}>Get the evidence together</a>}

        {kept && <div role="status" style={{ marginTop: 16, fontSize: 15, lineHeight: 1.5, color: INK }}>{kept} Change your mind? Tap the other one.</div>}
        {now && now.changes.length > 0 && <dl aria-label="What changed" style={{ margin: '16px 0 0', fontSize: 14, lineHeight: 1.5, color: INK }}>
          {now.changes.map(c => <div key={c.what} style={{ padding: '8px 0', borderTop: '1px solid ' + BORDER }}>
            <dt style={{ color: SUBTEXT }}>{c.what}</dt>
            <dd style={{ margin: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}><span>You saw: {c.was}</span><span style={{ fontWeight: 600 }}>Now: {c.now}</span></dd>
          </div>)}
        </dl>}
        {error && <div role="status" style={{ marginTop: 16, fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap', color: '#b91c1c' }}>{error}</div>}

        {isSignInAlert && (
          <button
            disabled={busy}
            onClick={notMe}
            style={{ width: '100%', marginTop: 24, padding: '14px 0', borderRadius: 999, border: 'none', background: '#b91c1c', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}
          >
            Not me — sign out every other device
          </button>
        )}

        {cannotUndoDecision(decision.kind) && <p style={{ margin: '20px 0 -8px', fontSize: 14, fontWeight: 600, color: INK }}>{CANNOT_UNDO}</p>}

        <div style={{ display: 'flex', gap: 10, marginTop: isSignInAlert ? 12 : 24 }}>
          <button
            disabled={busy}
            onClick={() => act('decline')}
            style={{ flex: 1, padding: '14px 0', borderRadius: 999, border: '1px solid ' + BORDER, background: '#fff', color: INK, fontWeight: 600, fontSize: 15, cursor: 'pointer' }}
          >
            Decline
          </button>
          <button
            disabled={busy}
            onClick={() => act('approve')}
            style={{ flex: 1, padding: '14px 0', borderRadius: 999, border: 'none', background: INK, color: '#fff', fontWeight: 600, fontSize: 15, cursor: 'pointer' }}
          >
            Approve
          </button>
        </div>
      </div>

      {showStepup && (
        <StepUpSheet
          reason={isSignInAlert ? 'Confirm it was you who signed in.' : undefined}
          onCancel={() => setShowStepup(false)}
          onVerified={(token) => { setShowStepup(false); act('approve', token) }}
        />
      )}
    </div>
  )
}
