import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FetchLike } from '../types'
import { VoiceProviderError } from '../types'
import { safeProviderMessage, xmlEscape } from '../providers/shared'
import { recordingAllowed } from './recording-consent'
import type { PlaceCallInput, PlaceCallResult, TelephonyProvider, WebhookInput } from './types'

/**
 * VOICE-1 PHASE 4 — PLIVO (AU voice). Inert without PLIVO_AUTH_ID + PLIVO_AUTH_TOKEN.
 *
 * Read 20 Dec 2026:
 *   Outbound   POST https://api.plivo.com/v1/Account/{auth_id}/Call/  from, to, answer_url, answer_method,
 *              time_limit → {message:'call fired', request_uuid, api_id}. Auth: the SDK uses
 *              auth_id/auth_token; HTTP Basic is the REST form (the page shows SDK calls only — UNVERIFIED
 *              that raw Basic is accepted, though it is Plivo's long-standing REST auth).
 *   <GetInput> inputType="speech", language (en-AU listed), executionTimeout 5–60, speechEndTimeout,
 *              action POSTed with Speech, SpeechConfidenceScore, InputType, BilledAmount.
 *   <Speak>    voice WOMAN|MAN, language en-AU supported.
 *   Signature  X-Plivo-Signature-V3 (+ -Nonce): HMAC-SHA256(auth_token, <url>[sorted params].<nonce>),
 *              base64, comma-separated when several tokens are active. The docs page contradicts itself
 *              on separators, so `plivoV3BaseString` is a PORT of the official plivo-node SDK's
 *              `lib/utils/v3Security.js` (read from GitHub 20 Dec 2026), not of the prose.
 *
 * CALL RECORDING: never. No XML built here contains <Record> while recordingAllowed() is false
 * (recording-consent.ts) — and nothing here builds a <Record> element at all yet.
 */

const API = 'https://api.plivo.com/v1/Account/'

// ── Signature (ported from plivo-node v3Security.js) ──────────────────────────────────────────

function sortedQueryString(params: Record<string, string[]>): string {
  const out: string[] = []
  for (const k of Object.keys(params).sort()) for (const v of [...params[k]].sort()) out.push(k + '=' + v)
  return out.join('&')
}
function sortedParamsString(params: Record<string, string>): string {
  return Object.keys(params).sort().map(k => k + params[k]).join('')
}

/** The exact string Plivo signs. GET: URL with its query sorted. POST: base URL + sorted params. */
export function plivoV3BaseString(method: 'GET' | 'POST', uri: string, params: Record<string, string>): string {
  const u = new URL(uri)
  const base = u.protocol + '//' + u.host + u.pathname
  const query: Record<string, string[]> = {}
  u.searchParams.forEach((v, k) => { (query[k] ??= []).push(v) })
  if (method === 'GET') {
    for (const [k, v] of Object.entries(params)) (query[k] ??= []).push(v)
    const q = sortedQueryString(query)
    return q ? base + '?' + q : base
  }
  const emptyPost = Object.keys(params).length === 0
  const q = sortedQueryString(query)
  let url = base
  if (q.length > 0 || !emptyPost) url += '?' + q
  if (q.length > 0 && !emptyPost) url += '.'
  return url + sortedParamsString(params)
}

export function plivoV3Signature(authToken: string, method: 'GET' | 'POST', uri: string, params: Record<string, string>, nonce: string): string {
  return createHmac('sha256', authToken).update(plivoV3BaseString(method, uri, params) + '.' + nonce).digest('base64')
}

export function verifyPlivoV3(authToken: string, input: WebhookInput): boolean {
  const sig = input.headers.get('x-plivo-signature-v3')
  const nonce = input.headers.get('x-plivo-signature-v3-nonce')
  if (!authToken || !sig || !nonce) return false
  const expected = Buffer.from(plivoV3Signature(authToken, input.method, input.url, input.params, nonce))
  return sig.split(',').map(s => s.trim()).some(s => {
    const got = Buffer.from(s)
    return got.length === expected.length && timingSafeEqual(got, expected)
  })
}

// ── XML ───────────────────────────────────────────────────────────────────────────────────────

export interface PlivoVoiceOpts { language: string; voice: 'WOMAN' | 'MAN' }
export const PLIVO_DEFAULT_VOICE: PlivoVoiceOpts = { language: 'en-AU', voice: 'WOMAN' }

/** Plivo's <Speak> has no documented length limit; keep each spoken turn phone-sized. */
export const PHONE_REPLY_MAX_CHARS = 700

function speak(text: string, v: PlivoVoiceOpts): string {
  return '<Speak voice="' + v.voice + '" language="' + xmlEscape(v.language) + '">' + xmlEscape(text.slice(0, PHONE_REPLY_MAX_CHARS)) + '</Speak>'
}

/** Say something, then listen for the caller's next sentence and POST it to `actionUrl`. */
export function plivoListenXml(prompt: string, actionUrl: string, v: PlivoVoiceOpts = PLIVO_DEFAULT_VOICE): string {
  assertNoRecording()
  return '<?xml version="1.0" encoding="UTF-8"?><Response>'
    + '<GetInput action="' + xmlEscape(actionUrl) + '" method="POST" inputType="speech" language="' + xmlEscape(v.language) + '" executionTimeout="15" speechEndTimeout="auto" redirect="true">'
    + speak(prompt, v)
    + '</GetInput>'
    // GetInput falls through when the caller says nothing within the timeout.
    + speak('Sorry, I didn’t hear anything. Goodbye.', v)
    + '<Hangup/></Response>'
}

/** Say something and end the call. */
export function plivoSayAndHangupXml(text: string, v: PlivoVoiceOpts = PLIVO_DEFAULT_VOICE): string {
  assertNoRecording()
  return '<?xml version="1.0" encoding="UTF-8"?><Response>' + speak(text, v) + '<Hangup/></Response>'
}

function assertNoRecording(): void {
  // There is no <Record> branch to take yet; this documents — and the test asserts — the invariant.
  if (recordingAllowed()) throw new Error('Recording consent flow not built: RECORDING_LEGAL_CONFIRMED must stay false until it is')
}

// ── Adapter ───────────────────────────────────────────────────────────────────────────────────

export function plivoProvider(authId: string | undefined, authToken: string | undefined, fetchImpl: FetchLike = fetch): TelephonyProvider {
  const available = !!authId?.trim() && !!authToken?.trim()
  return {
    id: 'plivo',
    available,
    verifyWebhook: (input: WebhookInput) => available && verifyPlivoV3(authToken as string, input),
    async placeCall(input: PlaceCallInput): Promise<PlaceCallResult> {
      if (!available) throw new VoiceProviderError('plivo', 503, 'Plivo is not connected (PLIVO_AUTH_ID / PLIVO_AUTH_TOKEN)')
      const res = await fetchImpl(API + encodeURIComponent(authId as string) + '/Call/', {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(authId + ':' + authToken).toString('base64'),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: input.from.replace(/\D/g, ''),
          to: input.to.replace(/\D/g, ''),
          answer_url: input.answerUrl,
          answer_method: 'POST',
          time_limit: input.timeLimitSec,
        }),
      })
      if (!res.ok) throw new VoiceProviderError('plivo', res.status, await safeProviderMessage(res, 'Plivo did not place the call'))
      const j = await res.json().catch(() => ({})) as { request_uuid?: string | string[] }
      const id = Array.isArray(j.request_uuid) ? j.request_uuid[0] : j.request_uuid
      if (!id) throw new VoiceProviderError('plivo', 502, 'Plivo returned no request id')
      return { requestId: id }
    },
  }
}
