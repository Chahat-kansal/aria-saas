'use client'
/** TEAM-3 — read a job and apply in about two minutes on a phone. */
import { useState } from 'react'
import CatchInput from '@/components/catch/CatchInput'
import TurnstileWidget from '@/components/security/TurnstileWidget'
import { DAYS, DAY_WORDS, KIND_WORDS, PARTS, PART_WORDS, payWords, type Job } from '@/lib/staff/hiring'
import { Go, pCard, pField, Pick, pLab, pText, Shell, T } from '@/components/staff/public-ui'

export function JobsClient({ slug, business, suburb, jobs, aiOn }: { slug: string; business: string; suburb: string | null; jobs: Job[]; aiOn: boolean }) {
  const [open, setOpen] = useState(jobs.length === 1 ? jobs[0].id : ''), [apply, setApply] = useState(''), [done, setDone] = useState('')
  if (done) return <Shell><h1 style={{ fontWeight: 700, fontSize: 26, margin: '0 0 6px' }}>Your application is in</h1><p style={pText}>A person at {business} reads every application and decides. They will contact you themselves.</p><p style={pText}><b>Open your own page below and save it.</b> It shows where you are up to, and it is where you pick an interview time or withdraw. The link is only shown here.</p><a href={done} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 50, borderRadius: 12, background: T.green, color: '#fff', fontWeight: 700, fontSize: 16.5, textDecoration: 'none' }}>Open my application</a></Shell>
  const job = jobs.find(j => j.id === apply)
  return (
    <Shell>
      <p style={{ fontSize: 15, fontWeight: 600, color: T.muted, margin: 0 }}>{business}{suburb ? `, ${suburb}` : ''}</p>
      <h1 style={{ fontWeight: 700, fontSize: 28, lineHeight: 1.2, margin: '4px 0 6px' }}>{jobs.length ? 'Work with us' : 'No jobs open right now'}</h1>
      {!jobs.length && <p style={pText}>Check back later, or ask in store.</p>}
      {!job && jobs.map(j => <section key={j.id} style={pCard}>
        <button type="button" aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? '' : j.id)} style={{ width: '100%', minHeight: 48, textAlign: 'left', background: 'none', border: 'none', padding: 0, color: T.ink, fontFamily: 'inherit', cursor: 'pointer' }}><b style={{ fontSize: 19 }}>{j.title}</b><span style={{ display: 'block', fontSize: 15, color: T.muted }}>{[KIND_WORDS[j.kind], payWords(j)].filter(Boolean).join(' · ')}</span></button>
        {open === j.id && <>
          {j.about && <p style={{ ...pText, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{j.about}</p>}
          {j.criteria.length > 0 && <><b style={{ fontSize: 15.5 }}>What we are looking for</b><ul style={{ ...pText, paddingLeft: 20 }}>{j.criteria.map(c => <li key={c}>{c}</li>)}</ul></>}
          {j.over_18 && <p style={pText}>This job serves alcohol, so the law says you must be 18 or over.</p>}
          <Go onClick={() => { setApply(j.id); window.scrollTo(0, 0) }}>Apply for this job</Go>
        </>}
      </section>)}
      {job && <Apply slug={slug} business={business} job={job} aiOn={aiOn} back={() => setApply('')} done={setDone} />}
    </Shell>
  )
}

function Apply({ slug, business, job, aiOn, back, done }: { slug: string; business: string; job: Job; aiOn: boolean; back: () => void; done: (link: string) => void }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', about: '' }), [slots, setSlots] = useState<string[]>([]), [answers, setAnswers] = useState<Record<string, string>>({}), [work, setWork] = useState(''), [adult, setAdult] = useState(''), [file, setFile] = useState<File | null>(null), [bot, setBot] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const inp = (k: 'name' | 'email' | 'phone', label: string, x: React.InputHTMLAttributes<HTMLInputElement>) => <label style={pLab}>{label}<input {...x} value={f[k]} onChange={e => setF(v => ({ ...v, [k]: e.target.value }))} style={pField} /></label>
  const flip = (s: string) => setSlots(v => (v.includes(s) ? v.filter(x => x !== s) : [...v, s]))
  const send = async () => {
    setBusy(true); setErr('')
    const b = new FormData()
    for (const [k, v] of Object.entries({ job_id: job.id, ...f, available: slots.join(','), answers: JSON.stringify(answers), work_ok: work, over_18: adult, turnstile_token: bot })) b.set(k, v)
    if (file) b.set('file', file)
    try {
      const r = await fetch('/api/public/jobs/' + slug, { method: 'POST', body: b }), j = await r.json().catch(() => ({})) as { link?: string; error?: string }
      if (r.ok && j.link) { window.scrollTo(0, 0); done(j.link) } else setErr(j.error ?? 'That did not send. Try again.')
    } catch { setErr('That did not send: the connection dropped. Try again.') } finally { setBusy(false) }
  }
  return (
    <section style={pCard} aria-label="Apply">
      <button type="button" onClick={back} style={{ minHeight: 44, background: 'none', border: 'none', padding: 0, color: T.muted, fontSize: 15, fontFamily: 'inherit', cursor: 'pointer' }}>← Back to the job</button>
      <h2 style={{ fontWeight: 700, fontSize: 20, margin: '2px 0 0' }}>{job.title}</h2>
      {inp('name', 'Your name', { autoComplete: 'name', maxLength: 100 })}{inp('phone', 'Phone', { type: 'tel', autoComplete: 'tel' })}{inp('email', 'Email', { type: 'email', autoComplete: 'email' })}
      <label style={pLab}>Tell us about the work you have done and why you want this job<textarea value={f.about} rows={5} maxLength={2000} onChange={e => setF(v => ({ ...v, about: e.target.value }))} style={{ ...pField, resize: 'vertical' }} /></label>
      <p style={{ ...pLab, marginBottom: 6 }}>When can you work?</p>
      <div style={{ display: 'grid', gridTemplateColumns: '44px repeat(3, 1fr)', gap: 6, alignItems: 'center' }}>
        {DAYS.map(d => [<b key={d} style={{ fontSize: 15 }}>{DAY_WORDS[d]}</b>, ...PARTS.map(p => { const s = `${d}-${p}`, on = slots.includes(s); return <button key={s} type="button" aria-pressed={on} aria-label={`${DAY_WORDS[d]} ${PART_WORDS[p].toLowerCase()}`} onClick={() => flip(s)} style={{ minHeight: 44, borderRadius: 10, border: `1.5px solid ${on ? T.green : T.line}`, background: on ? T.green : '#fff', color: on ? '#fff' : T.ink, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', padding: 0 }}>{PART_WORDS[p]}</button> })])}
      </div>
      {job.questions.map(q => <label key={q.id} style={pLab}>{q.text}<textarea value={answers[q.id] ?? ''} rows={3} maxLength={1000} onChange={e => setAnswers(v => ({ ...v, [q.id]: e.target.value }))} style={{ ...pField, resize: 'vertical' }} /></label>)}
      <p style={{ ...pLab, marginBottom: 0 }}>Are you allowed to work in Australia?</p><Pick on={work === 'yes'} name="work" onPick={() => setWork('yes')}>Yes</Pick><Pick on={work === 'no'} name="work" onPick={() => setWork('no')}>Not yet, or not sure</Pick>
      {job.over_18 && <><p style={{ ...pLab, marginBottom: 0 }}>Are you 18 or over?</p><Pick on={adult === 'yes'} name="adult" onPick={() => setAdult('yes')}>Yes</Pick><Pick on={adult === 'no'} name="adult" onPick={() => setAdult('no')}>No</Pick></>}
      <p style={{ ...pLab, marginBottom: 6 }}>Résumé (optional)</p>
      <CatchInput accept="application/pdf,image/jpeg,image/png" aria-label="Résumé" onChange={e => setFile(e.target.files?.[0] ?? null)} />
      {file && <p style={pText}>{file.name}</p>}
      <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.5, marginTop: 14 }}>What you send goes to {business} to decide on this job, and to nobody else. You do not need to tell us your age, background, health or family. {aiOn ? 'Software may be used to point out what you wrote about each thing we are looking for. It does not score or rank anyone, and it decides nothing. ' : ''}A person decides. To have your application removed, contact {business}.</p>
      <TurnstileWidget onToken={setBot} />
      {err && <p role="alert" style={{ ...pText, color: T.red, fontWeight: 600 }}>{err}</p>}
      <Go disabled={busy || f.name.trim().length < 2 || !f.email || !f.phone || !work || (job.over_18 && !adult)} onClick={() => void send()}>{busy ? 'Sending…' : 'Send my application'}</Go>
    </section>
  )
}
