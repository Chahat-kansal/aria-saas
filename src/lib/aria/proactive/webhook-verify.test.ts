import { describe, it, expect } from 'vitest'
import { createHmac } from 'crypto'
import { verifySvix, secretMatches, emailAuthenticated, newEmailText } from './webhook-verify'

const KEY = Buffer.from('a-test-signing-key-32-bytes-long!').toString('base64')
const SECRET = 'whsec_' + KEY
const sign = (id: string, ts: string, body: string) => 'v1,' + createHmac('sha256', Buffer.from(KEY, 'base64')).update(id + '.' + ts + '.' + body).digest('base64')

describe('PARITY-12 P4 · Svix (Resend) signature', () => {
  const body = '{"type":"email.received","data":{"email_id":"e1"}}'
  const now = 1_766_300_000
  it('a correct signature passes; any change to the body fails', () => {
    const sig = sign('msg_1', String(now), body)
    expect(verifySvix(body, { id: 'msg_1', timestamp: String(now), signature: 'v1,bogus ' + sig }, SECRET, now)).toBe(true)
    expect(verifySvix(body.replace('e1', 'e2'), { id: 'msg_1', timestamp: String(now), signature: sig }, SECRET, now)).toBe(false)
  })
  it('a replay outside 5 minutes fails; a missing header fails', () => {
    const sig = sign('msg_1', String(now), body)
    expect(verifySvix(body, { id: 'msg_1', timestamp: String(now), signature: sig }, SECRET, now + 301)).toBe(false)
    expect(verifySvix(body, { id: null, timestamp: String(now), signature: sig }, SECRET, now)).toBe(false)
  })
})

describe('PARITY-12 P4 · shared secrets and email authentication', () => {
  it('secretMatches fails closed', () => {
    expect(secretMatches('abc', undefined)).toBe(false)
    expect(secretMatches(null, 'abc')).toBe(false)
    expect(secretMatches('abc', 'abc')).toBe(true)
    expect(secretMatches('abd', 'abc')).toBe(false)
  })
  it('DMARC fail is a no; DKIM or SPF pass is a yes; no verdict is a no', () => {
    expect(emailAuthenticated({ spf: 'pass', dkim: 'pass', dmarc: 'fail' })).toBe(false)
    expect(emailAuthenticated({ spf: 'fail', dkim: 'pass', dmarc: 'pass' })).toBe(true)
    expect(emailAuthenticated({ spf: 'gray', dkim: 'unknown', dmarc: 'unknown' })).toBe(false)
    expect(emailAuthenticated(null)).toBe(false)
  })
  it('a reply email keeps only the new text', () => {
    expect(newEmailText('How did we go?\n\nOn Mon, 21 Dec 2026 Aria wrote:\n> Your week...')).toBe('How did we go?')
  })
})
