'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { T, CHANNEL_META, Btn, Chip, Card, inputStyle, ago, api } from './ui'
import type { InboxMessage, InboxSettings, ThreadState, ThreadSummary } from '@/lib/inbox/types'

// INBOX-1 P1 — the shared customer inbox: one list across SMS, email, WhatsApp and website chat; a thread
// view with reply, internal notes, assignment, status and AI/human mode. Realtime ping + polling fallback.

interface Staff { id: string; name: string }
interface ListResp {
  threads: ThreadSummary[]; counts: Record<string, number>; staff: Staff[]; settings: InboxSettings
  channels: Record<string, { ready: boolean; needs: string[] }>; realtime: { topic: string }
}
interface Customer { id: string; name: string | null; visit_count: number | null; sms_consent: boolean | null; email_consent: boolean | null; whatsapp_consent: boolean | null }
interface Detail {
  thread: { id: string; channel: string; name: string | null; phone: string | null; email: string | null; messages: InboxMessage[] }
  state: ThreadState; customer: Customer | null; whatsapp_window_open: boolean | null
}

const FILTERS: Array<[string, string]> = [['open', 'Open'], ['waiting', 'Needs reply'], ['unassigned', 'Unassigned'], ['proposals', 'Drafts to approve'], ['closed', 'Closed'], ['all', 'All']]

export interface ChatsExtras {
  /** P2 — the copilot's draft button (rendered in the composer). */
  renderComposerTools?: (a: { threadId: string; setText: (t: string) => void; onProposed: () => void }) => React.ReactNode
  /** P3 — "make a deal from this conversation". */
  renderThreadTools?: (a: { threadId: string; customerId: string | null; name: string | null }) => React.ReactNode
}

function MediaList({ media, threadId }: { media?: InboxMessage['media']; threadId: string }) {
  if (!media?.length) return null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
      {media.map((m, i) => {
        const href = m.url.startsWith('wa-media:') ? '/api/inbox/media?thread=' + threadId + '&id=' + encodeURIComponent(m.url.slice(9)) : m.url
        const isImg = (m.type ?? '').startsWith('image')
        return isImg
          ? <a key={i} href={href} target="_blank" rel="noreferrer"><img src={href} alt={m.name ?? 'photo'} style={{ maxWidth: 180, maxHeight: 180, borderRadius: 10, border: T.border }} /></a>
          : <a key={i} href={href} target="_blank" rel="noreferrer" style={{ color: T.sage, fontSize: 13 }}>📎 {m.name ?? m.type ?? 'file'}</a>
      })}
    </div>
  )
}

function Bubble({ m, threadId, onSend, onDiscard, busy }: { m: InboxMessage; threadId: string; onSend: (m: InboxMessage) => void; onDiscard: (m: InboxMessage) => void; busy: boolean }) {
  if (m.status === 'discarded') return null
  if (m.role === 'note') {
    return (
      <div style={{ alignSelf: 'stretch', background: 'rgba(232,176,74,0.10)', border: '1px dashed rgba(232,176,74,0.45)', borderRadius: 12, padding: '8px 12px', fontSize: 13, color: T.body }}>
        <span style={{ fontWeight: 700, color: T.warn }}>Internal note{m.staff_name ? ' · ' + m.staff_name : ''}</span> · {ago(m.timestamp)}<br />{m.content}
      </div>
    )
  }
  const mine = m.role === 'assistant'
  const who = m.by === 'customer' ? '' : m.by === 'aria' ? 'Aria (website chat)' : m.by === 'auto' ? 'Aria auto-reply' : m.by === 'flow' ? 'Automation' : m.staff_name ?? (m.by === 'staff' ? 'Staff' : 'You')
  const proposed = m.status === 'proposed'
  return (
    <div style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%' }}>
      <div style={{
        background: proposed ? 'transparent' : mine ? 'rgba(45,82,64,0.55)' : T.raised,
        border: proposed ? '1px dashed ' + T.sage : T.border, borderRadius: 14, padding: '9px 12px', fontSize: 15, lineHeight: 1.45, color: T.ink, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      }}>
        {proposed && <div style={{ fontSize: 12, fontWeight: 700, color: T.sage, marginBottom: 4 }}>Draft — not sent{m.source ? ' · ' + m.source : ''}</div>}
        {m.subject && m.role === 'user' && <div style={{ fontSize: 12, fontWeight: 700, color: T.soft, marginBottom: 4 }}>{m.subject}</div>}
        {m.content}
        <MediaList media={m.media} threadId={threadId} />
      </div>
      <div style={{ fontSize: 11, color: T.soft, marginTop: 3, textAlign: mine ? 'right' : 'left' }}>
        {who}{who ? ' · ' : ''}{ago(m.timestamp)}
        {m.status === 'failed' && <span style={{ color: T.bad }}> · not delivered ({m.error})</span>}
        {m.status === 'skipped' && <span style={{ color: T.warn }}> · not sent ({m.error})</span>}
      </div>
      {proposed && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
          <Btn small danger disabled={busy} onClick={() => onDiscard(m)}>Discard</Btn>
          <Btn small primary disabled={busy} onClick={() => onSend(m)}>Send</Btn>
        </div>
      )}
    </div>
  )
}

export default function ChatsTab({ extras }: { extras?: ChatsExtras }) {
  const [filter, setFilter] = useState('open')
  const [list, setList] = useState<ListResp | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [text, setText] = useState('')
  const [noteMode, setNoteMode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  const selRef = useRef<string | null>(null)
  selRef.current = sel

  const loadList = useCallback(async (f: string) => {
    try { setList(await api<ListResp>('/api/inbox/threads?filter=' + f)); setErr(null) } catch (e) { setErr((e as Error).message) }
  }, [])
  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await api<Detail>('/api/inbox/threads/' + id)) } catch (e) { setErr((e as Error).message) }
  }, [])

  useEffect(() => { void loadList(filter) }, [filter, loadList])
  useEffect(() => { if (sel) void loadDetail(sel); else setDetail(null) }, [sel, loadDetail])

  // Realtime: a content-free ping on the business's private topic → refetch. Polling covers a dropped socket.
  const topic = list?.realtime.topic
  useEffect(() => {
    if (!topic || !supabase) return
    const ch = supabase.channel(topic).on('broadcast', { event: 'changed' }, (p: { payload?: { thread_id?: string } }) => {
      void loadList(filter)
      if (selRef.current && p.payload?.thread_id === selRef.current) void loadDetail(selRef.current)
    }).subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [topic, filter, loadList, loadDetail])
  useEffect(() => {
    const t = setInterval(() => { void loadList(filter); if (selRef.current) void loadDetail(selRef.current) }, 30_000)
    return () => clearInterval(t)
  }, [filter, loadList, loadDetail])

  const staffName = useMemo(() => new Map((list?.staff ?? []).map(s => [s.id, s.name])), [list?.staff])

  async function act(body: Record<string, unknown>, okMsg?: string) {
    if (!sel) return
    setBusy(true)
    try {
      const r = await api<{ thread?: { messages: InboxMessage[] }; outcome?: { status: string; error: string | null } }>('/api/inbox/threads/' + sel, { method: 'POST', json: body })
      if (r.outcome && r.outcome.status !== 'sent') setFlash('Not sent: ' + (r.outcome.error ?? r.outcome.status))
      else if (okMsg) setFlash(okMsg)
      await loadDetail(sel); void loadList(filter)
    } catch (e) { setFlash((e as Error).message) } finally { setBusy(false) }
  }
  async function patch(body: Record<string, unknown>) {
    if (!sel) return
    setBusy(true)
    try { await api('/api/inbox/threads/' + sel, { method: 'PATCH', json: body }); await loadDetail(sel); void loadList(filter) }
    catch (e) { setFlash((e as Error).message) } finally { setBusy(false) }
  }
  async function submit() {
    const t = text.trim()
    if (!t) return
    await act(noteMode ? { action: 'note', text: t } : { action: 'reply', text: t }, noteMode ? 'Note added' : 'Sent')
    setText('')
  }

  const threads = list?.threads ?? []
  const d = detail
  const channelInfo = d ? CHANNEL_META[d.thread.channel] ?? CHANNEL_META.web : null
  const notReady = list ? Object.entries(list.channels).filter(([, c]) => !c.ready).map(([k]) => CHANNEL_META[k]?.label ?? k) : []

  return (
    <div className="inbox-grid">
      <style>{`.inbox-grid{display:grid;grid-template-columns:1fr;gap:12px}
@media(min-width:900px){.inbox-grid{grid-template-columns:340px 1fr}.inbox-list{display:block!important}.inbox-back{display:none!important}}`}</style>

      {/* ── list ── */}
      <div className="inbox-list" style={{ display: sel ? 'none' : 'block', minWidth: 0 }}>
        <div className="m-tab-scroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 8 }}>
          {FILTERS.map(([k, l]) => <Chip key={k} active={filter === k} onClick={() => { setFilter(k); setSel(null) }}>{l}{list && list.counts[k] ? ' · ' + list.counts[k] : ''}</Chip>)}
        </div>
        {notReady.length > 0 && (
          <div style={{ fontSize: 12, color: T.soft, margin: '4px 0 10px' }}>Not connected yet: {notReady.join(', ')} — see Settings.</div>
        )}
        {err && <Card style={{ borderColor: T.bad, color: T.bad, marginBottom: 8 }}>{err}</Card>}
        {!list && !err && <div style={{ color: T.soft, padding: 16 }}>Loading conversations…</div>}
        {list && threads.length === 0 && (
          <Card><div style={{ fontSize: 14, color: T.body }}>No conversations here yet. Customer texts, emails, WhatsApp messages and website chats land in this inbox as they arrive.</div></Card>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {threads.map(t => (
            <button key={t.id} type="button" onClick={() => setSel(t.id)}
              style={{ textAlign: 'left', minHeight: 64, padding: '10px 12px', borderRadius: 14, border: T.border, background: sel === t.id ? 'rgba(45,82,64,0.45)' : T.surface, color: T.ink, fontFamily: T.font, cursor: 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span aria-hidden>{CHANNEL_META[t.channel]?.icon}</span>
                <span style={{ fontWeight: t.unread ? 800 : 600, fontSize: 15, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name || t.phone || t.email || 'Website visitor'}</span>
                {t.unread && <span style={{ width: 9, height: 9, borderRadius: 5, background: T.sage }} aria-label="unread" />}
                <span style={{ fontSize: 12, color: T.soft }}>{ago(t.last_at)}</span>
              </div>
              <div style={{ fontSize: 13, color: T.soft, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.preview}</div>
              <div style={{ display: 'flex', gap: 6, marginTop: 5, fontSize: 11, color: T.soft, flexWrap: 'wrap' }}>
                {t.state.assignee && <span>👤 {staffName.get(t.state.assignee) ?? 'Assigned'}</span>}
                {t.state.mode === 'human' && <span>🙋 Person handling</span>}
                {t.proposals > 0 && <span style={{ color: T.sage }}>✎ {t.proposals} draft{t.proposals > 1 ? 's' : ''}</span>}
                {t.state.tags.map(tag => <span key={tag}>#{tag}</span>)}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* ── thread ── */}
      {sel && (
        <div style={{ minWidth: 0 }}>
          <div className="inbox-back" style={{ marginBottom: 8 }}><Btn small onClick={() => setSel(null)}>← All conversations</Btn></div>
          {!d && <div style={{ color: T.soft, padding: 16 }}>Loading…</div>}
          {d && (
            <Card style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{d.thread.name || d.thread.phone || d.thread.email || 'Website visitor'}</div>
                  <div style={{ fontSize: 12, color: T.soft }}>{channelInfo?.icon} {channelInfo?.label}{d.thread.phone ? ' · ' + d.thread.phone : ''}{d.thread.email ? ' · ' + d.thread.email : ''}</div>
                  {d.customer
                    ? <div style={{ fontSize: 12, color: T.sage, marginTop: 2 }}>Customer record: {d.customer.name ?? 'unnamed'}{d.customer.visit_count != null ? ' · ' + d.customer.visit_count + ' visits' : ''}</div>
                    : <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>Not matched to a customer record</div>}
                </div>
                {extras?.renderThreadTools?.({ threadId: d.thread.id, customerId: d.state.customer_id, name: d.thread.name })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                <select aria-label="Assigned to" value={d.state.assignee ?? ''} disabled={busy} onChange={e => void patch({ assignee: e.target.value || null })} style={inputStyle}>
                  <option value="">Unassigned</option>
                  {(list?.staff ?? []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <select aria-label="Status" value={d.state.status} disabled={busy} onChange={e => void patch({ status: e.target.value })} style={inputStyle}>
                  <option value="open">Open</option><option value="pending">Waiting on customer</option><option value="closed">Closed</option>
                </select>
                <Btn disabled={busy} onClick={() => void patch({ mode: d.state.mode === 'human' ? 'ai' : 'human' })}>
                  {d.state.mode === 'human' ? '🙋 Person handling — hand back to Aria' : '🤖 Take over from Aria'}
                </Btn>
              </div>
              {d.state.handoff_note && <div style={{ fontSize: 13, color: T.warn }}>Handed to a person: {d.state.handoff_note}</div>}
              {d.whatsapp_window_open === false && <div style={{ fontSize: 13, color: T.warn }}>WhatsApp only allows a free reply within 24 hours of the customer&apos;s last message. This window has closed.</div>}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '55vh', overflowY: 'auto', padding: '4px 2px' }}>
                {d.thread.messages.map((m, i) => (
                  <Bubble key={m.id ?? i} m={m} threadId={d.thread.id} busy={busy}
                    onSend={pm => void act({ action: 'reply', text: pm.content, proposal_id: pm.id }, 'Sent')}
                    onDiscard={pm => void act({ action: 'discard', message_id: pm.id }, 'Draft discarded')} />
                ))}
              </div>

              {flash && <div role="status" onClick={() => setFlash(null)} style={{ fontSize: 13, color: flash.startsWith('Not sent') ? T.warn : T.sage }}>{flash}</div>}

              <div style={{ display: 'flex', gap: 6 }}>
                <Chip active={!noteMode} onClick={() => setNoteMode(false)}>Reply to customer</Chip>
                <Chip active={noteMode} onClick={() => setNoteMode(true)}>Internal note</Chip>
              </div>
              <textarea value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={4000}
                placeholder={noteMode ? 'Only your team sees this' : 'Write a reply — it goes out on ' + (channelInfo?.label ?? 'this channel')}
                style={{ ...inputStyle, minHeight: 88, resize: 'vertical', background: noteMode ? 'rgba(232,176,74,0.06)' : inputStyle.background }} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {!noteMode && extras?.renderComposerTools?.({ threadId: d.thread.id, setText, onProposed: () => { void loadDetail(d.thread.id) } })}
                <Btn primary disabled={busy || !text.trim()} onClick={() => void submit()}>{noteMode ? 'Add note' : 'Send'}</Btn>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}
