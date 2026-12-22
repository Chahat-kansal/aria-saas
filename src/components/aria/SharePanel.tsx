'use client'
import LineIcon from '@/components/ui/LineIcon'
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useState } from 'react'
import { originPop } from '@/components/motion/enhancers'

/**
 * PARITY-9 — the owner's Share control for ONE chat, document or goal. Private by default: nothing is
 * shared until the owner taps Create link. Every link is view-only, expires, and can be revoked here
 * at any time (the shared page re-checks on every visit). Mobile-first: 44px targets, bottom sheet.
 */

type Kind = 'artifact' | 'conversation' | 'goal'
type Share = {
  id: string; mode: 'link' | 'invite'; role: string; invitee_email: string | null; created_at: string
  expires_at: string; revoked_at: string | null; accepted_at: string | null; last_accessed_at: string | null
  access_count: number; live: boolean
}

const C = { ink: 'var(--ax-c-ink,#101828)', muted: 'var(--ax-c-muted,#475467)', forest: '#2D5240', sage: '#7FB897', border: 'var(--ax-c-line,rgba(16,24,40,0.12))', bad: 'var(--ax-c-bad,#B42318)', warn: 'var(--ax-c-warn,#8A4B08)' }
const NOUN: Record<Kind, string> = { artifact: 'document', conversation: 'chat', goal: 'goal' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 14, border: '1px solid ' + C.border, background: 'var(--ax-c-panel,#fff)', color: C.ink, cursor: 'pointer' }
const primary: React.CSSProperties = { ...btn, background: C.forest, color: '#fff', border: 'none' }

function when(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' })
}

export function SharePanel({ kind, id, label = 'Share', compact = false }: { kind: Kind; id: string; label?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const [shares, setShares] = useState<Share[]>([])
  const [days, setDays] = useState(30)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'bad' } | null>(null)
  const [newUrl, setNewUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<'viewer' | 'commenter'>('viewer')
  const [comments, setComments] = useState<Array<{ id: string; author: string; body: string; created_at: string; from_owner: boolean }>>([])
  const [reply, setReply] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/aria/shares?kind=' + kind + '&id=' + encodeURIComponent(id), { cache: 'no-store' })
      const j = await res.json().catch(() => ({})) as { shares?: Share[]; error?: string }
      if (!res.ok) { setMsg({ text: j.error ?? 'Could not load who this is shared with.', tone: 'bad' }); return }
      setShares(j.shares ?? [])
    } catch { setMsg({ text: 'Could not load who this is shared with.', tone: 'bad' }) }
  }, [kind, id])

  // P4 — comments on this item (the owner's, and invited commenters').
  const loadComments = useCallback(async () => {
    try {
      const res = await fetch('/api/aria/shares/comments?kind=' + kind + '&id=' + encodeURIComponent(id), { cache: 'no-store' })
      const j = await res.json().catch(() => ({})) as { comments?: typeof comments; error?: string }
      if (res.ok) setComments(j.comments ?? [])
      else setMsg({ text: j.error ?? 'Could not load comments.', tone: 'bad' })
    } catch { setMsg({ text: 'Could not load comments.', tone: 'bad' }) }
  }, [kind, id])

  useEffect(() => { if (open) { void load(); void loadComments() } }, [open, load, loadComments])

  async function addComment() {
    const body = reply.trim()
    if (!body) return
    setBusy('comment'); setMsg(null)
    try {
      const res = await fetch('/api/aria/shares/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id, body }) })
      const j = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) { setMsg({ text: j.error ?? 'Your comment was not saved.', tone: 'bad' }); return }
      setReply('')
      await loadComments()
    } catch (e) { setMsg({ text: (e as Error).message, tone: 'bad' }) } finally { setBusy('') }
  }

  async function createLink() {
    setBusy('link'); setMsg(null); setNewUrl(null); setCopied(false)
    try {
      const res = await fetch('/api/aria/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id, mode: 'link', expires_days: days }) })
      const j = await res.json().catch(() => ({})) as { url?: string; error?: string }
      if (!res.ok || !j.url) { setMsg({ text: j.error ?? 'The link was not created.', tone: 'bad' }); return }
      setNewUrl(j.url)
      await load()
    } catch (e) { setMsg({ text: (e as Error).message, tone: 'bad' }) } finally { setBusy('') }
  }

  async function invite() {
    const to = email.trim()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { setMsg({ text: 'Enter their email address.', tone: 'bad' }); return }
    setBusy('invite'); setMsg(null); setNewUrl(null); setCopied(false)
    try {
      const res = await fetch('/api/aria/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, id, mode: 'invite', email: to, role, expires_days: days }) })
      const j = await res.json().catch(() => ({})) as { url?: string; error?: string; email_sent?: boolean | null; email_note?: string | null }
      if (!res.ok || !j.url) { setMsg({ text: j.error ?? 'The invite was not created.', tone: 'bad' }); return }
      if (j.email_sent) { setMsg({ text: 'Invite emailed to ' + to + '.', tone: 'ok' }); setEmail('') }
      else { setNewUrl(j.url); setMsg({ text: j.email_note ?? 'The invite is saved but was not emailed — copy the link and send it yourself.', tone: 'bad' }) }
      await load()
    } catch (e) { setMsg({ text: (e as Error).message, tone: 'bad' }) } finally { setBusy('') }
  }

  async function copy() {
    if (!newUrl) return
    try { await navigator.clipboard.writeText(newUrl); setCopied(true) } catch { setCopied(false); setMsg({ text: 'Copy failed — press and hold the link to copy it.', tone: 'bad' }) }
  }

  async function revoke(shareId: string) {
    setBusy('revoke:' + shareId); setMsg(null)
    try {
      const res = await fetch('/api/aria/shares/' + encodeURIComponent(shareId), { method: 'DELETE' })
      const j = await res.json().catch(() => ({})) as { error?: string }
      if (!res.ok) { setMsg({ text: j.error ?? 'Not revoked — try again.', tone: 'bad' }); return }
      setMsg({ text: 'Turned off. That link stops working now.', tone: 'ok' })
      await load()
    } catch (e) { setMsg({ text: (e as Error).message, tone: 'bad' }) } finally { setBusy('') }
  }

  const live = shares.filter(s => s.live)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={label + ' this ' + NOUN[kind]}
        style={compact ? { display: 'grid', placeItems: 'center', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 14, color: 'inherit' } : btn}>
        {compact ? <LineIcon name="share" /> : label}{!compact && live.length > 0 ? ' · ' + live.length : ''}
      </button>
      {/* Portalled to <body>: the Ask header styles every `.th .r button` as a 32px circle, and the sheet
          must not inherit that (or a transformed ancestor's containing block). */}
      {open && createPortal(
        <div role="dialog" aria-modal="true" aria-label={'Share this ' + NOUN[kind]} onClick={e => { if (e.target === e.currentTarget) setOpen(false) }}
          style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(16,24,40,0.35)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div ref={originPop} style={{ width: '100%', maxWidth: 520, maxHeight: '88vh', overflowY: 'auto', background: 'var(--ax-c-panel,#fff)', borderRadius: '18px 18px 0 0', padding: '16px 16px 24px', color: C.ink, fontFamily: 'Inter, system-ui, sans-serif' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h2 style={{ fontSize: 17, margin: 0, fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', color: C.forest }}>Share this {NOUN[kind]}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ ...btn, border: 'none', minWidth: 44 }}>✕</button>
            </div>
            <p style={{ fontSize: 13, color: C.muted, margin: '6px 0 14px' }}>
              Private until you share it. A link shows this {NOUN[kind]} only — view-only, nothing else in your business — and stops working when it expires or you turn it off.
              {kind === 'conversation' ? ' Messages sent after you share are not included.' : ''}
            </p>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label htmlFor={'sp-days-' + id} style={{ fontSize: 13, color: C.muted }}>Link lasts</label>
              <select id={'sp-days-' + id} value={days} onChange={e => setDays(Number(e.target.value))} style={{ ...btn, padding: '0 10px' }}>
                <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
              </select>
              <button type="button" style={primary} disabled={!!busy} onClick={() => void createLink()}>{busy === 'link' ? 'Creating…' : 'Create link'}</button>
            </div>
            <h3 style={{ fontSize: 14, margin: '16px 0 6px' }}>Invite someone</h3>
            <p style={{ fontSize: 12, color: C.muted, margin: '0 0 8px' }}>Your accountant, manager or business partner. They get an email with a personal link to this {NOUN[kind]} only.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input type="email" inputMode="email" autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} placeholder="their@email.com" aria-label="Their email"
                style={{ flex: '1 1 180px', minWidth: 0, minHeight: 44, padding: '0 10px', borderRadius: 10, border: '1px solid ' + C.border, fontSize: 14 }} />
              <select value={role} onChange={e => setRole(e.target.value === 'commenter' ? 'commenter' : 'viewer')} aria-label="What they can do" style={{ ...btn, padding: '0 10px' }}>
                <option value="viewer">Can view</option><option value="commenter">Can view and comment</option>
              </select>
              <button type="button" style={primary} disabled={!!busy || !email.trim()} onClick={() => void invite()}>{busy === 'invite' ? 'Inviting…' : 'Invite'}</button>
            </div>

            {newUrl && (
              <div style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
                <input readOnly value={newUrl} aria-label="Share link" onFocus={e => e.currentTarget.select()}
                  style={{ flex: 1, minWidth: 0, minHeight: 44, padding: '0 10px', borderRadius: 10, border: '1px solid ' + C.border, fontSize: 13 }} />
                <button type="button" style={btn} onClick={() => void copy()}>{copied ? 'Copied' : 'Copy'}</button>
              </div>
            )}
            {newUrl && <p style={{ fontSize: 12, color: C.warn, margin: '6px 0 0' }}>Copy it now — for safety Aria keeps no copy of the link itself.</p>}

            {msg && <p role="status" style={{ fontSize: 13, margin: '12px 0 0', color: msg.tone === 'ok' ? C.forest : C.bad }}>{msg.text}</p>}

            <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Shared with</h3>
            {shares.length === 0 ? <p style={{ fontSize: 13, color: C.muted, margin: 0 }}>No one — this {NOUN[kind]} is private.</p> : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {shares.map(s => (
                  <li key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between', border: '1px solid ' + C.border, borderRadius: 12, padding: '8px 10px', opacity: s.live ? 1 : 0.55 }}>
                    <div style={{ minWidth: 0, fontSize: 13 }}>
                      <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.mode === 'invite' ? s.invitee_email : 'Anyone with the link'} · {s.role === 'commenter' ? 'can comment' : 'can view'}</div>
                      <div style={{ color: C.muted, fontSize: 12 }}>
                        {s.revoked_at ? 'Turned off ' + when(s.revoked_at) : s.live ? 'Until ' + when(s.expires_at) : 'Expired ' + when(s.expires_at)}
                        {' · opened ' + s.access_count + (s.access_count === 1 ? ' time' : ' times')}
                      </div>
                    </div>
                    {s.live && <button type="button" style={{ ...btn, color: C.bad }} disabled={!!busy} onClick={() => void revoke(s.id)}>{busy === 'revoke:' + s.id ? 'Turning off…' : 'Turn off'}</button>}
                  </li>
                ))}
              </ul>
            )}

            <h3 style={{ fontSize: 14, margin: '18px 0 8px' }}>Comments</h3>
            {comments.length === 0 ? <p style={{ fontSize: 13, color: C.muted, margin: '0 0 8px' }}>None yet. People you invite with “Can view and comment” can reply here.</p> : (
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 8px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {comments.map(c => (
                  <li key={c.id} style={{ border: '1px solid ' + C.border, borderRadius: 10, padding: '6px 10px' }}>
                    <div style={{ fontSize: 12, color: C.muted }}>{c.from_owner ? 'You' : c.author} · {when(c.created_at)}</div>
                    <div style={{ fontSize: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.body}</div>
                  </li>
                ))}
              </ul>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={reply} onChange={e => setReply(e.target.value)} maxLength={4000} placeholder="Add a comment" aria-label="Add a comment"
                style={{ flex: 1, minWidth: 0, minHeight: 44, padding: '0 10px', borderRadius: 10, border: '1px solid ' + C.border, fontSize: 14 }} />
              <button type="button" style={btn} disabled={!!busy || !reply.trim()} onClick={() => void addComment()}>{busy === 'comment' ? 'Saving…' : 'Post'}</button>
            </div>
          </div>
        </div>
      , document.body)}
    </>
  )
}
