export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60 // a draft is one cheap-tier call

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { activeStaff, getThread, linkCustomer, patchThreadState } from '@/lib/inbox/store'
import { addNote, discardProposal, replyAsPerson, threadStateOf } from '@/lib/inbox/service'
import { channelOf, pingInbox } from '@/lib/inbox/channels'
import { whatsappWindowOpen } from '@/lib/inbox/pure'
import { draftReply } from '@/lib/inbox/copilot'
import { kbFor } from '@/lib/inbox/after-ingest'
import { runConversationFlows } from '@/lib/inbox/flow-runner'
import type { ThreadState } from '@/lib/inbox/types'

type Ctx = { params: { id: string } }
const UUID = /^[0-9a-f-]{36}$/i

/** INBOX-1 P1 — one conversation: read (marks it read), change its state, reply / note / act on a proposal. */
async function _GET(_req: Request, { params }: Ctx, { businessId }: BusinessContext) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const row = await getThread(businessId, params.id)
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const state = await patchThreadState(businessId, row.id, () => ({ last_read_at: new Date().toISOString() }))
  const customer = await linkCustomer(businessId, { phone: row.visitor_phone, email: row.visitor_email })
  const channel = channelOf(row)
  return NextResponse.json({
    thread: { id: row.id, channel, visitor_id: row.visitor_id, name: row.visitor_name, phone: row.visitor_phone, email: row.visitor_email, booking_id: row.booking_id, messages: row.messages },
    state,
    customer,
    whatsapp_window_open: channel === 'whatsapp' ? whatsappWindowOpen(row.messages, new Date()) : null,
  })
}

const Patch = z.object({
  status: z.enum(['open', 'pending', 'closed']).optional(),
  assignee: z.string().uuid().nullable().optional(),
  mode: z.enum(['ai', 'human']).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  handoff_note: z.string().max(500).nullable().optional(),
})

async function _PATCH(req: Request, { params }: Ctx, { businessId }: BusinessContext) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const v = await validateBody(req, Patch)
  if ('error' in v) return v.error
  const row = await getThread(businessId, params.id)
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (v.data.assignee) {
    // Only a staff member of THIS business can be given the conversation.
    const staff = await activeStaff(businessId)
    if (!staff.some(s => s.id === v.data.assignee)) return NextResponse.json({ error: 'Not a staff member of this business' }, { status: 400 })
  }
  const patch: Partial<ThreadState> = {}
  if (v.data.status) patch.status = v.data.status
  if (v.data.assignee !== undefined) patch.assignee = v.data.assignee
  if (v.data.mode) { patch.mode = v.data.mode; if (v.data.mode === 'ai') { patch.auto_count = 0; patch.handoff_note = null } }
  if (v.data.tags) patch.tags = [...new Set(v.data.tags.map(t => t.toLowerCase()))]
  if (v.data.handoff_note !== undefined) patch.handoff_note = v.data.handoff_note
  const before = await threadStateOf(businessId, row.id)
  const state = await patchThreadState(businessId, row.id, () => patch)
  await pingInbox(businessId, row.id)
  // INBOX-1 P4 — a tag added by a person starts any "tag" automation for it.
  const added = (patch.tags ?? []).filter(t => !before.tags.includes(t))
  for (const tag of added) {
    await runConversationFlows({ businessId, threadId: row.id, channel: channelOf(row), text: '', created: false, customerId: state.customer_id, name: row.visitor_name, tags: state.tags, tag })
      .catch(e => console.error('[inbox] tag automations failed:', (e as Error).message))
  }
  return NextResponse.json({ state })
}

const Act = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reply'), text: z.string().trim().min(1).max(4_000), proposal_id: z.string().uuid().optional() }),
  z.object({ action: z.literal('note'), text: z.string().trim().min(1).max(4_000) }),
  z.object({ action: z.literal('discard'), message_id: z.string().uuid() }),
  // INBOX-1 P2 — a grounded draft for the person to edit and send (nothing is sent or stored).
  z.object({ action: z.literal('draft') }),
])

async function _POST(req: Request, { params }: Ctx, { businessId }: BusinessContext) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const v = await validateBody(req, Act)
  if ('error' in v) return v.error
  const row = await getThread(businessId, params.id)
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const body = v.data
  if (body.action === 'note') return NextResponse.json({ thread: { messages: (await addNote(businessId, row.id, body.text, {})).messages } })
  if (body.action === 'draft') {
    const last = [...row.messages].reverse().find(m => m.role === 'user')
    const draft = await draftReply({ businessId, messages: row.messages, kb: await kbFor(businessId, String(last?.content ?? '')) })
    if (!draft.ok) return NextResponse.json({ error: draft.error === 'no_customer_message' ? 'There is no customer message to reply to yet' : 'Aria could not draft a reply just now' }, { status: 422 })
    return NextResponse.json({ draft: { text: draft.text, dietary: draft.dietary, grounded: draft.facts } })
  }
  if (body.action === 'discard') return NextResponse.json({ thread: { messages: (await discardProposal(businessId, row.id, body.message_id)).messages } })
  if (body.proposal_id && !row.messages.some(m => m.id === body.proposal_id && m.status === 'proposed')) {
    return NextResponse.json({ error: 'That draft was already sent or discarded' }, { status: 409 })
  }
  const out = await replyAsPerson({ businessId, threadId: row.id, text: body.text, by: 'owner', proposalId: body.proposal_id ?? null })
  const state = await threadStateOf(businessId, row.id)
  return NextResponse.json({ thread: { messages: out.row.messages }, outcome: out.outcome, state })
}

export const GET = withBusinessContext('inbox/thread', _GET)
export const PATCH = withBusinessContext('inbox/thread', _PATCH)
export const POST = withBusinessContext('inbox/thread', _POST)
