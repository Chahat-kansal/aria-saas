import { createHmac, timingSafeEqual } from 'crypto'

/**
 * PARITY-12 P4 — webhook signature checks for the inbound channels. Pure, unit-tested against Svix's own
 * published algorithm (docs.svix.com/receiving/verifying-payloads/how-manual, read 21 Dec 2026): sign
 * `${svix-id}.${svix-timestamp}.${rawBody}` with HMAC-SHA256 under the base64 key after `whsec_`, compare
 * in constant time against any `v1,<sig>` in the space-separated `svix-signature`. Resend signs this way.
 */
export const SVIX_TOLERANCE_SECONDS = 5 * 60

export function verifySvix(rawBody: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const { id, timestamp, signature } = headers
  if (!id || !timestamp || !signature || !secret) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > SVIX_TOLERANCE_SECONDS) return false
  let key: Buffer
  try { key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64') } catch { return false }
  if (key.length === 0) return false
  const expected = createHmac('sha256', key).update(id + '.' + timestamp + '.' + rawBody).digest()
  for (const part of signature.split(' ')) {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig) continue
    let got: Buffer
    try { got = Buffer.from(sig, 'base64') } catch { continue }
    if (got.length === expected.length && timingSafeEqual(got, expected)) return true
  }
  return false
}

/** Shared-secret check (ClickSend / WhatsApp provider webhooks), constant time. Fails closed with no secret. */
export function secretMatches(provided: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !provided) return false
  const a = Buffer.from(provided), b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * The receiving service's sender-authentication verdict → may we trust the From address?
 * DMARC fail is a hard no; otherwise DKIM or SPF must PASS. A missing verdict (older mail) is NOT trusted.
 */
export function emailAuthenticated(auth: { spf?: string | null; dkim?: string | null; dmarc?: string | null } | null | undefined): boolean {
  if (!auth) return false
  if (auth.dmarc === 'fail') return false
  return auth.dkim === 'pass' || auth.spf === 'pass'
}

/** The new text of a reply email: quoted history and signatures dropped. */
export function newEmailText(text: string): string {
  const lines = (text ?? '').replace(/\r/g, '').split('\n')
  const out: string[] = []
  for (const l of lines) {
    if (/^On .+wrote:\s*$/.test(l) || /^-{2,}\s*Original Message/i.test(l) || /^From: /.test(l) || /^--\s*$/.test(l) || /^Sent from my /i.test(l)) break
    if (/^>/.test(l)) continue
    out.push(l)
  }
  return out.join('\n').trim().slice(0, 2_000)
}
