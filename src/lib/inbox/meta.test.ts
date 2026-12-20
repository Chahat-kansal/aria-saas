import { describe, it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import { metaSignatureValid, parseMetaWebhook } from './meta'

// INBOX-1 P1 — WhatsApp (Meta Cloud API) webhook: signature + parsing.

describe('Meta webhook', () => {
  const raw = '{"object":"whatsapp_business_account"}'
  it('accepts only the HMAC of the raw body with the app secret', () => {
    const sig = 'sha256=' + createHmac('sha256', 's3cret').update(raw).digest('hex')
    expect(metaSignatureValid(raw, sig, 's3cret')).toBe(true)
    expect(metaSignatureValid(raw, sig, 'other')).toBe(false)
    expect(metaSignatureValid(raw + ' ', sig, 's3cret')).toBe(false)
    expect(metaSignatureValid(raw, null, 's3cret')).toBe(false)
  })
  it('parses text, media with caption, and names; ignores delivery statuses', () => {
    const p = { object: 'whatsapp_business_account', entry: [{ changes: [{ value: {
      metadata: { phone_number_id: '1234567' },
      contacts: [{ wa_id: '61412345678', profile: { name: 'Jess' } }],
      messages: [
        { from: '61412345678', id: 'wamid.1', type: 'text', text: { body: 'Do you cater?' } },
        { from: '61412345678', id: 'wamid.2', type: 'image', image: { id: '998877', mime_type: 'image/jpeg', caption: 'this cake' } },
      ],
      statuses: [{ id: 'wamid.0', status: 'delivered' }],
    } }] }] }
    const out = parseMetaWebhook(p)
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ phoneNumberId: '1234567', from: '+61412345678', name: 'Jess', id: 'wamid.1', text: 'Do you cater?' })
    expect(out[1].media).toEqual([{ url: 'wa-media:998877', type: 'image/jpeg', name: undefined }])
    expect(out[1].text).toBe('this cake')
  })
  it('anything that is not a WhatsApp business payload yields nothing', () => {
    expect(parseMetaWebhook({ object: 'page', entry: [] })).toEqual([])
    expect(parseMetaWebhook(null)).toEqual([])
  })
})
