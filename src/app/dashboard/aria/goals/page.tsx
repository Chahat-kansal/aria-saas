'use client'
import GoalJobs from '@/components/aria/GoalJobs'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FORM_METRICS, GOAL_UNITS, metricLabel } from '@/lib/aria/goals/goals-shared'
import { formatBytes, fileIcon, type LibraryFileView } from '@/lib/aria/files/client'
import { SharePanel } from '@/components/aria/SharePanel'

/**
 * PARITY-FEAT-1 P4 (G1, G2, G5) — GOALS. A goal ("Christmas trading", "Cut waste 20%") groups chats
 * and files, and carries instructions Aria follows in every chat inside it. The target number is the
 * owner's own; Aria does not invent progress toward it.
 */
interface Goal {
  id: string; title: string; instructions: string | null
  target_metric: string | null; target_value: number | null; target_unit: string | null; baseline_value: number | null
  period_start: string | null; period_end: string | null; status: string; created_at: string
  chat_count?: number | null; file_count?: number | null
  /** OTHER-AI-45 P5 — progress measured from the ledger (or why it's unknown). */
  progress?: { line: string; value: number | null; share_of_target: number | null; gap: number | null; unknown_reason: string | null } | null
  /** V14 — last week beside the usual week, or why it cannot be measured. */
  week?: string | null
}
interface Detail { goal: Goal; chats: Array<{ id: string; title: string | null; last_message_at: string | null }>; files: LibraryFileView[] }

const UNIT_LABEL: Record<string, string> = { aud: 'dollars', pct: 'percent', count: 'a count' }
const input: React.CSSProperties = { border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-primary, #E8EDE7)', background: 'transparent', borderRadius: 8, padding: '8px 10px', fontSize: 13, width: '100%', minWidth: 0 }
const btn: React.CSSProperties = { fontSize: 12, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--divider, rgba(232,237,231,0.12))', color: 'var(--text-secondary, #A8B5A8)', background: 'transparent', cursor: 'pointer', whiteSpace: 'nowrap' }
const primary: React.CSSProperties = { ...btn, background: '#2D5240', color: '#9AD0B2', border: '1px solid rgba(127,184,151,0.3)' }

function fmtTarget(g: Goal): string | null {
  if (!g.target_metric || g.target_value == null) return null
  const v = g.target_unit === 'aud' ? '$' + (Number(g.target_value) || 0).toFixed(2) : g.target_unit === 'pct' ? g.target_value + '%' : String(g.target_value)
  return metricLabel(g.target_metric) + ': ' + v
}

function GoalForm({ initial, onSave, onCancel, saving }: { initial?: Partial<Goal>; onSave: (b: Record<string, unknown>) => void; onCancel: () => void; saving: boolean }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [instructions, setInstructions] = useState(initial?.instructions ?? '')
  const [metric, setMetric] = useState(initial?.target_metric ?? '')
  const [value, setValue] = useState(initial?.target_value != null ? String(initial.target_value) : '')
  const [unit, setUnit] = useState(initial?.target_unit ?? '')
  const [baseline, setBaseline] = useState(initial?.baseline_value != null ? String(initial.baseline_value) : '')
  const [start, setStart] = useState(initial?.period_start ?? '')
  const [end, setEnd] = useState(initial?.period_end ?? '')
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSave({ title, instructions, target_metric: metric || null, target_value: metric ? value : null, target_unit: metric ? (unit || null) : null, baseline_value: metric ? baseline : null, period_start: start || null, period_end: end || null }) }}>
      <input style={input} value={title} maxLength={120} onChange={e => setTitle(e.target.value)} placeholder="Goal name, e.g. Christmas trading" aria-label="Goal name" autoFocus />
      <textarea style={{ ...input, resize: 'vertical' }} rows={3} maxLength={8000} value={instructions} onChange={e => setInstructions(e.target.value)}
        placeholder="Instructions Aria follows in this goal's chats, e.g. Focus on hampers and gift cards; I close 25–26 Dec." aria-label="Instructions" />
      <div className="grid gap-2 m-stack" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr) minmax(0,1fr)' }}>
        <select style={input} value={metric} onChange={e => { setMetric(e.target.value); if (/_pct$/.test(e.target.value)) setUnit('pct') }} aria-label="What to track">
          <option value="">No target number</option>
          {FORM_METRICS.map(m => <option key={m} value={m}>{metricLabel(m)}</option>)}
        </select>
        <input style={input} inputMode="decimal" value={value} disabled={!metric} onChange={e => setValue(e.target.value)} placeholder="Target" aria-label="Target value" />
        <select style={input} value={unit} disabled={!metric} onChange={e => setUnit(e.target.value)} aria-label="Unit">
          <option value="">Unit…</option>
          {GOAL_UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
        </select>
      </div>
      <div className="grid gap-2 m-stack" style={{ gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr) minmax(0,1fr)' }}>
        <input style={input} inputMode="decimal" value={baseline} disabled={!metric} onChange={e => setBaseline(e.target.value)} placeholder="Starting point (optional)" aria-label="Starting point" />
        <input style={input} type="date" value={start} onChange={e => setStart(e.target.value)} aria-label="Start date" />
        <input style={input} type="date" value={end} onChange={e => setEnd(e.target.value)} aria-label="End date" />
      </div>
      <div className="flex gap-2 justify-end">
        <button type="button" style={btn} onClick={onCancel}>Cancel</button>
        <button type="submit" style={primary} disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Save goal'}</button>
      </div>
    </form>
  )
}

export default function AriaGoalsPage() {
  const [goals, setGoals] = useState<Goal[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [editing, setEditing] = useState(false)
  const [library, setLibrary] = useState<LibraryFileView[] | null>(null)

  const load = () => {
    setErr(null)
    fetch('/api/aria/goals')
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Your goals could not be read.'); return j })
      .then(j => setGoals(j.goals ?? []))
      .catch(e => { setErr((e as Error).message); setGoals(null) })
  }
  useEffect(load, [])

  const openGoal = (id: string) => {
    if (openId === id) { setOpenId(null); setDetail(null); return }
    setOpenId(id); setDetail(null); setEditing(false); setNote(null)
    fetch('/api/aria/goals/' + encodeURIComponent(id))
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'That goal could not be read.'); return j as Detail })
      .then(setDetail)
      .catch(e => setNote((e as Error).message))
  }

  const create = async (b: Record<string, unknown>) => {
    setSaving(true); setNote(null)
    try {
      const r = await fetch('/api/aria/goals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'The goal was not saved.')
      setCreating(false); load()
    } catch (e) { setNote((e as Error).message) } finally { setSaving(false) }
  }
  const patch = async (id: string, b: Record<string, unknown>, done?: string) => {
    setSaving(true); setNote(null)
    try {
      const r = await fetch('/api/aria/goals/' + encodeURIComponent(id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'Your change was not saved.')
      setDetail(d => (d ? { ...d, goal: j.goal } : d)); setEditing(false); load()
      if (done) setNote(done)
    } catch (e) { setNote((e as Error).message) } finally { setSaving(false) }
  }
  // OTHER-AI-45 P5 — goal → campaign draft (lands in Decisions; approving saves the plan, nothing sends).
  const draftCampaign = async (id: string) => {
    setSaving(true); setNote(null)
    try {
      const r = await fetch('/api/aria/goals/' + encodeURIComponent(id) + '/campaign-draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'The draft was not made.')
      setNote('Draft saved to Decisions for ' + (j.audience == null ? 'an unknown number of' : j.audience) + ' customer(s). Nothing was sent.')
    } catch (e) { setNote((e as Error).message) } finally { setSaving(false) }
  }
  const moveFile = async (fileId: string, goalId: string | null) => {
    setNote(null)
    try {
      const r = await fetch('/api/aria/files/' + encodeURIComponent(fileId), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ goal_id: goalId }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? 'The file was not moved.')
      if (openId) { const id = openId; setOpenId(null); openGoal(id) }
      load()
    } catch (e) { setNote((e as Error).message) }
  }
  const showLibrary = () => {
    fetch('/api/aria/files')
      .then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? 'Your files could not be read.'); return j })
      .then(j => setLibrary(j.files ?? []))
      .catch(e => setNote((e as Error).message))
  }

  return (
    <div className="p-6 m-pad max-w-4xl space-y-5" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      <header>
        <h1 className="text-2xl font-medium">Goals</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
          Group chats and files around something you&apos;re working on. Aria follows a goal&apos;s instructions in every chat inside it.
          Targets are yours. Progress toward sales, average-sale and new-customer targets is measured from your own records; anything Aria can&apos;t measure says unknown.
        </p>
        <div className="flex gap-3 mt-2 m-wrap text-xs">
          <Link href="/dashboard/ask-aria" style={{ color: '#7FB897' }}>← Ask Aria</Link>
          <Link href="/dashboard/aria/files" style={{ color: '#7FB897' }}>Your files</Link>
          <Link href="/dashboard/aria/memory" style={{ color: '#7FB897' }}>What Aria remembers</Link>
        </div>
      </header>

      {note && <p role="status" className="text-xs" style={{ color: 'var(--text-secondary)' }}>{note}</p>}

      {creating ? (
        <div className="rounded-xl p-4" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid rgba(127,184,151,0.25)' }}>
          <GoalForm onSave={b => void create(b)} onCancel={() => setCreating(false)} saving={saving} />
        </div>
      ) : (
        <button style={primary} onClick={() => setCreating(true)}>+ New goal</button>
      )}

      {err && (
        <div role="alert" className="rounded-xl p-4 text-sm flex gap-3 items-center m-wrap" style={{ background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.3)' }}>
          <span style={{ flex: 1, minWidth: 180 }}>{err}</span>
          <button onClick={load} style={primary}>Retry</button>
        </div>
      )}
      {!goals && !err && <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Loading…</p>}
      {goals && goals.length === 0 && !creating && (
        <div className="rounded-xl p-8 text-center text-sm" style={{ background: 'var(--bg-elevated, #1A2620)', color: 'var(--text-secondary, #A8B5A8)' }}>
          No goals yet. Try one for Christmas trading, a new menu, or cutting waste.
        </div>
      )}

      <ul className="space-y-2" style={{ listStyle: 'none', padding: 0 }}>
        {(goals ?? []).map(g => (
          <li key={g.id} className="rounded-xl" style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
            <button onClick={() => openGoal(g.id)} className="w-full text-left p-4" style={{ background: 'transparent', cursor: 'pointer', color: 'inherit' }} aria-expanded={openId === g.id}>
              <div className="flex items-baseline gap-2 m-wrap">
                <span className="text-sm font-medium" style={{ flex: 1, minWidth: 160, overflowWrap: 'anywhere' }}>🎯 {g.title}</span>
                {g.status !== 'active' && <span className="text-xs capitalize" style={{ color: 'var(--text-secondary)' }}>{g.status}</span>}
              </div>
              <div className="text-xs mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
                {[fmtTarget(g), g.period_end ? 'until ' + new Date(g.period_end + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : null,
                  g.chat_count == null ? 'chats: unknown' : g.chat_count + ' chat' + (g.chat_count === 1 ? '' : 's'),
                  g.file_count == null ? 'files: unknown' : g.file_count + ' file' + (g.file_count === 1 ? '' : 's')].filter(Boolean).join(' · ')}
              </div>
              {/* OTHER-AI-45 P5 — progress from your own sales; "unknown" with the reason when it can't be measured. */}
              {g.progress && (
                <div className="mt-2">
                  {g.progress.share_of_target != null && (
                    <div aria-hidden style={{ height: 6, borderRadius: 3, background: 'rgba(127,184,151,0.15)', overflow: 'hidden' }}>
                      <div style={{ width: Math.min(100, Math.round(g.progress.share_of_target * 100)) + '%', height: '100%', background: '#7FB897' }} />
                    </div>
                  )}
                  <p className="text-xs mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)', overflowWrap: 'anywhere' }}>{g.progress.line}</p>
                  {g.week && <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.5, color: 'var(--text-primary, #E8EDE7)', overflowWrap: 'anywhere' }}>{g.week}</p>}
                </div>
              )}
            </button>
            {openId === g.id && (
              <div className="px-4 pb-4 space-y-3">
                {!detail && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Loading…</p>}
                {detail && (editing ? (
                  <GoalForm initial={detail.goal} saving={saving} onCancel={() => setEditing(false)} onSave={b => void patch(g.id, b, 'Saved.')} />
                ) : (
                  <>
                    {detail.goal.instructions
                      ? <p className="text-sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{detail.goal.instructions}</p>
                      : <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>No instructions yet — add some so Aria knows how to help with this goal.</p>}
                    <div className="flex gap-2 m-wrap">
                      <Link href={'/dashboard/ask-aria?goal=' + encodeURIComponent(g.id)} style={{ ...primary, textDecoration: 'none' }}>New chat in this goal</Link>
                      <button style={btn} onClick={() => setEditing(true)}>Edit</button>
                      {/* OTHER-AI-45 P5 — a campaign DRAFT for the gap, as a proposal in Decisions. Nothing is sent. */}
                      {g.progress?.value != null && (g.progress.gap ?? 1) > 0 && ['revenue', 'avg_ticket', 'new_customers'].includes(String(g.target_metric)) && (
                        <button style={{ ...btn, minHeight: 44 }} disabled={saving} onClick={() => void draftCampaign(g.id)}>Draft a campaign for this goal</button>
                      )}
                      {/* PARITY-9 (G4, O6) — share this goal with the manager or partner: view-only link or a named invite. */}
                      {g.status !== 'archived' && <SharePanel kind="goal" id={g.id} />}
                      {g.status === 'active'
                        ? <button style={btn} disabled={saving} onClick={() => void patch(g.id, { status: 'paused' }, 'Paused.')}>Pause</button>
                        : g.status !== 'archived' && <button style={btn} disabled={saving} onClick={() => void patch(g.id, { status: 'active' }, 'Active again.')}>Resume</button>}
                      <button style={btn} disabled={saving} onClick={() => void patch(g.id, { status: 'achieved' }, 'Marked achieved.')}>Achieved</button>
                      <button style={btn} disabled={saving} onClick={() => { if (confirm('Archive this goal? Its chats and files stay; it leaves this list.')) void patch(g.id, { status: 'archived' }, 'Archived.') }}>Archive</button>
                    </div>
                    {g.status !== 'archived' && <GoalJobs goalId={g.id} />}
                    <div>
                      <div className="text-xs font-medium mb-1">Chats in this goal</div>
                      {detail.chats.length === 0
                        ? <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>None yet. Start one above, or choose this goal with 🎯 in any chat.</p>
                        : <ul style={{ listStyle: 'none', padding: 0 }}>{detail.chats.map(c => (
                            <li key={c.id} className="text-sm py-1"><Link href={'/dashboard/ask-aria?c=' + encodeURIComponent(c.id)} style={{ color: '#7FB897' }}>{c.title || 'Untitled chat'}</Link></li>
                          ))}</ul>}
                    </div>
                    <div>
                      <div className="text-xs font-medium mb-1">Files in this goal</div>
                      {detail.files.length === 0 && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>None yet.</p>}
                      <ul style={{ listStyle: 'none', padding: 0 }}>{detail.files.map(f => (
                        <li key={f.id} className="text-sm py-1 flex gap-2 items-center m-wrap">
                          <span aria-hidden>{fileIcon(f.mime_type, f.original_name)}</span>
                          <span style={{ flex: 1, minWidth: 120, overflowWrap: 'anywhere' }}>{f.original_name}</span>
                          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{formatBytes(f.size_bytes)}</span>
                          <button style={btn} onClick={() => void moveFile(f.id, null)}>Take out</button>
                        </li>
                      ))}</ul>
                      {library === null
                        ? <button style={{ ...btn, marginTop: 6 }} onClick={showLibrary}>+ Add files from your library</button>
                        : <ul style={{ listStyle: 'none', padding: 0, marginTop: 6 }}>
                            {library.filter(f => f.goal_id !== g.id).length === 0 && <li className="text-xs" style={{ color: 'var(--text-secondary)' }}>No other files in your library.</li>}
                            {library.filter(f => f.goal_id !== g.id).map(f => (
                              <li key={f.id} className="text-sm py-1 flex gap-2 items-center m-wrap">
                                <span style={{ flex: 1, minWidth: 120, overflowWrap: 'anywhere' }}>{f.original_name}</span>
                                <button style={btn} onClick={() => { void moveFile(f.id, g.id); setLibrary(null) }}>Add</button>
                              </li>
                            ))}
                          </ul>}
                    </div>
                  </>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
