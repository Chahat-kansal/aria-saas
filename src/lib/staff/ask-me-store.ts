/** TEAM-2 — answers one staff member's question from their own records (ask-me.ts has the rules). The question is not stored. Server only. */
import { callModel } from '@/lib/ai/gateway'
import { hasAllergenContent } from '@/lib/aria/language/staff-translate'
import { limit } from '@/lib/rate-limit'
import { answer, CANT, picked, PICK_PROMPT, refuse, REFUSED, understand, type Answer, type Asked, type AskData } from './ask-me'
import { payFor } from './cover'
import { staffView } from './early-pay-store'
import { myPayslips } from './my-payslips'
import type { PortalIdentity } from './portal'
import { ASKS_PRICE, isHowTo, type HowTo } from './how-to'
import { howTo, itemPage } from './how-to-store'
import { loadHome } from './portal-home'
import { pagesFor } from './handbook'
import { loadHandbook } from './handbook-store'
import { teamOf } from './team-papers-store'

export const MODEL_ASKS_A_DAY = 15
/** Only when the rules cannot place it. It sorts; it never answers. Any failure is simply "not understood". */
async function sortIt(me: PortalIdentity, q: string): Promise<Asked | null> {
  try {
    if (!(await limit(`staff-ask:${me.staff_member_id}`, { requests: MODEL_ASKS_A_DAY, window: '1 d', whenDown: 'refuse' })).ok) return null
    const r = await callModel({ businessId: me.business_id, agentKey: 'intent_classifier', role: 'chat', model: 'haiku', systemPrompt: PICK_PROMPT, userPrompt: q, maxTokens: 60, temperature: 0, requestSummary: 'staff_ask_me' })
    return r.ok ? picked(r.raw) : null
  } catch (e) { console.error('[ask-me] not sorted:', (e as Error).message); return null }
}

/** Only to sort the question; the answer itself uses the venue's own day. */
const dayOfNow = (now: Date) => now.toISOString().slice(0, 10)

export async function askMe(me: PortalIdentity, question: string, now = new Date()): Promise<Answer & Partial<HowTo>> {
  const q = question.trim().slice(0, 200), team = await teamOf(me.business_id)
  const why = refuse(q, team.filter(p => p.id !== me.staff_member_id).map(p => p.first), hasAllergenContent)
  // M217 — what an item has in it, costs or has left is the owner's own record, never a model's word and never a page's.
  if (why === 'allergen' || ASKS_PRICE.test(q)) { const t = why ?? 'shop'; return { text: REFUSED[t], link: await itemPage(me.business_id, q) } }
  const today = dayOfNow(now), topic = understand(q, today)?.topic ?? null
  // How things are done here. A question that is also about them ("how do I ask for leave") goes to their own records first.
  if (isHowTo(q) && (!topic || ['jobs', 'policies', 'hours', 'shifts'].includes(topic))) return howTo(me, q, MODEL_ASKS_A_DAY)
  if (why) return { text: REFUSED[why], link: null }
  const home = await loadHome(me, now), asked = understand(q, home.today) ?? (await sortIt(me, q))
  if (!asked) return { text: CANT, link: null }
  const x = [me.business_id, me.staff_member_id] as const, t = asked.topic
  const data: AskData = {
    home,
    pay: t === 'pay' ? await payFor(...x, home.shifts.map(s => ({ id: s.shift_id, start: s.start_time, end: s.end_time, break_minutes: s.break_minutes, role: s.role }))) : new Map(),
    wallet: t === 'pay_day' ? await staffView(...x, now) : null,
    slip: t === 'super' || t === 'pay_slip' ? (await myPayslips(...x))[0] ?? null : null,
    policies: t === 'policies' ? pagesFor(await loadHandbook(me.business_id), me.staff_member_id).filter(p => p.must_read).map(p => ({ title: p.title, read: !!p.read_at })) : null,
  }
  return answer(asked, data)
}
