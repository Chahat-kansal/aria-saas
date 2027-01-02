/** Tells the owner about a booking made in the website chat or on the phone: text, email and their list. Moved out of the chat route so both kinds of booking there use it. Server only. */
import { sendSMS } from '@/lib/clicksend'
import { createDecision } from '@/lib/decisions/createDecision'

export async function tellOwnerOfBooking(o: {
  businessId: string; shop: string; /** Where the owner's alerts go. */ phone: string | null; email: unknown; by: 'web' | 'phone'
  customer: string; date: string; time: string; service?: string | null; party?: number | null; customerPhone?: string | null; customerEmail?: string | null
}): Promise<void> {
  const how = o.by === 'phone' ? 'by phone' : 'via website chat', facts = [
    'Business: ' + o.shop, 'Customer: ' + o.customer, 'Date: ' + o.date, 'Time: ' + o.time,
    o.party ? 'People: ' + o.party : '', o.service ? 'Service: ' + o.service : '', o.customerPhone ? 'Phone: ' + o.customerPhone : '',
  ]
  if (o.phone) await sendSMS(o.phone, ['📅 New booking ' + how + '!', ...facts, o.customerEmail ? 'Email: ' + o.customerEmail : '', 'View at ariaos.site/dashboard/bookings'].filter(Boolean).join('\n'))
  // "Your email for booking alerts" was a box the owner could fill in and nothing ever read.
  const alertEmail = String(o.email ?? '').trim()
  if (alertEmail.includes('@') && process.env.RESEND_API_KEY) {
    const mail = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `Aria <bookings@${process.env.RESEND_FROM_DOMAIN ?? 'ariaos.site'}>`, to: alertEmail, subject: 'New booking ' + how, text: [...facts, 'https://www.ariaos.site/dashboard/bookings'].filter(Boolean).join('\n') }),
    }).catch(() => null)
    if (!mail?.ok) console.error('[widget/chat] booking alert email was not accepted:', mail?.status ?? 'no answer')
  }
  // SPINE-1 — also emits the 'proposed' moat event and a real-time push.
  await createDecision({
    business_id: o.businessId, domain: 'growth', kind: 'website_booking', category: 'booking', priority: 'important',
    title: (o.by === 'phone' ? 'New phone booking: ' : 'New website booking: ') + o.customer, subtitle: o.date + ' at ' + o.time + (o.service ? ' — ' + o.service : ''),
    payload: { suggested_action: 'Confirm appointment with customer' },
  }).catch(() => {})
}
