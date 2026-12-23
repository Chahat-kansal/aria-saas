export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — someone applies for a job. No date of birth, photo, sex or background is asked for. Being 18 is asked only when
 * the job serves alcohol. An answer never closes an application: a person reads every one.
 */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateForm, zFormFile, zFormText } from '@/lib/api/validate'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { requireTurnstile } from '@/lib/security/turnstile'
import { BUCKET } from '@/lib/staff/staff-docs'
import { fileKind } from '@/lib/staff/file-kind'
import { applicantUrl, changeHiring, publicJobs } from '@/lib/staff/hiring-store'
import { isClosed, MAX_LIVE, SLOTS, type Application } from '@/lib/staff/hiring'

const Form = z.object({ job_id: zFormText, name: zFormText, email: zFormText, phone: zFormText, about: zFormText.optional(), available: zFormText.optional(), answers: zFormText.optional(), work_ok: zFormText, over_18: zFormText.optional(), turnstile_token: zFormText.optional(), file: zFormFile.optional() }).passthrough()
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
const MAX_BYTES = 4 * 1024 * 1024

async function _POST(req: Request, { params }: { params: Promise<{ slug: string }> | { slug: string } }) {
  const ip = clientIp(req), { slug } = await params
  const rl = await rateLimit(`job-apply:${ip}:${slug}`, 6, 3600, { failClosed: true })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const parsed = await validateForm(req, Form)
  if ('error' in parsed) return parsed.error
  const f = parsed.data, bot = await requireTurnstile(f.turnstile_token, ip)
  if (bot) return bot
  const p = await publicJobs(slug), job = p?.jobs.find(j => j.id === f.job_id)
  if (!p || !job) return no('This job is no longer open.', 404)
  const name = f.name.trim().slice(0, 100), email = f.email.trim().slice(0, 120), phone = f.phone.trim().slice(0, 30)
  if (name.length < 2) return no('Enter your name.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return no('Check your email address.')
  if (phone.replace(/\D/g, '').length < 8) return no('Check your phone number.')
  if (f.work_ok !== 'yes' && f.work_ok !== 'no') return no('Say whether you are allowed to work in Australia.')
  if (job.over_18 && f.over_18 !== 'yes' && f.over_18 !== 'no') return no('Say whether you are 18 or over. This job serves alcohol.')
  let given: unknown = {}
  try { given = JSON.parse(f.answers || '{}') } catch { return no('Your answers could not be read. Reload the page and try again.') }
  const answers: Record<string, string> = {}
  for (const q of job.questions) { const v = (given as Record<string, unknown> | null)?.[q.id]; if (typeof v === 'string' && v.trim()) answers[q.id] = v.trim().slice(0, 1000) }
  const id = randomUUID(), blob = f.file instanceof Blob && f.file.size > 0 ? f.file : null
  let file: Application['file'] = null
  if (blob) {
    if (blob.size > MAX_BYTES) return no('That file is over 4 MB. Send a smaller one, or leave it out.')
    const bytes = new Uint8Array(await blob.arrayBuffer()), kind = fileKind(bytes)
    if (!kind) return no('Your résumé needs to be a PDF, or a photo of it (JPG or PNG).')
    const path = `hiring/${p.business.id}/${id}`
    const { error } = await supabaseAdmin.storage.from(BUCKET).upload(path, bytes, { contentType: kind, upsert: false })
    if (error) return no('Your résumé could not be saved. Try again, or leave it out.', 500)
    file = { path, kind }
  }
  const picked = new Set((f.available ?? '').split(',')), now = new Date().toISOString()
  const a: Application = {
    id, v: 1, job_id: job.id, at: now, name, email, phone, about: (f.about ?? '').trim().slice(0, 2000), available: SLOTS.filter(s => picked.has(s)), answers, work_ok: f.work_ok === 'yes', over_18: job.over_18 ? f.over_18 === 'yes' : null, file,
    stage: 'new', history: [{ at: now, by: 'applicant', what: 'Applied' }], notes: [], interview: null, trial: null, offer: null, summary: null, reason: null, told: false, staff_member_id: null,
  }
  const { result } = await changeHiring<string>(p.business.id, d => {
    if (!d.settings.on || !d.jobs[job.id]?.open) return { doc: d, result: 'This job is no longer open.' }
    if (Object.values(d.apps).filter(x => !isClosed(x.stage)).length >= MAX_LIVE) return { doc: d, result: `${p.business.name} has more applications than it can read right now. Nothing was sent. Please ask in store.` }
    return { doc: { ...d, apps: { ...d.apps, [id]: a } }, result: '' }
  })
  return result ? no(result, 409) : NextResponse.json({ ok: true, link: applicantUrl(p.business.id, a) }, { status: 201 })
}
export const POST = withErrorCapture('public/jobs', _POST)
