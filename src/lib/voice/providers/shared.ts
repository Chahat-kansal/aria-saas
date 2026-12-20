/**
 * VOICE-1 — helpers every speech adapter shares. Kept tiny and pure.
 */

/** Clamp a requested speaking rate to 0.7–1.5 (Deepgram's documented range; the narrowest here). */
export function clampSpeed(speed: number | null | undefined): number {
  const n = Number(speed)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.round(Math.min(1.5, Math.max(0.7, n)) * 100) / 100
}

/**
 * A provider's error, made safe to surface: the HTTP status and at most 160 characters of the
 * provider's own message. Never headers, never the request — so a key can never ride out on it.
 */
export async function safeProviderMessage(res: Response, fallback: string): Promise<string> {
  let detail = ''
  try {
    const t = await res.text()
    try {
      const j = JSON.parse(t) as Record<string, unknown>
      const m = j.err_msg ?? j.message ?? j.error ?? (j.detail as Record<string, unknown> | undefined)?.message ?? j.detail
      detail = typeof m === 'string' ? m : ''
    } catch { detail = t }
  } catch { detail = '' }
  detail = detail.replace(/\s+/g, ' ').trim().slice(0, 160)
  return fallback + ' (HTTP ' + res.status + (detail ? ': ' + detail : '') + ')'
}

/** The response body as a stream; a body-less response becomes an empty stream, never a crash. */
export function toStream(res: Response): ReadableStream<Uint8Array> {
  if (res.body) return res.body
  return new ReadableStream<Uint8Array>({ start(c) { c.close() } })
}

/** Escape text for XML (SSML, Plivo XML). */
export function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}
