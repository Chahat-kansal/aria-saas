/** The guest's booking emails. Moved out of api/bookings/public unchanged (MS-BOOK), because a booking that waits for its deposit is confirmed by the payment. Server only. */
import { fmtDateInTz } from '@/components/booking/tokens'
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site'

/** The guest types their own name into an email sent from our domain, so it goes in as text, not HTML. */
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')

/** true only when the mail service accepted it, so the page never says "sent" for a mail that was not. */
async function sendResendEmail(to: string, subject: string, html: string, businessName?: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key) return false
  const from = `${businessName ?? 'Bookings'} <bookings@${process.env.RESEND_FROM_DOMAIN ?? 'ariaos.site'}>`
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html }),
    })
    if (!res.ok) console.error('[bookings/public] email refused:', res.status)
    return res.ok
  } catch (e) { console.error('[bookings/public] email failed:', (e as Error).message); return false }
}

export async function sendConfirmationEmail(opts: {
  to: string; customerName: string; businessName: string
  bookingDate: string; bookingTime: string | null; timezone: string
  slug: string | null; token: string
}): Promise<boolean> {
  const manageUrl = opts.slug ? APP_URL + '/book/' + opts.slug + '/manage?token=' + opts.token : null
  const cancelUrl = APP_URL + '/book/cancel/' + opts.token
  // BOOKINGS-POLISH-1 — the same fmtDateInTz used by the booking flow and manage/cancel pages, so
  // the weekday shown in the email can never disagree with what the customer saw on-screen.
  const dateLabel = fmtDateInTz(opts.bookingDate, opts.timezone)
  return sendResendEmail(
    opts.to,
    'Booking confirmed — ' + opts.businessName,
    '<p>Hi ' + esc(opts.customerName) + ',</p><p>Your booking at <strong>' + esc(opts.businessName) + '</strong> is confirmed.</p><p>📅 ' + dateLabel + (opts.bookingTime ? ' at ' + opts.bookingTime : '') + '</p>' + (manageUrl ? '<p><a href="' + manageUrl + '">Reschedule your booking</a></p>' : '') + '<p><a href="' + cancelUrl + '">Cancel your booking</a></p><p>See you soon!</p>',
    opts.businessName
  )
}

export async function sendCancellationEmail(to: string, customerName: string, businessName: string, bookingDate: string, timezone: string) {
  const dateLabel = fmtDateInTz(bookingDate, timezone)
  await sendResendEmail(
    to,
    'Booking cancelled — ' + businessName,
    '<p>Hi ' + esc(customerName) + ',</p><p>Your booking at <strong>' + esc(businessName) + '</strong> on ' + dateLabel + ' has been cancelled.</p><p>We hope to see you again soon!</p>',
    businessName
  )
}
