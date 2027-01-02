/** MS-BOOK (M103) — an account statement by email. Sent only when a person presses. Says what is owed and what is past its date; no fee, no interest, no threat. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendEmail } from '@/lib/external-apis'
import { money } from './rules'
import { statement, type Statement } from './ledger'

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const LINES = 60
export function statementHtml(s: Statement, shop: string, timezone: string): string {
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: timezone })
  const cut = Math.max(0, s.lines.length - LINES), cell = 'style="padding:6px 8px;border-bottom:1px solid #ddd"', right = 'style="padding:6px 8px;border-bottom:1px solid #ddd;text-align:right"'
  return `<div style="font-family:Arial,sans-serif;color:#222;max-width:640px"><h2 style="margin:0 0 4px">Account statement</h2><p style="margin:0 0 16px">${esc(shop)}, for ${esc(s.customer.name)}${s.customer.account_number ? `, account ${esc(s.customer.account_number)}` : ''}</p>`
    + `<p><b>You owe ${money(Math.max(0, s.standing.owes))}.</b>${s.standing.owes < 0 ? ` The account is ${money(-s.standing.owes)} in credit.` : ''}${s.standing.overdue > 0 ? ` ${money(s.standing.overdue)} of it is past its date.` : ''} Each sale is due ${s.days} days after it was made.</p>`
    + `<table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th align="left" ${cell}>Date</th><th align="left" ${cell}>What</th><th ${right}>Amount</th><th ${right}>Owed</th></tr>`
    + (cut ? `<tr><td ${cell}></td><td ${cell}>Everything before</td><td ${right}></td><td ${right}>${money(s.lines[cut - 1].balance)}</td></tr>` : '')
    + s.lines.slice(cut).map(l => `<tr><td ${cell}>${day(l.at)}</td><td ${cell}>${esc(l.what)}</td><td ${right}>${money(l.cents)}</td><td ${right}>${money(l.balance)}</td></tr>`).join('')
    + `</table><p>Questions? Please contact ${esc(shop)}.</p></div>`
}
/** One answer for each customer: sent, or why not. Nobody is told "sent" for an email that was not. */
export async function sendStatement(bid: string, ids: string[]): Promise<Array<{ customer_id: string; name: string; ok: boolean; why?: string }>> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name, timezone').eq('id', bid).maybeSingle()
  if (error) throw new Error('business read failed: ' + error.message)
  const b = data as { name?: string | null; timezone?: string | null } | null, shop = b?.name ?? 'Your supplier', out: Awaited<ReturnType<typeof sendStatement>> = []
  for (const id of [...new Set(ids)]) {
    const s = await statement(bid, id), base = { customer_id: id, name: s.customer.name }
    if (!s.customer.email) { out.push({ ...base, ok: false, why: 'No email address' }); continue }
    const ok = await sendEmail({ to: s.customer.email, subject: `Account statement from ${shop}`, html: statementHtml(s, shop, b?.timezone || 'Australia/Melbourne'), from_name: shop }, { businessId: bid, customerId: id })
    out.push({ ...base, ok, ...(ok ? {} : { why: 'The email was not accepted' }) })
  }
  return out
}
