export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import * as chat from '@/lib/staff/chat'
import { noticeNow } from '@/lib/staff/notices-store'

/**
 * TEAM-2 — team chat, for a staff login and (with as=owner) for the owner's own page. Who is asking is worked out here from
 * the login; nothing in the body can say it. GET is the list, or one conversation with ?thread=. POST does one thing.
 */
const Query = z.object({ as: z.string().optional(), thread: z.string().max(60).optional(), before: z.string().max(40).optional() }).passthrough()
const id = z.string().max(40)
const Body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('say'), thread: z.string().max(60), text: z.string().max(4000), must: z.string().max(200).nullish(), id: id.nullish() }).passthrough(),
  z.object({ do: z.literal('confirm'), id }).passthrough(),
  z.object({ do: z.literal('remove'), id }).passthrough(),
  z.object({ do: z.literal('translate'), id, lang: z.string().max(10) }).passthrough(),
  z.object({ do: z.literal('language'), lang: z.string().max(10) }).passthrough(),
  z.object({ do: z.literal('group'), name: z.string().max(100), members: z.array(id).max(100) }).passthrough(),
  z.object({ do: z.literal('leave_group'), id }).passthrough(),
  z.object({ do: z.literal('kudos'), to: id, words: z.string().max(400).nullish(), only: z.boolean().optional() }).passthrough(),
  z.object({ do: z.literal('mood'), score: z.number() }).passthrough(),
  z.object({ do: z.literal('poll'), title: z.string().max(300), options: z.array(z.string().max(120)).max(10), days: z.number(), decision: z.boolean().nullish() }).passthrough(),
  z.object({ do: z.literal('vote'), id, option: z.string().max(20) }).passthrough(),
  z.object({ do: z.literal('close_poll'), id }).passthrough(),
])

async function _GET(req: Request) {
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const who = await chat.chatActor(qp.params.get('as') === 'owner')
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status })
  const thread = qp.params.get('thread'), before = qp.params.get('before')
  if (!thread) return NextResponse.json(await chat.chatHome(who.actor))
  const r = await chat.openThread(who.actor, thread, before && !Number.isNaN(Date.parse(before)) ? before : null)
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status })
}

async function _POST(req: Request) {
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const who = await chat.chatActor(qp.params.get('as') === 'owner')
  if (!who.ok) return NextResponse.json({ error: who.error }, { status: who.status })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, a = who.actor
  const run = (): Promise<chat.Did> => {
    switch (b.do) {
      case 'say': return chat.say(a, b.thread, b.text, { must: b.must, id: b.id })
      case 'confirm': return chat.confirmRead(a, b.id)
      case 'remove': return chat.removeMessage(a, b.id)
      case 'translate': return chat.translateMessage(a, b.id, b.lang)
      case 'language': return chat.setLanguage(a, b.lang)
      case 'group': return chat.makeGroup(a, b.name, b.members)
      case 'leave_group': return chat.leaveGroup(a, b.id)
      case 'kudos': return chat.giveKudos(a, b.to, b.words ?? '', new Date(), b.only === true)
      case 'mood': return chat.answerMood(a, b.score)
      case 'poll': return chat.startPoll(a, b.title, b.options, b.days, b.decision === true)
      case 'vote': return chat.vote(a, b.id, b.option)
      case 'close_poll': return chat.endPoll(a, b.id)
    }
  }
  const r = await run()
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  if (b.do === 'say' || b.do === 'kudos') await noticeNow(a.business_id)
  return NextResponse.json(r)
}

export const GET = withErrorCapture('staff/portal/chat', _GET)
export const POST = withErrorCapture('staff/portal/chat', _POST)
