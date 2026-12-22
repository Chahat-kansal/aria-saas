import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendSMS } from '@/lib/clicksend'
import { isPromotional, textToHtml, type MessageDraft } from './message-draft'

/** GAPS-1 — hand one approved draft to the existing senders. Returns null when sent, else why not, in plain words. */
export async function deliverMessage(bid: string, draft: MessageDraft): Promise<string | null> {
  let failure: string | null = null
  if (draft.channel === 'sms') {
    const { data: stop, error } = await supabaseAdmin.from('sms_suppression').select('id').eq('business_id', bid).eq('phone', draft.to).limit(1)
    if (error) { console.error('[deliver-message] opt-out read failed:', error.message); return 'I could not check whether this number has opted out, so nothing was sent. Try again.' }
    if ((stop ?? []).length > 0) return 'This number has opted out of texts from you, so nothing was sent.'
    const r = await sendSMS(draft.to, draft.text, { businessId: bid, category: isPromotional(draft.text) ? 'marketing' : 'transactional' })
    if (!r.ok) failure = r.error ?? 'refused'
  } else {
    const { executePOSTool } = await import('@/lib/aria-tools')
    const r = await executePOSTool('send_email_now', { to: draft.to, subject: draft.subject ?? '', body: textToHtml(draft.text) }, bid) as { ok?: boolean; error?: string }
    if (r?.ok !== true) failure = r?.error ?? 'refused'
  }
  if (!failure) return null
  console.error('[deliver-message]', draft.channel, 'failed:', failure)
  const plain = /RESEND_API_KEY|not configured|CLICKSEND/i.test(failure)
    ? (draft.channel === 'email' ? 'Email is not connected yet (Resend)' : 'Texting is not connected yet (ClickSend)')
    : /consent|suppress|opt/i.test(failure) ? 'This person has not agreed to marketing texts' : 'It could not be sent'
  return plain + '. Nothing was sent — the draft is above if you want to copy it.'
}
