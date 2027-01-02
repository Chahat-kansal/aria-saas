'use client'
/** REACH-1 — the last look before texts go out: how many people, who is left out, what it costs. Then it sends, and carries on until everyone is done. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'

interface Look { count: number; left_out?: Partial<Record<'no_consent' | 'opted_out' | 'no_mobile' | 'same_number' | 'asked_lately' | 'no_balance', number>>; texts?: number; cost_cents?: number; rate_cents?: number; connected?: boolean; sample?: string | null; carry_on?: boolean; error?: string }
interface Step { ok?: boolean; error?: string; sent?: number; failed?: number; left?: number; more?: boolean; stopped?: boolean; stopped_by_you?: boolean; after?: string | null; campaign_id?: string; needs_count?: boolean }
export interface TextJob { url: string; body?: Record<string, unknown>; title: string; carryOn?: boolean; /** 'Sat, 3 Jan, 9:00 am': say yes now, sent then. */ later?: string }

const people = (n: number) => `${n.toLocaleString('en-AU')} ${n === 1 ? 'person' : 'people'}`
const WHY: Array<[keyof NonNullable<Look['left_out']>, string]> = [['no_consent', 'have not agreed to texts'], ['opted_out', 'opted out'], ['no_mobile', 'have no mobile number'], ['no_balance', 'have nothing left to spend'], ['same_number', 'share a number with someone on the list'], ['asked_lately', 'were asked or answered in the last 90 days']]
const btn: React.CSSProperties = { minHeight: 46, padding: '0 20px', borderRadius: 10, fontSize: 15, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }

export function TextPeople({ job, onClose }: { job: TextJob; onClose: (sent: number) => void }) {
  const box = useRef<HTMLDialogElement>(null), stop = useRef(false)
  const [look, setLook] = useState<Look | null>(null), [note, setNote] = useState(''), [sending, setSending] = useState(false), [done, setDone] = useState<{ sent: number; failed: number; left: number } | null>(null), [so, setSo] = useState(0), [planned, setPlanned] = useState(false)
  const post = useCallback(async <T,>(body: Record<string, unknown>): Promise<T & { error?: string }> => {
    const r = await saveFetch(job.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...job.body, ...body }), inline: true, alone: body.preview === true })
    const j = await r.json().catch(() => null) as (T & { error?: string }) | null
    return j ?? ({ error: 'The server took too long to answer.' } as T & { error?: string })
  }, [job])
  const read = useCallback(async () => {
    setLook(null); setNote('')
    const l = await post<Look>({ preview: true, ...(job.carryOn ? { carry_on: true } : {}) })
    if (l.error) setNote(l.error)
    setLook(l.error ? { count: 0 } : l)
  }, [post, job.carryOn])
  useEffect(() => { stop.current = false; if (!box.current?.open) box.current?.showModal(); void read(); return () => { stop.current = true } }, [read])

  async function send() {
    if (!look?.count) return
    setSending(true); setNote('')
    let sent = 0, failed = 0, left = look.count, next: Record<string, unknown> = job.carryOn ? { carry_on: true, confirm_count: look.count } : { confirm_count: look.count, ...(job.later ? { later: true } : {}) }
    for (;;) {
      const r = await post<Step>(next)
      if (r.error) {
        if (r.needs_count) { setSending(false); await read(); setNote(r.error + '.'); return }
        // After the first answer some texts have gone, so say so instead of "nothing was sent".
        setNote(sent ? `It stopped: ${r.error}` : r.error); break
      }
      if (job.later && r.ok) { setSending(false); setPlanned(true); return }
      sent += r.sent ?? 0; failed += r.failed ?? 0; left = r.left ?? 0; setSo(sent + failed)
      if (r.stopped) { setNote(r.stopped_by_you ? 'You pressed Stop everything, so it stopped here. Nobody else was texted. Carry on when you are ready. Nobody is texted twice.' : 'It stopped because your SMS account refused to send. Check its credit and login, then carry on. Nobody is texted twice.'); break }
      if (!r.more || stop.current) break
      if (!(r.sent || r.failed)) { setNote('It stopped making progress. Try again in a few minutes.'); break }
      next = { carry_on: true, confirm_count: left, after: r.after, campaign_id: r.campaign_id }
    }
    setSending(false)
    if (sent || failed || left === 0) setDone({ sent, failed, left })
  }

  const n = look?.count ?? 0, out = WHY.filter(([k]) => (look?.left_out?.[k] ?? 0) > 0), can = !!look && n > 0 && look.connected !== false
  return (
    <dialog ref={box} aria-label={job.title} onCancel={e => { e.preventDefault(); if (!sending) onClose(done?.sent ?? 0) }}
      style={{ width: 'min(520px, calc(100vw - 32px))', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', padding: 24, border: '1px solid var(--divider, rgba(232,237,231,.14))', borderRadius: 16, background: 'var(--bg-surface, #16211B)', color: 'var(--text-primary, #E8EDE7)', fontFamily: 'inherit' }}>
      <h2 data-testid="reach-head" style={{ margin: 0, fontSize: 23, lineHeight: 1.25, fontWeight: 600, textWrap: 'balance' }}>
        {planned ? `Set for ${job.later}` : done ? (done.sent ? `Sent to ${people(done.sent)}` : 'Nothing was sent') : sending && job.later ? 'Saving the list…' : sending ? `Sending: ${so.toLocaleString('en-AU')} of ${n.toLocaleString('en-AU')}` : !look ? 'Counting who this reaches…' : n ? `${job.carryOn ? 'Text the other' : 'Text'} ${people(n)}${job.later ? ` on ${job.later}` : ''}?` : 'Nobody to text'}
      </h2>
      <div aria-live="polite" style={{ display: 'grid', gap: 12, marginTop: 12, fontSize: 15.5, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' }}>
        {planned && <p style={{ margin: 0 }}>{people(n)} will get it, give or take five minutes. Anyone who opts out before then is left out, and nobody is added. You can stop it from the campaign list until it starts.</p>}
        {done && <p style={{ margin: 0 }}>{done.failed > 0 ? `${people(done.failed)} could not be texted. ` : ''}{done.left > 0 ? `${people(done.left)} still to go.` : 'Everyone on the list is done.'}</p>}
        {!done && !planned && !sending && look && <>
          {look.cost_cents != null && n > 0 && <p style={{ margin: 0 }}>{(look.texts ?? 0) > n ? `The message is long, so it counts as ${look.texts!.toLocaleString('en-AU')} texts. ` : ''}About <b style={{ color: 'var(--text-primary, #E8EDE7)' }}>${(look.cost_cents / 100).toFixed(2)}</b> at {look.rate_cents}c a text. Your SMS account’s own rate may differ.</p>}
          {look.sample && <p style={{ margin: 0, padding: '12px 14px', borderRadius: 10, background: 'var(--bg-elevated, rgba(127,127,127,.12))', color: 'var(--text-primary, #E8EDE7)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{look.sample}</p>}
          {out.length > 0 && <div><p style={{ margin: '0 0 4px' }}>Left out:</p><ul data-testid="reach-out" style={{ margin: 0, paddingLeft: 20 }}>{out.map(([k, why]) => <li key={k}>{look.left_out![k]!.toLocaleString('en-AU')} {why}</li>)}</ul></div>}
          {look.connected === false && <p style={{ margin: 0 }}>Texts aren’t connected yet, so nothing can be sent. <a href="/dashboard/integrations" style={{ color: 'inherit' }}>Connect ClickSend</a></p>}
        </>}
        {sending && !job.later && <p style={{ margin: 0 }}>Keep this open until it finishes. If it closes, you can carry on later and nobody gets it twice.</p>}
        {note && <p role="alert" style={{ margin: 0, color: 'var(--text-primary, #E8EDE7)' }}>{note}</p>}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 20 }}>
        {!done && !planned && can && <button type="button" disabled={sending} onClick={() => void send()} style={{ ...btn, border: 'none', background: '#178260', color: '#fff', opacity: sending ? .6 : 1 }}>{sending ? (job.later ? 'Saving…' : 'Sending…') : job.later ? `Yes, text ${people(n)} then` : `Text ${people(n)}`}</button>}
        {!sending && <button type="button" onClick={() => onClose(done?.sent ?? 0)} style={{ ...btn, border: '1px solid rgba(127,127,127,.35)', background: 'transparent', color: 'inherit' }}>{done || planned || !can ? 'Close' : job.later ? 'Not yet' : 'Don’t send'}</button>}
      </div>
    </dialog>
  )
}
