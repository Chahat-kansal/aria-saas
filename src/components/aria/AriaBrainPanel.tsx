'use client'
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { useMenuHidden } from '@/lib/canopy/in-window'
import { useRouter, usePathname } from 'next/navigation'
import { routeForInsight } from '@/lib/aria/insight-route'
import { stepPrompt } from '@/lib/aria/step-prompt'
import FabDodge from '@/components/ui/FabDodge'

interface Insight {
  id: string
  category: string
  priority: 'high' | 'medium' | 'low'
  title: string
  description: string
  estimated_impact: string
  status: string
  source?: string | null
  payload?: Record<string, unknown> | null
  created_at: string
}

const PRIORITY_COLOR: Record<string, string> = {
  high:   '#EF4444',
  medium: '#F59E0B',
  low:    '#7FB897',
}

export default function AriaBrainPanel({ businessId }: { businessId?: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const [open, setOpen]       = useState(false)
  const [acting, setActing]   = useState<string | null>(null)

  // SPEED-1 — this panel renders nothing on Ask Aria (see the early return below), so it does not
  // fetch there either; leaving Ask loads it.
  const onAsk = !!pathname?.startsWith('/dashboard/ask-aria')
  const menuHidden = useMenuHidden() // CANOPY-OS-1 — hidden in a window with the rest of the menu
  const read = useRead<{ insights?: Insight[] }>(onAsk || menuHidden ? null : '/api/aria/pending-insights', { what: 'Aria’s ideas', quiet: true }), loading = read.loading

  // APPROVE-FIX-1 (23 Dec, founder: "approve does nothing") — the answer is read, never assumed, and an approved
  // idea stays on screen with what happens next instead of silently vanishing.
  // M23 — the list itself is the server's, read again after each answer, so it agrees with Approvals and the dashboard.
  const [approvedRows, setApprovedRows] = useState<Record<string, Insight>>({})
  const insights: Insight[] = [...Object.values(approvedRows), ...(read.data?.insights ?? []).filter(x => !approvedRows[x.id])]
  const [problem, setProblem] = useState<string | null>(null)
  async function answer(id: string, kind: 'approve' | 'dismiss') {
    setActing(id); setProblem(null)
    const r = await saveFetch(`/api/aria/insights/${id}/${kind}`, { method: 'POST', inline: true })
    if (!r.ok) setProblem(r.status === 503 ? 'Your connection dropped, so nothing was saved. Try again.' : ((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Your answer was not saved. Try again.')
    else {
      const row = insights.find(x => x.id === id)
      if (kind === 'approve' && row) setApprovedRows(a => ({ ...a, [id]: { ...row, status: 'approved' } }))
      if (kind === 'dismiss') setApprovedRows(({ [id]: _gone, ...rest }) => rest)
      await read.reload()
    }
    setActing(null)
  }
  const approve = (id: string) => answer(id, 'approve')
  const dismiss = (id: string) => answer(id, 'dismiss')
  const startInAsk = (x: Insight) => {
    setOpen(false)
    router.push('/dashboard/ask-aria?q=' + encodeURIComponent(stepPrompt(null, x.title, x.description).slice(0, 900)))
  }

  const pendingCount = insights.filter(i => i.status === 'pending').length

  if (onAsk) return null

  return (
    <>
      {/* FIX-ROUND-4B — phone only: tucks this button aside whenever it would cover text or a control. */}
      <FabDodge />
      {/* Floating trigger */}
      <button
        onClick={() => setOpen(o => !o)}
        title="Aria Brain Insights"
        aria-label="Aria Brain Insights"
        // FIX-MOBILE-2 — `aria-fab-brain` lets globals.css stack it above the Talk button on phones; desktop unchanged.
        className="aria-fab-brain"
        style={{
          position: 'fixed', bottom: 180, right: 24, zIndex: 1200,
          width: 48, height: 48, borderRadius: '50%',
          background: 'var(--violet)', border: 'none',
          boxShadow: '0 4px 20px rgba(139,92,246,0.4)',
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 22,
        }}
      >
        🧠
        {pendingCount > 0 && (
          <span style={{
            position: 'absolute', top: 0, right: 0,
            width: 18, height: 18, borderRadius: '50%',
            background: '#DC2626', color: '#fff',
            fontSize: 10, fontWeight: 800,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            {pendingCount > 9 ? '9+' : pendingCount}
          </span>
        )}
      </button>

      {/* Drawer */}
      {open && (
        <div className="aria-brain-drawer" style={{
          position: 'fixed', bottom: 240, right: 24, zIndex: 1200,
          width: 360, maxHeight: '70vh',
          background: 'var(--bg-surface)', border: '1px solid var(--divider)',
          borderRadius: 16, boxShadow: '0 8px 40px rgba(0,0,0,0.3)',
          display: 'flex', flexDirection: 'column',
          fontFamily: "'Manrope',sans-serif",
        }}>
          {/* Header */}
          <div style={{
            padding: '16px 20px', borderBottom: '1px solid var(--divider)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-primary)' }}>Aria Brain</div>
              <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginTop: 1 }}>
                {loading ? 'Loading…' : `${pendingCount} pending insight${pendingCount !== 1 ? 's' : ''}`}
              </div>
            </div>
            <button
              onClick={() => setOpen(false)}
              style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', fontSize: 18, padding: 4 }}
            >×</button>
          </div>

          {problem && <p role="alert" style={{ margin: 0, padding: '8px 20px', fontSize: 12, color: '#F59E0B' }}>{problem}</p>}
          {/* Insights list */}
          <div style={{ overflowY: 'auto', flex: 1, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {loading ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: 13 }}>Loading…</div>
            ) : insights.length === 0 ? (
              <div style={{ padding: '32px 0', textAlign: 'center' }}>
                <div style={{ fontSize: 28, marginBottom: 8 }}>✨</div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>All caught up</div>
                <div style={{ fontSize: 12, color: 'var(--text-tertiary)', marginTop: 4 }}>No pending insights right now.</div>
              </div>
            ) : insights.map(insight => (
              <div key={insight.id} style={{
                background: 'var(--bg-elevated)', border: '1px solid var(--divider)',
                borderRadius: 12, padding: '14px 16px',
                borderLeft: `3px solid ${PRIORITY_COLOR[insight.priority] ?? '#7FB897'}`,
              }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 6 }}>
                  <span style={{
                    fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 99,
                    background: `${PRIORITY_COLOR[insight.priority]}20`,
                    color: PRIORITY_COLOR[insight.priority],
                    flexShrink: 0, marginTop: 1,
                  }}>
                    {insight.priority.toUpperCase()}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>{insight.title}</span>
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '0 0 8px', lineHeight: 1.5 }}>{insight.description}</p>
                {insight.estimated_impact && (
                  <p style={{ fontSize: 11, color: 'var(--text-tertiary)', margin: '0 0 10px' }}>
                    Impact: {insight.estimated_impact}
                  </p>
                )}
                {approvedRows[insight.id] ? (
                  <div role="status">
                    <p style={{ fontSize: 12, color: '#7FB897', fontWeight: 700, margin: '0 0 8px' }}>Approved ✓ <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>Nothing has changed in your business yet.</span></p>
                    <button onClick={() => startInAsk(insight)} style={{ width: '100%', minHeight: 40, padding: '8px 10px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                      Do it with Aria now
                    </button>
                  </div>
                ) : (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    onClick={() => { setOpen(false); router.push(routeForInsight(insight)) }}
                    style={{
                      flex: 1, padding: '6px 10px', borderRadius: 8,
                      border: '1px solid rgba(127,184,151,.4)', background: 'transparent',
                      color: '#7FB897',
                      fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                    }}
                  >
                    View
                  </button>
                  <button
                    onClick={() => approve(insight.id)}
                    disabled={acting === insight.id}
                    style={{
                      flex: 1, padding: '6px 10px', borderRadius: 8, border: 'none',
                      background: 'var(--violet)', color: '#fff',
                      fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                      opacity: acting === insight.id ? 0.6 : 1,
                    }}
                  >
                    {acting === insight.id ? '…' : 'Approve'}
                  </button>
                  <button
                    onClick={() => dismiss(insight.id)}
                    disabled={acting === insight.id}
                    style={{
                      flex: 1, padding: '6px 10px', borderRadius: 8,
                      border: '1px solid var(--divider)', background: 'transparent',
                      color: 'var(--text-secondary)',
                      fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                      opacity: acting === insight.id ? 0.6 : 1,
                    }}
                  >
                    Dismiss
                  </button>
                </div>
                )}
              </div>
            ))}
          </div>

          {/* Footer */}
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--divider)' }}>
            <a
              href="/pos/settings/aria-controls"
              style={{ fontSize: 11, color: 'var(--text-tertiary)', textDecoration: 'none' }}
            >
              ⚙️ Manage Aria tracking preferences
            </a>
          </div>
        </div>
      )}
    </>
  )
}