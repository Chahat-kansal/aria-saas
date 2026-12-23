/**
 * TEAM-3 — the two outside connections pay can use, both provider-agnostic and INERT until the founder adds an account:
 *
 *   STP lodging        STP_LODGE_URL + STP_LODGE_KEY          sends the pay event data to a lodging service (a registered STP sender)
 *   Early-pay payout   EARLY_PAY_PAYOUT_URL + EARLY_PAY_PAYOUT_KEY   asks a licensed payout partner to pay an approved early payment
 *
 * With no key set, nothing leaves Aria: the owner downloads the file, or pays from the business's own bank and ticks "paid".
 * No provider is named on screen. Aria never holds or moves money itself; a payout partner, once connected, does that under
 * its own licence. Server only.
 */
export type ConnectResult = { status: 'not_connected' } | { status: 'sent'; reference: string | null } | { status: 'failed'; error: string }

const pair = (url: string | undefined, key: string | undefined) => (url && key && /^https:\/\//.test(url) ? { url, key } : null)
export const stpLodgingConnected = () => !!pair(process.env.STP_LODGE_URL, process.env.STP_LODGE_KEY)
export const payoutConnected = () => !!pair(process.env.EARLY_PAY_PAYOUT_URL, process.env.EARLY_PAY_PAYOUT_KEY)

async function send(c: { url: string; key: string } | null, body: unknown, idempotencyKey: string): Promise<ConnectResult> {
  if (!c) return { status: 'not_connected' }
  try {
    const res = await fetch(c.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${c.key}`, 'idempotency-key': idempotencyKey }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
    if (!res.ok) return { status: 'failed', error: `The service answered ${res.status}.` }
    const j = await res.json().catch(() => ({})) as { reference?: unknown; id?: unknown }
    return { status: 'sent', reference: j.reference != null ? String(j.reference) : j.id != null ? String(j.id) : null }
  } catch (e) { return { status: 'failed', error: e instanceof Error ? e.message : 'The service could not be reached.' } }
}

export const lodgeStp = (payEvent: unknown, runId: string) => send(pair(process.env.STP_LODGE_URL, process.env.STP_LODGE_KEY), payEvent, 'stp-' + runId)
export const requestPayout = (p: { request_id: string; amount_cents: number; payee_name: string; bsb: string | null; account: string | null }) => send(pair(process.env.EARLY_PAY_PAYOUT_URL, process.env.EARLY_PAY_PAYOUT_KEY), p, 'early-pay-' + p.request_id)
