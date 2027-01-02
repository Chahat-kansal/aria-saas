export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { parseForm, validateBody, zFormFile } from '@/lib/api/validate'
import { limit } from '@/lib/rate-limit'
import { checkSpendAllowed } from '@/lib/aria/cost-guard'
import { forAria, forStaff } from '@/lib/aria/skills/checklist'
import { readChecklist } from '@/lib/aria/skills/checklist-read'
import { readChecklistPhoto } from '@/lib/aria/skills/checklist-photo'
import { saveTaughtSkill } from '@/lib/aria/skills/taught'
import { MOST_LISTS, normaliseLists } from '@/lib/staff/job-lists'
import { readTeamSettings, saveWorkRules } from '@/lib/staff/team-settings'

/**
 * S2-2 — the owner only.
 *   POST multipart { file }                       → { name, steps } read from a photo. The only part that costs anything: behind the day's spending limit.
 *   PUT  { name, steps, to: 'aria' }              → steps Aria follows when the owner types /name
 *   PUT  { name, steps, to: 'staff', when }       → one more job list on the staff app. The lists already there are kept.
 * Pasted words are split on the page, by the same code. Nothing is saved by reading.
 */
const Form = z.object({ file: zFormFile.optional() }).passthrough(), TYPES = ['image/jpeg', 'image/png', 'image/webp'], MAX = 5 * 1024 * 1024
const Save = z.object({ name: z.string().max(60), steps: z.array(z.string().max(400)).max(60), to: z.enum(['aria', 'staff']), when: z.enum(['open', 'close', 'every']).nullish() })

export const POST = withBusinessContext('aria/checklist', async (req, _c, { businessId }) => {
  const f = await parseForm(req, Form); if ('error' in f) return f.error
  const file = f.form?.get('file')
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Choose a photo.' }, { status: 400 })
  if (!TYPES.includes(file.type)) return NextResponse.json({ error: 'Only JPEG, PNG or WebP photos can be read.' }, { status: 400 })
  if (file.size > MAX) return NextResponse.json({ error: 'That photo is too large. Keep it under 5 MB.' }, { status: 400 })
  const rl = await limit('checklist:photo:' + businessId, { requests: 10, window: '1 h', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ error: 'Several photos were read just now. Try again in an hour, or paste the words.' }, { status: 429 })
  const may = await checkSpendAllowed(businessId, 'chat', 1)
  if (!may.allowed) return NextResponse.json({ error: (may.reason ?? 'The AI limit for today has been reached.') + ' You can still paste the words.' }, { status: 429 })
  const r = await readChecklistPhoto(Buffer.from(await file.arrayBuffer()).toString('base64'), file.type, businessId)
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 422 })
  const list = readChecklist(r.text)
  return list.steps.length ? NextResponse.json(list) : NextResponse.json({ error: 'No steps could be read in that photo. Paste the words instead.' }, { status: 422 })
})

export const PUT = withBusinessContext('aria/checklist', async (req, _c, { businessId }) => {
  const b = await validateBody(req, Save); if ('error' in b) return b.error
  const { name, steps, to, when } = b.data
  if (to === 'aria') {
    const a = forAria(name, steps); if ('error' in a) return NextResponse.json({ error: a.error }, { status: 422 })
    const s = await saveTaughtSkill(businessId, a.spec, null)
    return s.ok ? NextResponse.json({ ok: true, slash: s.slash }) : NextResponse.json({ error: s.reason }, { status: 422 })
  }
  const a = forStaff(name, steps); if ('error' in a) return NextResponse.json({ error: a.error }, { status: 422 })
  if (!when) return NextResponse.json({ error: 'Say whose list it is.' }, { status: 422 })
  const cur = await readTeamSettings(businessId)
  if (!cur.readable) return NextResponse.json({ error: 'The staff lists could not be read, so nothing was changed. Try again.' }, { status: 500 })
  if (cur.job_lists.length >= MOST_LISTS) return NextResponse.json({ error: `There are ${MOST_LISTS} staff lists already. Remove one in Staff, Rules first.` }, { status: 422 })
  if (cur.job_lists.some(l => l.name.toLowerCase() === name.trim().slice(0, 40).toLowerCase())) return NextResponse.json({ error: 'There is a staff list with this name. Give this one another name.' }, { status: 422 })
  await saveWorkRules(businessId, { lists: normaliseLists([...cur.job_lists, { id: randomUUID().slice(0, 8), name: name.trim(), when, items: a.items.map(t => ({ id: randomUUID().slice(0, 8), title: t })) }]) })
  return NextResponse.json({ ok: true })
})
