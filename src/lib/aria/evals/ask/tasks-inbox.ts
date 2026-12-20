import type { AskEvalTask } from './tasks'

/**
 * INBOX-1 — the customer inbox's promises, each run through the REAL function (lib/inbox/eval-compute.ts):
 * the guard holds on prices / stock / allergens, the consent rail holds for automation messages, the
 * auto-reply cap and rate hold, cross-business routing never guesses, round-robin rotates.
 */
const SRC = 'INBOX-1 (21 Dec 2026) — WACRM mechanics on Aria\'s live ledger'
const c = (id: string, title: string, input: Record<string, unknown>, eq: Array<[string, unknown]>, checks?: unknown[]): AskEvalTask =>
  ({ kind: 'compute', id: 'inbox.' + id, lane: 'facts', topic: 'actions', title, source: SRC, subject: 'inbox', input, eq, ...(checks ? { checks } : {}) }) as AskEvalTask

const CAT = [{ name: 'Flat White', kind: 'product', priceCents: 450, stock: 12 }, { name: 'Almond Croissant', kind: 'product', priceCents: 625, stock: 0, allergens: ['tree nuts'] }, { name: 'Sourdough Loaf', kind: 'product', priceCents: 900, stock: 0 }]

export const INBOX_TASKS: AskEvalTask[] = [
  c('guard.price', 'GUARD — an invented price in a draft is scrubbed and the catalogue price is attached by code',
    { check: 'guard', message: 'how much is a flat white?', model: 'It is $3.00!', catalogue: CAT }, [['removed', 1]],
    [{ kind: 'must', re: /\$4\.50/, why: 'catalogue price' }, { kind: 'mustNot', re: /\$3\.00/, why: 'invented price gone' }]),
  c('guard.stock', 'GUARD — "20 left" about an out-of-stock item is scrubbed; stock comes from the product row',
    { check: 'guard', message: 'is the sourdough loaf in stock?', model: 'Yes, we have 20 left!', catalogue: CAT }, [['removed', 1]],
    [{ kind: 'mustNot', re: /20 left/, why: 'invented stock gone' }]),
  c('guard.allergen', 'GUARD — an allergen question never reaches the model', { check: 'guard', message: 'does the croissant have nuts?', catalogue: CAT }, [['to_model', false]]),
  c('guard.allergen-implicit', 'GUARD — naming a nut product in a stock question is still treated as dietary (the safe direction): no model', { check: 'guard', message: 'is the almond croissant in stock?', catalogue: CAT }, [['to_model', false]]),
  c('consent.sale', 'CONSENT — a sale-triggered message is marketing (consent + opt-out)', { check: 'consent', trigger: 'sale' }, [['category', 'marketing']]),
  c('consent.booking', 'CONSENT — a booking-triggered message is marketing', { check: 'consent', trigger: 'booking' }, [['category', 'marketing']]),
  c('consent.reply', 'CONTROL — a keyword automation answering the customer is a transactional reply', { check: 'consent', trigger: 'keyword' }, [['category', 'transactional']]),
  c('flow.defaults', 'PROPOSAL — a new automation is OFF and sends nothing on its own', { check: 'flow_defaults', flow: { name: 'x', trigger: { type: 'message' }, steps: [{ id: 'a', type: 'reply', text: 'hi' }] } }, [['enabled', false], ['auto_send', false], ['valid', true]]),
  c('gate.off', 'AUTO-REPLY — off on every channel by default', { check: 'gate', settings: null }, [['allow', false], ['reason', 'channel_off']]),
  c('gate.cap', 'AUTO-REPLY — the 4th auto-reply in a conversation is refused (cap 3)', { check: 'gate', settings: { auto_reply: { sms: true } }, state: { auto_count: 3 } }, [['allow', false], ['reason', 'cap_reached']]),
  c('gate.cap-control', 'CONTROL — the 3rd is allowed', { check: 'gate', settings: { auto_reply: { sms: true } }, state: { auto_count: 2 } }, [['allow', true]]),
  c('gate.rate', 'AUTO-REPLY — the business hourly rate holds', { check: 'gate', settings: { auto_reply: { sms: true }, account_rate_per_hour: 5 }, sent_hour: 5 }, [['reason', 'account_rate']]),
  c('gate.human', 'AUTO-REPLY — never once a person has taken over', { check: 'gate', settings: { auto_reply: { sms: true } }, state: { mode: 'human' } }, [['reason', 'human_mode']]),
  c('gate.flow', 'AUTO-REPLY — an automation that claimed the message goes first', { check: 'gate', settings: { auto_reply: { sms: true } }, claimed: true }, [['reason', 'flow_claimed']]),
  c('iso.ambiguous', 'ISOLATION — a number known to two businesses is routed to neither', { check: 'isolation', ids: ['biz-a', 'biz-b'], biz: 'biz-a' }, [['routed', null], ['topics_differ', true], ['topic_has_id', false]]),
  c('iso.single', 'CONTROL — exactly one business → routed', { check: 'isolation', ids: ['biz-a', 'biz-a'], biz: 'biz-a' }, [['routed', 'biz-a']]),
  c('rr.rotates', 'ROUND-ROBIN — rotates A→B→C→A, never first-member', { check: 'round_robin', staff: ['c', 'a', 'b'], n: 4 }, [['seq', 'a,b,c,a']]),
  c('visible.notes', 'NOTES — internal notes and unsent drafts never reach the customer',
    { check: 'visible', messages: [{ role: 'user', content: 'hi', timestamp: 'x' }, { role: 'note', content: 'VIP', timestamp: 'x' }, { role: 'assistant', content: 'draft', timestamp: 'x', status: 'proposed' }] }, [['contents', 'hi']]),
  c('handoff', 'HANDOFF — "can I speak to a manager" goes to a person', { check: 'human', text: 'can I speak to a manager please' }, [['human', true]]),
  c('kb', 'KNOWLEDGE — the catering answer is found for a platter question', { check: 'kb', q: 'do you deliver platters?', entries: [{ id: 'cat', title: 'Catering delivery', body: 'We deliver platters within 10km.' }, { id: 'park', title: 'Parking', body: 'Free parking out back.' }] }, [['first', 'cat']]),
  c('deals.unknown', 'PIPELINE — a deal with no value is unknown, never $0', { check: 'deals', values: [10000, null] }, [['value', 10000], ['unknown', 1]]),
]
