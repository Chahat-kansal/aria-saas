import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { loadSharedPage, SHARED_PAGE_METADATA, type SharedView } from '@/lib/sharing/view'
import { lockPreviewHtml } from '@/lib/artifacts/preview'
import { listShareComments } from '@/lib/sharing/comments'
import { CommentBox } from './CommentBox'

// PARITY-9 P1 (O1, O2, O5) — a shared chat, artifact or goal, view-only. No app chrome (this segment
// is outside every app layout and the floating Aria button's allow-list), never indexed, no referrer
// (the token is in this URL), and no cache: revoke takes effect on the very next request.

export const dynamic = 'force-dynamic'
export const revalidate = 0

export const metadata: Metadata = SHARED_PAGE_METADATA

const C = { bg: '#F7F5EF', card: '#FFFFFF', ink: '#101828', muted: '#475467', forest: '#2D5240', sage: '#7FB897', border: 'rgba(16,24,40,0.10)' }

const METRIC_LABEL: Record<string, string> = {
  revenue: 'Revenue', gross_profit_pct: 'Gross profit', waste_cost: 'Waste cost', labour_pct: 'Labour cost',
  avg_ticket: 'Average sale', covers: 'Covers', new_customers: 'New customers', custom: 'Target',
}

function fmtDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00+10:00' : iso)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Melbourne' })
}

function fmtTarget(v: Extract<SharedView, { kind: 'goal' }>): string | null {
  if (v.target_value == null || !v.target_unit) return null
  const n = Number(v.target_value)
  if (!Number.isFinite(n)) return null
  if (v.target_unit === 'aud') return '$' + n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (v.target_unit === 'pct') return n.toLocaleString('en-AU', { maximumFractionDigits: 1 }) + '%'
  return n.toLocaleString('en-AU')
}

export default async function SharedItemPage({ params }: { params: { token: string } }) {
  const { share, view } = await loadSharedPage(params.token, notFound)
  // P4 — comments exist on this page only for an invited COMMENTER (null for viewers and public links).
  const comments = await listShareComments(share)

  const kindLabel = view.kind === 'artifact' ? 'Document' : view.kind === 'conversation' ? 'Chat with Aria' : 'Goal'
  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: 'Inter, system-ui, sans-serif', color: C.ink }}>
      <header style={{ padding: '14px 16px', borderBottom: '1px solid ' + C.border, background: C.card, display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ color: C.forest, fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontWeight: 600, fontSize: 18 }}>Aria</span>
        <span style={{ color: C.muted, fontSize: 12 }}>· shared {kindLabel.toLowerCase()} · {comments ? 'you can comment' : 'view only'}</span>
      </header>
      <main style={{ maxWidth: 860, margin: '0 auto', padding: '20px 16px 48px' }}>
        <h1 style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 24, lineHeight: 1.25, margin: '0 0 4px', color: C.ink, overflowWrap: 'anywhere' }}>{view.title}</h1>
        <p style={{ color: C.muted, fontSize: 12, margin: '0 0 16px' }}>
          {view.kind === 'conversation' ? 'As it was on ' + fmtDate(view.as_of) : view.kind === 'artifact' ? fmtDate(view.created_at) + (view.version_no ? ' · version ' + view.version_no : '') : 'Status: ' + view.status}
          {' · link expires ' + fmtDate(share.expires_at)}
        </p>

        {view.kind === 'artifact' && (view.html ? (
          <iframe
            title={view.title}
            srcDoc={lockPreviewHtml(view.html, view.interactive)}
            sandbox={view.interactive ? 'allow-scripts' : ''}
            referrerPolicy="no-referrer"
            style={{ width: '100%', height: '75vh', minHeight: 480, border: '1px solid ' + C.border, borderRadius: 12, background: '#FBFAF6' }}
          />
        ) : (
          <p style={{ color: C.muted, fontSize: 14 }}>This document has no preview to show.</p>
        ))}

        {view.kind === 'conversation' && (
          view.messages.length === 0
            ? <p style={{ color: C.muted, fontSize: 14 }}>This chat has no messages to show.</p>
            : <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {view.messages.map((m, i) => (
                  <li key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', maxWidth: m.role === 'user' ? '85%' : '100%',
                    background: m.role === 'user' ? C.forest : C.card, color: m.role === 'user' ? '#fff' : C.ink,
                    border: m.role === 'user' ? 'none' : '1px solid ' + C.border, borderRadius: 14, padding: '10px 14px' }}>
                    <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 4 }}>{m.role === 'user' ? 'Owner' : 'Aria'}</div>
                    <div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text}</div>
                  </li>
                ))}
              </ol>
        )}

        {view.kind === 'goal' && (
          <section style={{ background: C.card, border: '1px solid ' + C.border, borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {fmtTarget(view) && <div style={{ fontSize: 15 }}><b>{METRIC_LABEL[view.target_metric ?? ''] ?? 'Target'}:</b> {fmtTarget(view)}</div>}
            {(view.period_start || view.period_end) && <div style={{ fontSize: 14, color: C.muted }}>{view.period_start ? fmtDate(view.period_start) : '…'} – {view.period_end ? fmtDate(view.period_end) : 'ongoing'}</div>}
            {view.instructions && <div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{view.instructions}</div>}
          </section>
        )}

        {comments && <CommentBox token={params.token} initial={comments} />}
      </main>
    </div>
  )
}
