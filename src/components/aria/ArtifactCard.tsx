'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { lockPreviewHtml } from '@/lib/artifacts/preview'
import DocPane, { type DocEdit } from './DocPane'
import { PageFrame } from './PageFrame'
import { SharePanel } from './SharePanel'
import { ToolAppFrame } from './ToolAppFrame'
import { LiveNumbersView } from './LiveNumbersView'
import { velocityTilt } from '@/components/motion/enhancers'
import { ProgressButton } from '@/components/motion/ProgressButton'

/**
 * BRAIN-8 P3 — the artifact card in Ask: live preview, honest status, version history, "Change this",
 * refresh with today's figures, restore an older version, and downloads in every format that version
 * actually has. Used beside (not instead of) the existing DeliverableToolbar, which keeps its email,
 * schedule, Save to Files and PDF actions (RULE 0).
 *
 * PREVIEW ISOLATION: see src/lib/artifacts/preview.ts (no scripts for documents; interactive pages run
 * in an opaque-origin iframe with a no-network CSP).
 */

type Version = {
  id: string; version_no: number; status: string; status_note: string | null; created_at: string
  created_by: string; edit_instruction: string | null; formats: string[]; current: boolean
  /** FILES-1 — files of any type, by name. */
  files?: string[]
}
type Artifact = {
  id: string; title: string; kind: string; status: string; status_note: string | null; stale: boolean; html: string | null
  /** PARITY-7/8 — the design (reel, board, live_numbers, tool_app…); older rows have none. */
  layout?: string | null; engine?: string | null
}

const FORMAT_LABEL: Record<string, string> = { pdf: 'PDF', docx: 'Word', pptx: 'PowerPoint', xlsx: 'Excel', csv: 'CSV', png: 'Image', html: 'Web page', mp4: 'Video (MP4)', gif: 'GIF' }
const FORMAT_ORDER = ['mp4', 'gif', 'pdf', 'docx', 'pptx', 'xlsx', 'csv', 'png', 'html']
/** PARITY-7 P1 — the sizes offered under a poster/sign/menu/reel (see src/lib/artifacts/types.ts ARTIFACT_SIZES). */
const SIZE_LINKS = [
  { key: 'ig_post', label: 'Instagram post', format: 'png' }, { key: 'ig_story', label: 'Story', format: 'png' },
  { key: 'ig_square', label: 'Square', format: 'png' }, { key: 'fb_post', label: 'Facebook', format: 'png' },
  { key: 'a4', label: 'A4 PDF', format: 'pdf' }, { key: 'a3', label: 'A3 PDF', format: 'pdf' },
  { key: 'a_frame', label: 'A-frame PDF', format: 'pdf' }, { key: 'table_talker', label: 'Table talker PDF', format: 'pdf' },
] as const
const STATUS_LABEL: Record<string, { text: string; tone: 'ok' | 'warn' | 'bad' | 'busy' }> = {
  ready: { text: 'Ready', tone: 'ok' }, partial: { text: 'Partly done', tone: 'warn' }, needs_input: { text: 'Needs your input', tone: 'warn' },
  unable: { text: "Couldn't be made", tone: 'bad' }, failed: { text: "Couldn't be made", tone: 'bad' }, generating: { text: 'Making it…', tone: 'busy' },
}

const C = {
  border: 'var(--ax-c-line,rgba(16,24,40,0.10))', ink: 'var(--ax-c-ink,#101828)', muted: 'var(--ax-c-muted,#475467)', forest: '#2D5240', sage: '#7FB897',
  warn: 'var(--ax-c-warn,#8A4B08)', bad: 'var(--ax-c-bad,#B42318)', chipOk: 'rgba(45,82,64,0.10)', chipWarn: 'rgba(138,75,8,0.10)', chipBad: 'rgba(180,35,24,0.08)',
}

export function ArtifactCard({ id, initialTitle }: { id: string; initialTitle?: string }) {
  const [a, setA] = useState<Artifact | null>(null)
  const [versions, setVersions] = useState<Version[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'' | 'edit' | 'refresh' | 'revert'>('')
  const [instruction, setInstruction] = useState('')
  const [msg, setMsg] = useState('')
  const [videoBusy, setVideoBusy] = useState(false)
  const [open, setOpen] = useState(false) // GAPS-1 (C1) — the full-screen / side pane
  const seen = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/aria/artifacts/' + encodeURIComponent(id), { cache: 'no-store' })
      if (!res.ok) { setErr(res.status === 404 ? 'This document is not available.' : 'Could not load this document.'); return null }
      const j = await res.json() as { artifact: Artifact; versions: Version[] }
      setA(j.artifact); setVersions(j.versions); setErr('')
      // SIM-1 — a tool changed from the chat has a card further up the thread: tell it there is a newer version.
      const v = j.versions[0]?.version_no ?? 0
      if (v > seen.current) { seen.current = v; window.dispatchEvent(new CustomEvent('aria:artifact-version', { detail: { id, v } })) }
      return j.artifact
    } catch { setErr('Could not load this document.'); return null }
  }, [id])

  useEffect(() => {
    let alive = true
    let tries = 0
    const tick = async () => {
      const got = await load()
      tries++
      // Poll while it is being made: every 3 s for the first minute, then every 8 s, up to ~6 minutes.
      if (alive && got && got.status === 'generating' && !got.stale && tries < 80) timer.current = setTimeout(tick, tries < 20 ? 3000 : 8000)
    }
    void tick()
    return () => { alive = false; if (timer.current) clearTimeout(timer.current) }
  }, [load])

  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<{ id: string; v: number }>).detail; if (d?.id === id && d.v > seen.current) void load() }
    window.addEventListener('aria:artifact-version', on)
    return () => window.removeEventListener('aria:artifact-version', on)
  }, [id, load])

  const current = versions.find(v => v.current) ?? versions[0] ?? null
  const shown = selected !== null ? versions.find(v => v.version_no === selected) ?? current : current

  async function post(body: Record<string, unknown>, kind: 'edit' | 'refresh' | 'revert') {
    setBusy(kind); setMsg('')
    try {
      const res = await fetch('/api/aria/artifacts/' + encodeURIComponent(id) + '/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({})) as { status?: string; status_note?: string | null; version_no?: number; error?: string }
      if (!res.ok) { setMsg(j.error ?? 'That change did not go through.'); return false }
      if (j.status === 'failed') setMsg('That change could not be made: ' + (j.status_note ?? 'unknown reason') + ' Your previous version is unchanged.')
      // What was already missing from the file is on the card; it is not a problem with this change.
      else setMsg('Saved as version ' + j.version_no + '.' + (j.status_note && j.status_note !== a?.status_note ? ' ' + (a?.status_note && j.status_note.startsWith(a.status_note) ? j.status_note.slice(a.status_note.length).trim() : j.status_note) : ''))
      setSelected(null); setInstruction('')
      await load()
      // MICRO-10 06 — tell the progress button whether it worked.
      return j.status !== 'failed'
    } catch (e) { setMsg((e as Error).message); return false } finally { setBusy('') }
  }

  if (err && !a) return <div className="mt-3 text-xs" style={{ color: C.bad }}>{err}</div>
  const status = a ? (a.stale ? { text: "Didn't finish", tone: 'bad' as const } : STATUS_LABEL[a.status] ?? { text: a.status, tone: 'warn' as const }) : STATUS_LABEL.generating!
  const chipBg = status.tone === 'ok' ? C.chipOk : status.tone === 'bad' ? C.chipBad : C.chipWarn
  const chipFg = status.tone === 'ok' ? 'var(--ax-c-green,#2D5240)' : status.tone === 'bad' ? C.bad : status.tone === 'busy' ? 'var(--ax-c-green,#2D5240)' : C.warn
  const interactive = a?.kind === 'mini_app'
  const formats = (shown?.formats ?? []).slice().sort((x, y) => FORMAT_ORDER.indexOf(x) - FORMAT_ORDER.indexOf(y))
  const made = shown?.files ?? []
  const isOld = shown && current && shown.version_no !== current.version_no
  const btn = 'px-3 py-1.5 rounded-lg text-xs transition-colors disabled:opacity-40'
  const btnStyle = { background: 'var(--ax-c-panel,#FFFFFF)', color: C.ink, border: '1px solid ' + C.border }

  return (
    <div ref={velocityTilt} className="mt-3 rounded-2xl overflow-hidden" style={{ border: '1px solid ' + C.border, background: 'var(--ax-c-panel,#FFFFFF)' }} data-artifact-id={id}>
      <div className="flex items-center justify-between gap-3 px-4 py-3" style={{ borderBottom: '1px solid ' + C.border }}>
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate" style={{ color: C.ink, fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic' }}>{a?.title ?? initialTitle ?? 'Your document'}</div>
          {shown && <div className="text-xs" style={{ color: C.muted }}>Version {shown.version_no}{versions.length > 1 ? ' of ' + versions.length : ''}{shown.edit_instruction ? ' · ' + shown.edit_instruction.slice(0, 60) : ''}</div>}
        </div>
        <span className="text-xs px-2 py-1 rounded-full whitespace-nowrap" style={{ background: chipBg, color: chipFg }}>{status.text}</span>
      </div>

      {a?.status === 'generating' && !a.stale && (
        <div className="px-4 py-6 text-sm" style={{ color: C.muted }}>{a.engine === 'workshop' || a.kind === 'other' ? 'Making the file, opening it again to check it, and checking every figure. This usually takes one to three minutes.' : 'Designing, checking every figure against your records, and reviewing the layout. This usually takes one to two minutes.'}</div>
      )}
      {a?.stale && <div className="px-4 py-4 text-sm" style={{ color: C.bad }}>This one didn&apos;t finish. Ask again and Aria will start it fresh.</div>}
      {a && a.status !== 'generating' && a.status_note && (
        <div className="px-4 py-2 text-xs" style={{ color: a.status === 'ready' ? C.muted : C.warn, background: a.status === 'ready' ? 'transparent' : 'rgba(138,75,8,0.05)' }}>{a.status_note}</div>
      )}

      {/* PARITY-7 P2 — a reel previews as its own animation (pure CSS, no script) at phone size. */}
      {a?.html && !isOld && a.layout === 'reel' && (
        <div className="flex justify-center py-3" style={{ background: 'var(--ax-c-soft,#F4F6F3)' }}>
          <div style={{ width: 324, height: 576, overflow: 'hidden', borderRadius: 18, boxShadow: '0 6px 24px rgba(16,24,40,.18)' }}>
            <iframe title={a.title} srcDoc={a.html} sandbox="" referrerPolicy="no-referrer" style={{ width: 1080, height: 1920, border: 'none', transform: 'scale(0.3)', transformOrigin: '0 0' }} />
          </div>
        </div>
      )}
      {/* PARITY-8 P5 — a mini-app runs here with its saved data (ToolAppFrame is its only way to save). */}
      {a?.html && !isOld && a.layout === 'tool_app' && a.status !== 'generating' && <ToolAppFrame appId={id} html={a.html} title={a.title} height={640} />}
      {a && !isOld && a.layout === 'live_numbers' && a.status !== 'generating' && <LiveNumbersView id={id} compact />}
      {/* PARITY-7 P3 / PARITY-8 P4 — a board is edited, and live numbers are re-read, on their own page. */}
      {a && !isOld && (a.layout === 'board' || a.layout === 'live_numbers' || a.layout === 'tool_app') && a.status !== 'generating' && (
        <div className="px-4 pt-3">
          <a href={(a.layout === 'board' ? '/dashboard/aria/boards/' : a.layout === 'live_numbers' ? '/dashboard/aria/live/' : '/dashboard/aria/mini-apps/') + encodeURIComponent(id)}
            className="inline-flex items-center px-4 rounded-xl text-sm font-semibold" style={{ minHeight: 44, background: C.forest, color: '#fff' }}>
            {a.layout === 'board' ? 'Open the board to edit' : a.layout === 'live_numbers' ? 'Open live numbers' : 'Open the tool full screen'}
          </a>
        </div>
      )}
      {/* FREE-DESIGN-1 — the whole page, in proportion; tapping it opens it. */}
      {a?.html && !isOld && !interactive && a.status !== 'generating' && !['reel', 'tool_app', 'live_numbers', 'board'].includes(a.layout ?? '') && (
        <div role="button" tabIndex={0} aria-label={'Open ' + a.title} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true) } }}>
          <PageFrame html={a.html} title={a.title} layout={a.layout} maxHeight={560} onTap={() => setOpen(true)} />
        </div>
      )}
      {a?.html && !isOld && a.layout !== 'reel' && a.layout !== 'tool_app' && a.layout !== 'live_numbers' && (interactive || a.layout === 'board' || a.status === 'generating') && (
        <iframe
          title={a.title}
          srcDoc={lockPreviewHtml(a.html, interactive)}
          sandbox={interactive ? 'allow-scripts' : ''}
          referrerPolicy="no-referrer"
          className="w-full block"
          style={{ height: interactive ? 520 : 600, border: 'none', background: '#FBFAF6' }}
        />
      )}
      {/* GAPS-1 (C1, C10, C11) — room to read it, and tap-to-change. Not for pages that run scripts. */}
      {a?.html && !isOld && !interactive && !['reel', 'tool_app', 'live_numbers', 'board'].includes(a.layout ?? '') && a.status !== 'generating' && (
        <div className="px-4 pt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setOpen(true)} className="px-4 rounded-xl text-sm font-semibold" style={{ minHeight: 44, background: C.forest, color: '#fff' }}>Open and edit</button>
          <button type="button" disabled={!!busy} onClick={() => void post({ instruction: 'Give it a completely new design. Keep what it says.' }, 'edit')} className="px-4 rounded-xl text-sm font-semibold disabled:opacity-40" style={{ ...btnStyle, minHeight: 44 }}>{busy === 'edit' ? 'Working…' : 'New look'}</button>
        </div>
      )}
      {open && a?.html && <DocPane title={a.title} html={a.html} layout={a.layout} picture={a.engine === 'workshop' && !/<h1|<p[ >]/i.test(a.html)} busy={busy === 'edit'} message={msg} onClose={() => setOpen(false)} onEdit={(e: DocEdit) => post({ ...e }, 'edit')} />}
      {isOld && <div className="px-4 py-4 text-xs" style={{ color: C.muted }}>Viewing an older version — download it below, or restore it as a new version.</div>}

      {a && a.status !== 'generating' && (
        <div className="px-4 py-3 flex flex-col gap-3" style={{ borderTop: '1px solid ' + C.border }}>
          {made.length > 0 && (
            <div className="flex flex-col gap-2">
              {made.map(f => (
                <a key={f} href={'/api/aria/artifacts/' + encodeURIComponent(id) + '/download?file=' + encodeURIComponent(f) + '&v=' + shown!.version_no} className="flex items-center gap-3 px-3 rounded-xl text-sm" style={{ ...btnStyle, minHeight: 48 }}>
                  <span className="text-xs font-semibold px-2 py-1 rounded-md" style={{ background: C.chipOk, color: 'var(--ax-c-green,#2D5240)' }}>{f.split('.').pop()!.toUpperCase()}</span>
                  <span className="flex-1 min-w-0 truncate">{f}</span>
                  <span className="text-xs" style={{ color: C.muted }}>Download</span>
                </a>
              ))}
            </div>
          )}
          {made.length === 0 && formats.length > 0 && (
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-xs" style={{ color: C.muted }}>Download</span>
              {formats.map(f => (
                <a key={f} className={btn} style={btnStyle} href={'/api/aria/artifacts/' + encodeURIComponent(id) + '/download?format=' + f + (shown ? '&v=' + shown.version_no : '') + (f === 'html' && a.layout === 'tool_app' ? '&dl=1' : '')} target="_blank" rel="noopener noreferrer">{FORMAT_LABEL[f] ?? f.toUpperCase()}</a>
              ))}
            </div>
          )}
          {/* PARITY-7 P1 (C6/D6) — one design, every print and social size (same figures, brand kit applied). */}
          {(a.kind === 'image' || a.kind === 'menu') && shown && made.length === 0 && (
            <div className="flex flex-wrap gap-2 items-center">
              <span className="text-xs" style={{ color: C.muted }}>Sizes</span>
              {SIZE_LINKS.map(sz => (
                <a key={sz.key} className={btn} style={{ ...btnStyle, minHeight: 36 }} href={'/api/aria/artifacts/' + encodeURIComponent(id) + '/sizes?size=' + sz.key + '&format=' + sz.format + '&v=' + shown.version_no} target="_blank" rel="noopener noreferrer">{sz.label}</a>
              ))}
            </div>
          )}
          {a.layout === 'reel' && shown && !formats.includes('mp4') && (
            <div className="flex flex-wrap gap-2 items-center">
              <button type="button" className={btn} style={{ background: C.forest, color: '#fff', border: 'none', minHeight: 44 }} disabled={videoBusy} onClick={async () => {
                setVideoBusy(true); setMsg('')
                try {
                  const res = await fetch('/api/aria/artifacts/' + encodeURIComponent(id) + '/video', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: shown.version_no }) })
                  const j = await res.json().catch(() => ({})) as { error?: string }
                  if (!res.ok) setMsg(j.error ?? 'The video could not be made.')
                  else { setMsg('Saved the video (MP4) and GIF to version ' + shown.version_no + '.'); await load() }
                } catch (e) { setMsg((e as Error).message) } finally { setVideoBusy(false) }
              }}>{videoBusy ? 'Making the video…' : 'Make the video (MP4 + GIF)'}</button>
              <span className="text-xs" style={{ color: C.muted }}>15 seconds, story size. You post it yourself — Aria never posts for you.</span>
            </div>
          )}
          {versions.length > 1 && (
            <div className="flex flex-wrap gap-2 items-center">
              <label className="text-xs" style={{ color: C.muted }} htmlFor={'av-' + id}>History</label>
              <select id={'av-' + id} className="text-xs px-2 py-1.5 rounded-lg" style={btnStyle} value={shown?.version_no ?? ''} onChange={e => setSelected(Number(e.target.value))}>
                {versions.map(v => <option key={v.id} value={v.version_no}>v{v.version_no} · {STATUS_LABEL[v.status]?.text ?? v.status} · {new Date(v.created_at).toLocaleString('en-AU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</option>)}
              </select>
              {isOld && shown && <button className={btn} style={btnStyle} disabled={!!busy} onClick={() => post({ action: 'revert', versionId: shown.id }, 'revert')}>{busy === 'revert' ? 'Restoring…' : 'Restore this version'}</button>}
            </div>
          )}
          <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (instruction.trim().length > 1) void post({ instruction: instruction.trim() }, 'edit') }}>
            <input value={instruction} onChange={e => setInstruction(e.target.value)} placeholder="Change this… e.g. “bigger headline, autumn colours”" aria-label="Describe a change"
              className="flex-1 px-3 py-2 rounded-lg text-xs outline-none" style={{ minWidth: 160, border: '1px solid ' + C.border, color: C.ink }} disabled={!!busy} />
            <button type="submit" className={btn} style={{ background: C.forest, color: '#fff', border: 'none' }} disabled={!!busy || instruction.trim().length < 2}>{busy === 'edit' ? 'Changing…' : 'Change'}</button>
            <ProgressButton className={btn} style={btnStyle} disabled={!!busy && busy !== 'refresh'} onRun={() => post({ action: 'refresh' }, 'refresh')} title="Same design, today's figures" workingLabel="Refreshing…" successLabel="Refreshed" errorLabel="Not refreshed">Refresh figures</ProgressButton>
          </form>
          {/* PARITY-9 P1 (O2) — share only when the owner taps Share; the link pins the version shown now. */}
          <div className="flex flex-wrap gap-2 items-center"><SharePanel kind="artifact" id={id} /></div>
          {busy && <div className="text-xs" style={{ color: C.muted }}>Working on it. New words take a few seconds; a new design can take two minutes.</div>}
          {msg && <div className="text-xs" style={{ color: msg.startsWith('Saved') ? 'var(--ax-c-green,#2D5240)' : C.warn }}>{msg}</div>}
        </div>
      )}
    </div>
  )
}
