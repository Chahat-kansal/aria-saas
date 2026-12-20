/**
 * INBOX-1 — Meta WhatsApp Cloud API: webhook signature + payload parsing (pure), and the media fetch.
 * Payload shape per Meta's Cloud API webhook reference: entry[].changes[].value.{metadata.phone_number_id,
 * contacts[].{profile.name, wa_id}, messages[].{from, id, type, text.body, image|video|audio|document.{id, mime_type, caption, filename}}}.
 * Delivery `statuses` are ignored.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { InboxMedia } from './types'

export function metaSignatureValid(raw: string, header: string | null, secret: string): boolean {
  if (!header?.startsWith('sha256=')) return false
  const want = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'))
  const got = Buffer.from(header.slice(7))
  return want.length === got.length && timingSafeEqual(want, got)
}

export interface MetaInbound { phoneNumberId: string | null; from: string; name: string | null; id: string; text: string; media: InboxMedia[] }

const MEDIA_TYPES = ['image', 'video', 'audio', 'document', 'sticker'] as const

export function parseMetaWebhook(payload: unknown): MetaInbound[] {
  const out: MetaInbound[] = []
  const p = payload as { object?: string; entry?: Array<{ changes?: Array<{ value?: Record<string, unknown> }> }> }
  if (p?.object !== 'whatsapp_business_account') return out
  for (const e of p.entry ?? []) for (const c of e.changes ?? []) {
    const v = c.value ?? {}
    const pnid = (v.metadata as { phone_number_id?: string } | undefined)?.phone_number_id ?? null
    const contacts = (v.contacts as Array<{ wa_id?: string; profile?: { name?: string } }> | undefined) ?? []
    for (const m of (v.messages as Array<Record<string, unknown>> | undefined) ?? []) {
      const from = String(m.from ?? '')
      const id = String(m.id ?? '')
      if (!from || !id) continue
      const type = String(m.type ?? 'text')
      let text = ''
      const media: InboxMedia[] = []
      if (type === 'text') text = String((m.text as { body?: string } | undefined)?.body ?? '')
      else if ((MEDIA_TYPES as readonly string[]).includes(type)) {
        const md = (m[type] ?? {}) as { id?: string; mime_type?: string; caption?: string; filename?: string }
        if (md.id) media.push({ url: 'wa-media:' + md.id, type: md.mime_type ?? type, name: md.filename })
        text = md.caption ?? ''
      } else if (type === 'button') text = String((m.button as { text?: string } | undefined)?.text ?? '')
      else if (type === 'interactive') {
        const i = m.interactive as { button_reply?: { title?: string }; list_reply?: { title?: string } } | undefined
        text = i?.button_reply?.title ?? i?.list_reply?.title ?? ''
      } else if (type === 'location') {
        const l = m.location as { latitude?: number; longitude?: number; name?: string } | undefined
        text = l ? `📍 ${l.name ? l.name + ' — ' : ''}${l.latitude}, ${l.longitude}` : ''
      }
      if (!text && !media.length) text = `[${type} message]`
      const name = contacts.find(x => x.wa_id === from)?.profile?.name ?? null
      out.push({ phoneNumberId: pnid, from: from.startsWith('+') ? from : '+' + from, name, id, text, media })
    }
  }
  return out
}

/** Fetch a WhatsApp media object (Graph: GET /{media-id} → url, then GET url with the token). */
export async function fetchMetaMedia(mediaId: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  const token = process.env.META_WA_TOKEN
  if (!token || !/^\d{5,40}$/.test(mediaId)) return null
  const version = process.env.META_WA_API_VERSION || 'v21.0'
  const meta = await fetch(`https://graph.facebook.com/${version}/${mediaId}`, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8_000) })
  if (!meta.ok) return null
  const j = await meta.json() as { url?: string; mime_type?: string }
  if (!j.url || !/^https:\/\/[^/]*(fbsbx\.com|facebook\.com|whatsapp\.net)\//.test(j.url)) return null
  const bin = await fetch(j.url, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15_000) })
  if (!bin.ok) return null
  return { body: await bin.arrayBuffer(), type: j.mime_type ?? bin.headers.get('content-type') ?? 'application/octet-stream' }
}
