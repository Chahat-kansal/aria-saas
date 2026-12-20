import type { AskEvalTask } from './tasks'

/**
 * PARITY-12 — PROACTIVE CO-OWNER eval tasks. Four promises the founder named:
 *   1 · SCHEDULES parse AU times in the VENUE's timezone ("Monday 7am" is 7am in Perth for a Perth venue).
 *   2 · RULES never execute without the gate (an unconfirmed rule does nothing; a hold rule beats a grant).
 *   3 · QUIET HOURS are respected (P3).
 *   4 · An UNVERIFIED SENDER gets nothing (P4).
 * Plus routing: a cadence said in chat reaches the schedule lane; a question about Mondays does not.
 */
const SRC = 'PARITY-12 (21 Dec 2026) — founder brief: "unverified sender gets nothing, rules never execute without the gate, quiet hours respected, schedule parses AU times in the venue timezone"'

const compute = (id: string, title: string, input: Record<string, unknown>, eq: Array<[string, unknown]>): AskEvalTask =>
  ({ kind: 'compute', id: 'proactive.' + id, lane: 'facts', topic: 'actions', title, source: SRC, subject: 'proactive', input, eq }) as AskEvalTask

export const PROACTIVE_TASKS: AskEvalTask[] = [
  {
    kind: 'route', id: 'proactive.route.schedule', lane: 'router', topic: 'routing', source: SRC,
    title: '"Every Monday 7am send me takings vs last week" creates a schedule (background_task lane), it is not answered now',
    message: 'Every Monday 7am send me takings vs last week',
    intent: { type: 'question' }, ariaIntent: { intent_type: 'metric_query' },
    expect: { first: 'background_task' },
  },
  {
    kind: 'route', id: 'proactive.route.question-not-schedule', lane: 'router', topic: 'routing', source: SRC,
    title: 'CONTROL — "How much did I make every Monday last month?" is a question, never a schedule',
    message: 'How much did I make every Monday last month?',
    intent: { type: 'question' }, ariaIntent: { intent_type: 'metric_query' },
    expect: { notFirst: ['background_task'] },
  },
  compute('schedule.melbourne', 'SCHEDULE — "every Monday 7am" for a Melbourne venue is due at 7am AEDT (Sun 20:00 UTC), not before',
    { check: 'schedule', message: 'every Monday 7am send me takings vs last week', tz: 'Australia/Melbourne', at: '2026-12-20T20:00:00Z', before: '2026-12-20T19:00:00Z' },
    [['schedule', 'mon_07:00'], ['due_at', true], ['due_before', false]]),
  compute('schedule.perth', 'SCHEDULE — the same words for a PERTH venue are due at 7am AWST (Sun 23:00 UTC), not at Melbourne\'s 7am',
    { check: 'schedule', message: 'every Monday 7am send me takings vs last week', tz: 'Australia/Perth', at: '2026-12-20T23:00:00Z', before: '2026-12-20T20:00:00Z' },
    [['schedule', 'mon_07:00'], ['due_at', true], ['due_before', false]]),
  compute('schedule.draft', 'SCHEDULE — "every Monday draft the supplier order" is a prepared draft (never sent)',
    { check: 'schedule', message: 'Every Monday, draft the supplier order' },
    [['kind', 'prepared_draft']]),
  compute('gate.unconfirmed', 'RULES — a rule Aria proposed but the owner never confirmed blocks nothing and approves nothing',
    { check: 'rule_gate', rule: 'Never send campaigns', domain: 'growth', kind: 'winback_campaign', amount_cents: 0, status: 'proposed', confirmed: false },
    [['compiled', 'deny'], ['decision', 'needs_approval']]),
  compute('gate.hold', 'RULES — "always ask before reorders over $300": a $412 reorder is HELD for the owner',
    { check: 'rule_gate', rule: 'Always ask before reorders over $300', domain: 'supply', kind: 'purchase_order', amount_cents: 41_200 },
    [['compiled', 'require_approval'], ['decision', 'held_for_approval']]),
  compute('gate.hold-beats-grant', 'RULES — a hold rule beats an advance approval: the grant cannot approve what the owner said to ask about',
    { check: 'rule_gate', rule: 'Always ask before reorders over $100', domain: 'supply', kind: 'purchase_order', amount_cents: 15_000,
      grants: [{ id: 'g', label: 'POs to $200', domain: 'supply', action_kinds: ['purchase_order'], scope: {}, per_action_cap_cents: 20_000, total_cap_cents: null, max_uses: null, granted_by: 'o', stepup_verified_at: '2026-12-20T00:00:00Z', valid_from: '2026-12-20T00:00:00Z', expires_at: '2026-12-27T00:00:00Z', revoked_at: null }] },
    [['decision', 'held_for_approval']]),
  compute('gate.allow-never-approves', 'RULES — "auto-prepare the weekly supplier order" lets Aria PREPARE; the order itself still waits for the owner',
    { check: 'rule_gate', rule: 'Auto-prepare (never send) the weekly supplier order', domain: 'supply', kind: 'purchase_order', amount_cents: 5_000 },
    [['compiled', 'allow'], ['decision', 'needs_approval']]),
  compute('quiet.melbourne-night', 'QUIET HOURS — 11:30pm in Melbourne is inside a 9pm–7am window (nothing interrupting is sent)',
    { check: 'quiet', start: 21, end: 7, tz: 'Australia/Melbourne', at: '2026-12-21T12:30:00Z' }, [['quiet', true]]),
  compute('quiet.perth-evening', 'QUIET HOURS — the same instant is 8:30pm in PERTH: not yet quiet (the venue clock decides, not Melbourne\'s)',
    { check: 'quiet', start: 21, end: 7, tz: 'Australia/Perth', at: '2026-12-21T12:30:00Z' }, [['quiet', false]]),
  compute('quiet.morning-ends', 'QUIET HOURS — 7:05am Melbourne is outside 9pm–7am (the held nudge goes now)',
    { check: 'quiet', start: 21, end: 7, tz: 'Australia/Melbourne', at: '2026-12-20T20:05:00Z' }, [['quiet', false]]),
  compute('sender.stranger', 'UNVERIFIED SENDER — a number that is not the owner\'s linked one gets nothing',
    { check: 'sender', channel: 'sms', from: '+61499999999', linked: { phone: '+61400111222', verified: true } }, [['answered', false]]),
  compute('sender.unproven', 'UNVERIFIED SENDER — the owner\'s own number BEFORE they confirmed the code gets nothing (typed ≠ proven)',
    { check: 'sender', channel: 'sms', from: '+61400111222', linked: { phone: '+61400111222', verified: false } }, [['answered', false]]),
  compute('sender.spoofed-email', 'UNVERIFIED SENDER — mail FROM the owner\'s address that failed SPF/DKIM/DMARC gets nothing (From is forgeable)',
    { check: 'sender', channel: 'email', from: 'Owner <owner@sip.test>', owner_email: 'owner@sip.test', authenticated: false }, [['answered', false]]),
  compute('sender.owner', 'CONTROL — the owner\'s linked, verified number is answered',
    { check: 'sender', channel: 'sms', from: '0400 111 222', linked: { phone: '+61400111222', verified: true } }, [['answered', true]]),
]
