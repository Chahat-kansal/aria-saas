import { describe, it, expect, vi } from 'vitest'
import { createHmac } from 'node:crypto'
import { plivoV3BaseString, plivoV3Signature, verifyPlivoV3, plivoListenXml, plivoSayAndHangupXml, plivoProvider } from './plivo'
import { recordingAllowed, RECORDING_LEGAL_CONFIRMED } from './recording-consent'
import { telnyxProvider, twilioProvider } from './stubs'
import { parseNumberMap } from './status'

// VOICE-1 PHASE 4 — Plivo signature (ported from plivo-node v3Security.js), XML, recording OFF.
// MUTATION CHECK (run, see RUN-VOICE-1.md): make verifyPlivoV3 return true → the three "rejects"
// tests go red; set RECORDING_LEGAL_CONFIRMED=true → the recording tests go red.

const hdrs = (m: Record<string, string>) => ({ get: (k: string) => m[k.toLowerCase()] ?? null })

describe('Plivo V3 signature', () => {
  it('base string follows the SDK: POST with params, no query → url + "?" + sorted name+value pairs', () => {
    expect(plivoV3BaseString('POST', 'https://a.test/api/voice/plivo/answer', { To: '61390000000', From: '61400000000', CallUUID: 'u1' }))
      .toBe('https://a.test/api/voice/plivo/answer?CallUUIDu1From61400000000To61390000000')
  })
  it('POST with a query keeps the sorted query, then "." then the params', () => {
    expect(plivoV3BaseString('POST', 'https://a.test/t?n=2&c=x', { Speech: 'hi' })).toBe('https://a.test/t?c=x&n=2.Speechhi')
  })
  it('GET merges params into a sorted query', () => {
    expect(plivoV3BaseString('GET', 'https://a.test/t?b=2&a=1', {})).toBe('https://a.test/t?a=1&b=2')
  })
  it('signature = base64 HMAC-SHA256(token, base + "." + nonce)', () => {
    const base = plivoV3BaseString('POST', 'https://a.test/x', { A: '1' })
    expect(plivoV3Signature('tok', 'POST', 'https://a.test/x', { A: '1' }, 'n1')).toBe(createHmac('sha256', 'tok').update(base + '.n1').digest('base64'))
  })
  const url = 'https://a.test/api/voice/plivo/answer'
  const params = { To: '61390000000', From: '61400000000' }
  const good = plivoV3Signature('tok', 'POST', url, params, 'nonce1')
  it('accepts a valid signature, including one of several comma-separated', () => {
    expect(verifyPlivoV3('tok', { method: 'POST', url, params, headers: hdrs({ 'x-plivo-signature-v3': good, 'x-plivo-signature-v3-nonce': 'nonce1' }) })).toBe(true)
    expect(verifyPlivoV3('tok', { method: 'POST', url, params, headers: hdrs({ 'x-plivo-signature-v3': 'zzz,' + good, 'x-plivo-signature-v3-nonce': 'nonce1' }) })).toBe(true)
  })
  it('rejects a tampered parameter', () => {
    expect(verifyPlivoV3('tok', { method: 'POST', url, params: { ...params, To: '61399999999' }, headers: hdrs({ 'x-plivo-signature-v3': good, 'x-plivo-signature-v3-nonce': 'nonce1' }) })).toBe(false)
  })
  it('rejects the wrong token', () => {
    expect(verifyPlivoV3('other', { method: 'POST', url, params, headers: hdrs({ 'x-plivo-signature-v3': good, 'x-plivo-signature-v3-nonce': 'nonce1' }) })).toBe(false)
  })
  it('rejects a missing signature or nonce', () => {
    expect(verifyPlivoV3('tok', { method: 'POST', url, params, headers: hdrs({}) })).toBe(false)
  })
})

describe('Plivo XML — grounded turns, no recording', () => {
  it('listen XML is a speech GetInput in en-AU with the prompt nested and escaped', () => {
    const x = plivoListenXml('Fish & chips? <yes>', 'https://a.test/api/voice/plivo/turn?n=1&c=x')
    expect(x).toContain('inputType="speech"')
    expect(x).toContain('language="en-AU"')
    expect(x).toContain('action="https://a.test/api/voice/plivo/turn?n=1&amp;c=x"')
    expect(x).toContain('Fish &amp; chips? &lt;yes&gt;')
    expect(x).toMatch(/<\/GetInput>.*<Hangup\/><\/Response>$/)
  })
  it('recording is OFF and no XML ever contains <Record>', () => {
    expect(RECORDING_LEGAL_CONFIRMED).toBe(false)
    expect(recordingAllowed()).toBe(false)
    for (const x of [plivoListenXml('a', 'https://a.test/t'), plivoSayAndHangupXml('b')]) expect(x).not.toMatch(/<Record/i)
  })
  it('a long reply is cut to a phone-sized turn', () => {
    expect(plivoSayAndHangupXml('x'.repeat(5000)).length).toBeLessThan(900)
  })
})

describe('Plivo outbound call request', () => {
  it('inert without credentials: not available, refuses to dial, no network', async () => {
    const f = vi.fn()
    const p = plivoProvider(undefined, undefined, f)
    expect(p.available).toBe(false)
    await expect(p.placeCall({ from: '1', to: '2', answerUrl: 'https://a', timeLimitSec: 60 })).rejects.toThrow(/not connected/)
    expect(f).not.toHaveBeenCalled()
  })
  it('POSTs to /Account/{id}/Call/ with Basic auth and the documented fields', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const f = vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ message: 'call fired', request_uuid: 'req-1' }), { status: 201 }) })
    const r = await plivoProvider('MAID', 'TOK', f).placeCall({ from: '+61 3 9000 0000', to: '+61400111222', answerUrl: 'https://a.test/x', timeLimitSec: 300 })
    expect(r.requestId).toBe('req-1')
    expect(calls[0].url).toBe('https://api.plivo.com/v1/Account/MAID/Call/')
    expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Basic ' + Buffer.from('MAID:TOK').toString('base64'))
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ from: '61390000000', to: '61400111222', answer_url: 'https://a.test/x', answer_method: 'POST', time_limit: 300 })
  })
})

describe('stubs and the number map', () => {
  it('Telnyx and Twilio are interface stubs: unavailable, never verify, never dial', async () => {
    for (const p of [telnyxProvider(), twilioProvider()]) {
      expect(p.available).toBe(false)
      expect(p.verifyWebhook({ method: 'POST', url: 'https://a', params: {}, headers: hdrs({}) })).toBe(false)
      await expect(p.placeCall({ from: '1', to: '2', answerUrl: 'x', timeLimitSec: 1 })).rejects.toThrow(/stub/)
    }
  })
  it('PLIVO_NUMBER_MAP normalises numbers and rejects junk', () => {
    const bid = 'ff5055a0-c351-4ada-817a-1804961035f3'
    expect(parseNumberMap(JSON.stringify({ '+61 3 9000 0000': bid })).map.get('61390000000')).toBe(bid)
    expect(parseNumberMap('nope').error).toMatch(/not valid JSON/)
    expect(parseNumberMap(JSON.stringify({ '+61': 'not-a-uuid' })).error).toMatch(/no valid/)
    expect(parseNumberMap(undefined).map.size).toBe(0)
  })
})
