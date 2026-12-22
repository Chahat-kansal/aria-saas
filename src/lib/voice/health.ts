import type { FetchLike, SpeechProviderId, VoiceEnv } from './types'
import { PROVIDER_ENV, PROVIDER_ORDER, isConfigured } from './select'

/**
 * GAPS-1 (B5) — A KEY THAT IS SET IS NOT A KEY THAT WORKS.
 *
 * Status reported presence only, so a wrong key made the page trust the server, record the owner's
 * first sentence, fail, and throw the sentence away. This asks each connected provider's free
 * "who am I" endpoint once (no audio, nothing billed) and drops a provider whose key was REFUSED from
 * routing. Only a clear refusal counts: a timeout, an outage or a key limited to speech is "unknown"
 * and stays in use, because switching off a working voice would be its own bug.
 *
 * The key goes only into the provider's own auth header. The result is a yes/no, never a value.
 */
export type VoiceHealth = 'ok' | 'refused' | 'unknown'
const TTL_MS = 10 * 60_000
const cache = new Map<SpeechProviderId, { at: number; health: VoiceHealth }>()
export function resetVoiceHealth(): void { cache.clear() }

async function probe(env: VoiceEnv, p: SpeechProviderId, f: FetchLike): Promise<VoiceHealth> {
  const signal = AbortSignal.timeout(4000)
  try {
    let r: Response
    if (p === 'elevenlabs') r = await f('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': env.ELEVENLABS_API_KEY as string }, signal })
    else if (p === 'deepgram') r = await f('https://api.deepgram.com/v1/projects', { headers: { Authorization: 'Token ' + env.DEEPGRAM_API_KEY }, signal })
    else {
      const ep = env.AZURE_SPEECH_ENDPOINT?.trim().replace(/\/$/, '')
      r = await f(ep ? ep + '/sts/v1.0/issueToken' : 'https://' + env.AZURE_SPEECH_REGION?.trim() + '.api.cognitive.microsoft.com/sts/v1.0/issueToken',
        { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY as string, 'Content-Length': '0' }, signal })
    }
    if (r.ok) return 'ok'
    if (r.status !== 401) return 'unknown'
    // A speech-only ElevenLabs key answers 401 "missing_permissions" here and still speaks fine.
    const body = await r.text().catch(() => '')
    return /missing_permissions/i.test(body) ? 'unknown' : 'refused'
  } catch { return 'unknown' }
}

export async function voiceHealth(env: VoiceEnv, f: FetchLike = fetch, now = Date.now()): Promise<Partial<Record<SpeechProviderId, VoiceHealth>>> {
  const out: Partial<Record<SpeechProviderId, VoiceHealth>> = {}
  await Promise.all(PROVIDER_ORDER.filter(p => isConfigured(env, p)).map(async p => {
    const hit = cache.get(p)
    if (hit && now - hit.at < TTL_MS) { out[p] = hit.health; return }
    const health = await probe(env, p, f)
    cache.set(p, { at: now, health })
    out[p] = health
  }))
  return out
}

/** The environment with refused providers taken out, so every existing selector routes around them. */
export function workingVoiceEnv(env: VoiceEnv, health: Partial<Record<SpeechProviderId, VoiceHealth>>): VoiceEnv {
  const out: VoiceEnv = { ...env }
  for (const p of PROVIDER_ORDER) if (health[p] === 'refused') for (const k of PROVIDER_ENV[p].required) out[k] = undefined
  return out
}
