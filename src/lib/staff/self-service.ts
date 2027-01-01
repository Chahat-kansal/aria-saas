/**
 * TEAM-2 — a person keeps their own details up to date; money details wait for the owner.
 *
 * THE SCAM THIS IS BUILT AGAINST: somebody gets into a staff member's phone or email and moves their pay to another account.
 *   - A new bank account or super fund is only ever a REQUEST. Pay keeps going to the old one until the owner confirms it on
 *     their own screen, with a fresh proof that it is the owner (the same step-up that guards a direct edit).
 *   - The owner is shown what a scammer hopes they miss: a phone or email changed in the last 30 days, and the OLD number to ring.
 *   - The person is told in the app, and (when the owner has switched it on) by text on the number they had BEFORE any recent change.
 *   - Once decided, the full number is dropped from the request; only the last digits stay.
 * A tax file number is never asked for or stored here: how those are kept is the owner's decision.
 * Server only.
 */
import { yearsOff } from './years'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendSMS } from '@/lib/clicksend'
import { changeOwn } from './own-fields'
import { readTeamSettings } from './team-settings'

export const RECENT_DAYS = 30
const DAY = 86_400_000
type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string; status: number }
const no = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status })
const done = (e: string | null): Ok => (e ? no(e, /not found|changed (while|since)/.test(e) ? 409 : 400) : { ok: true })

export interface BankRequest { status: 'waiting' | 'confirmed' | 'refused' | 'withdrawn'; asked_at: string; name: string; bsb: string; account: string; decided_at?: string }
export interface SuperRequest { status: 'waiting' | 'confirmed' | 'refused' | 'withdrawn'; asked_at: string; name: string; usi: string; member_number: string; decided_at?: string }
export interface TaxForm { residency: 'resident' | 'foreign' | 'working_holiday'; threshold: boolean; study_loan: boolean; declared_at: string; applied_at: string | null }
export interface OldContact { mobile: string | null; email: string | null; at: string }

export const lastDigits = (v: unknown) => { const s = String(v ?? '').replace(/\s/g, ''); return s ? '•••' + s.slice(-3) : null }
const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n) || null

export function checkBank(raw: { name?: unknown; bsb?: unknown; account?: unknown }): { ok: true; name: string; bsb: string; account: string } | { ok: false; error: string } {
  const name = clean(raw.name, 32), bsb = String(raw.bsb ?? '').replace(/[\s-]/g, ''), account = String(raw.account ?? '').replace(/[\s-]/g, '')
  if (!name) return { ok: false, error: 'Write the name on the account.' }
  if (!/^\d{6}$/.test(bsb)) return { ok: false, error: 'A BSB is 6 digits.' }
  if (!/^\d{4,9}$/.test(account)) return { ok: false, error: 'An account number is 4 to 9 digits.' }
  if (/^(\d)\1+$/.test(account) || /^(\d)\1+$/.test(bsb)) return { ok: false, error: 'That does not look like a real account. Check the digits.' }
  return { ok: true, name, bsb: `${bsb.slice(0, 3)}-${bsb.slice(3)}`, account }
}

const COLS = 'first_name,last_name,preferred_name,date_of_birth,personal_email,mobile,emergency_contact_name,emergency_contact_phone,emergency_contact_relationship,bank_account_name,bank_bsb,bank_account_number,bank_account,tax_file_number,tax_free_threshold,preferred_language'
export interface MyDetails {
  details: { first_name: string; last_name: string; preferred_name: string | null; mobile: string | null; personal_email: string | null; emergency_contact_name: string | null; emergency_contact_phone: string | null; emergency_contact_relationship: string | null; date_of_birth: string | null }
  bank: { on_file: { name: string | null; bsb: string | null; account: string } | null; request: { status: string; asked_at: string; bsb: string; account: string | null } | null }
  fund: { on_file: { name: string; member_number: string | null } | null; request: { status: string; asked_at: string; name: string } | null }
  tax: { form: TaxForm | null; number_on_file: boolean }
  on_call: boolean
  /** M150 — whether the team is told when they have been here another year. */
  years_shown: boolean
}
export async function myDetails(businessId: string, staffId: string): Promise<MyDetails> {
  const { data, error } = await supabaseAdmin.from('staff_members').select(COLS + ',custom_fields').eq('id', staffId).eq('business_id', businessId).maybeSingle()
  if (error || !data) throw new Error('staff_members read failed: ' + (error?.message ?? 'no record'))
  const m = data as unknown as Record<string, string | null>, c = ((data as unknown as { custom_fields?: unknown }).custom_fields ?? {}) as Record<string, unknown>
  const b = c.bank_change as BankRequest | undefined, s = c.super_change as SuperRequest | undefined, fund = (c.hr as { super_fund?: { name?: string; member_number?: string | null } } | undefined)?.super_fund, acct = lastDigits(m.bank_account_number || m.bank_account)
  return {
    details: { first_name: m.first_name ?? '', last_name: m.last_name ?? '', preferred_name: m.preferred_name, mobile: m.mobile, personal_email: m.personal_email, emergency_contact_name: m.emergency_contact_name, emergency_contact_phone: m.emergency_contact_phone, emergency_contact_relationship: m.emergency_contact_relationship, date_of_birth: m.date_of_birth },
    bank: { on_file: acct ? { name: m.bank_account_name, bsb: m.bank_bsb, account: acct } : null, request: b ? { status: b.status, asked_at: b.asked_at, bsb: b.bsb, account: lastDigits(b.account) } : null },
    fund: { on_file: fund?.name ? { name: fund.name, member_number: lastDigits(fund.member_number) } : null, request: s ? { status: s.status, asked_at: s.asked_at, name: s.name } : null },
    // Whether a number is on file, never the number.
    tax: { form: (c.tax_form as TaxForm | undefined) ?? null, number_on_file: !!String(m.tax_file_number ?? '').trim() }, on_call: (c.on_call as { on?: boolean } | undefined)?.on === true, years_shown: !yearsOff(c),
  }
}

const PHONE = /^[+()\d\s-]{8,20}$/, EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
/** Everyday details take effect at once. The number and email they replace are remembered, so a bank request soon after can be checked on the old one. */
export async function saveDetails(businessId: string, staffId: string, raw: Record<string, unknown>, now = new Date()): Promise<Ok> {
  const set: Record<string, unknown> = {}
  for (const k of ['preferred_name', 'mobile', 'personal_email', 'emergency_contact_name', 'emergency_contact_phone', 'emergency_contact_relationship']) if (k in raw) set[k] = clean(raw[k], 120)
  if ('mobile' in set && (!set.mobile || !PHONE.test(String(set.mobile)))) return no('Check your mobile number.')
  if (set.emergency_contact_phone && !PHONE.test(String(set.emergency_contact_phone))) return no('Check your emergency contact’s number.')
  if (set.personal_email && !EMAIL.test(String(set.personal_email))) return no('Check your email address.')
  const born = raw.date_of_birth ? String(raw.date_of_birth) : null
  if (born && (!/^\d{4}-\d{2}-\d{2}$/.test(born) || Number.isNaN(Date.parse(born)) || born > new Date(now.getTime() - 10 * 365 * DAY).toISOString().slice(0, 10) || born < '1920-01-01')) return no('Check your date of birth.')
  return done(await changeOwn(businessId, staffId, (json, row) => {
    // Age changes what someone is paid, so once it is on file only the owner changes it.
    if (born && row.date_of_birth && row.date_of_birth !== born) return 'Your date of birth is already on file. Ask your manager to correct it.'
    const columns = born && !row.date_of_birth ? { ...set, date_of_birth: born } : set
    const moved = ('mobile' in set && row.mobile && set.mobile !== row.mobile) || ('personal_email' in set && row.personal_email && set.personal_email !== row.personal_email)
    const past = (Array.isArray(json.contact_history) ? json.contact_history : []) as OldContact[]
    return { columns, json: moved ? { contact_history: [...past, { mobile: (row.mobile as string | null) ?? null, email: (row.personal_email as string | null) ?? null, at: now.toISOString() }].slice(-10) } : {} }
  }, 'mobile,personal_email,date_of_birth'))
}

/** The number and email the person had before any change in the last 30 days. */
export function trusted(history: unknown, current: { mobile: string | null; email: string | null }, now: Date): { mobile: string | null; email: string | null; changed_at: string | null } {
  const recent = ((Array.isArray(history) ? history : []) as OldContact[]).filter(h => now.getTime() - Date.parse(h.at) < RECENT_DAYS * DAY).sort((a, b) => a.at.localeCompare(b.at))
  return recent.length ? { mobile: recent[0].mobile, email: recent[0].email, changed_at: recent.at(-1)!.at } : { ...current, changed_at: null }
}

export async function askBank(businessId: string, staffId: string, raw: { name?: unknown; bsb?: unknown; account?: unknown }, now = new Date()): Promise<Ok> {
  const b = checkBank(raw)
  if (!b.ok) return no(b.error)
  let who: Record<string, unknown> = {}, json: Record<string, unknown> = {}
  const err = await changeOwn(businessId, staffId, (j, row) => {
    who = row; json = j
    if (String(row.bank_account_number ?? row.bank_account ?? '').replace(/\D/g, '') === b.account && String(row.bank_bsb ?? '').replace(/\D/g, '') === b.bsb.replace('-', '')) return 'Your pay already goes to that account.'
    return { json: { bank_change: { status: 'waiting', asked_at: now.toISOString(), name: b.name, bsb: b.bsb, account: b.account } satisfies BankRequest } }
  }, 'first_name,preferred_name,mobile,personal_email,bank_bsb,bank_account_number,bank_account')
  if (err) return done(err)
  // Off unless the owner switched it on. To the number from before any recent change: the one a scammer does not hold.
  const s = await readTeamSettings(businessId), to = trusted(json.contact_history, { mobile: (who.mobile as string | null) ?? null, email: null }, now).mobile
  if (s.bank_text.on && to) {
    const { data: biz, error: nameError } = await supabaseAdmin.from('businesses').select('name').eq('id', businessId).maybeSingle()
    if (nameError) console.error('[self-service] business name not read for the bank text:', nameError.message)
    await sendSMS(to, s.bank_text.words.replace('{name}', String(who.preferred_name || who.first_name || 'there')).replace('{business}', String((biz as { name?: string } | null)?.name ?? 'work')), { businessId }).catch((e: unknown) => console.error('[self-service] bank text not sent:', (e as Error).message))
  }
  return { ok: true }
}
export async function askSuper(businessId: string, staffId: string, raw: { name?: unknown; usi?: unknown; member_number?: unknown }, now = new Date()): Promise<Ok> {
  const name = clean(raw.name, 100), usi = String(raw.usi ?? '').replace(/\s/g, '').toUpperCase(), member = clean(raw.member_number, 40)
  if (!name) return no('Write the name of your super fund.')
  if (!/^[A-Z0-9]{11,20}$/.test(usi)) return no('The USI is on your fund’s website or your last statement. It is 11 or more letters and digits.')
  if (!member) return no('Write your member number.')
  return done(await changeOwn(businessId, staffId, () => ({ json: { super_change: { status: 'waiting', asked_at: now.toISOString(), name, usi, member_number: member } satisfies SuperRequest } })))
}
export async function withdraw(businessId: string, staffId: string, what: 'bank' | 'super', now = new Date()): Promise<Ok> {
  const key = what === 'bank' ? 'bank_change' as const : 'super_change' as const
  return done(await changeOwn(businessId, staffId, j => { const r = j[key] as BankRequest | SuperRequest | undefined; return r?.status === 'waiting' ? { json: { [key]: closed(r, 'withdrawn', now) } } : 'There is nothing waiting to take back.' }))
}
const closed = (r: BankRequest | SuperRequest, status: BankRequest['status'], now: Date) => ({ ...r, status, decided_at: now.toISOString(), ...('account' in r ? { account: lastDigits(r.account) } : { member_number: lastDigits(r.member_number) }) })

/** The ATO's payee questions apart from the number itself. Kept as declared; the owner applies it to pay. */
export async function saveTaxForm(businessId: string, staffId: string, raw: { residency?: unknown; threshold?: unknown; study_loan?: unknown; agree?: unknown }, now = new Date()): Promise<Ok> {
  const residency = raw.residency as TaxForm['residency']
  if (!['resident', 'foreign', 'working_holiday'].includes(residency) || typeof raw.threshold !== 'boolean' || typeof raw.study_loan !== 'boolean') return no('Answer each question first.')
  if (residency !== 'resident' && raw.threshold) return no('Foreign residents and working holiday makers answer No to the tax-free threshold.')
  if (raw.agree !== true) return no('Tick that what you have told us is true.')
  return done(await changeOwn(businessId, staffId, () => ({ json: { tax_form: { residency, threshold: raw.threshold as boolean, study_loan: raw.study_loan as boolean, declared_at: now.toISOString(), applied_at: null } satisfies TaxForm } })))
}

// ── The owner's side ────────────────────────────────────────────────────────────────────────────────────────────────────
export interface MoneyRequest { staff_id: string; name: string; bank: { asked_at: string; name: string; bsb: string; account: string; old: string | null } | null; fund: { asked_at: string; name: string; usi: string; member_number: string; old: string | null } | null; tax: TaxForm | null; ring: string | null; warnings: string[] }
export async function moneyRequests(businessId: string, now = new Date()): Promise<MoneyRequest[]> {
  const { data, error } = await supabaseAdmin.from('staff_members').select('id,first_name,last_name,mobile,personal_email,bank_bsb,bank_account_number,bank_account,custom_fields').eq('business_id', businessId).eq('status', 'active')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return ((data ?? []) as Array<Record<string, unknown>>).flatMap((m): MoneyRequest[] => {
    const c = (m.custom_fields ?? {}) as Record<string, unknown>, b = c.bank_change as BankRequest | undefined, s = c.super_change as SuperRequest | undefined, t = c.tax_form as TaxForm | undefined
    const bank = b?.status === 'waiting' ? b : null, fund = s?.status === 'waiting' ? s : null, tax = t && !t.applied_at ? t : null
    if (!bank && !fund && !tax) return []
    const old = trusted(c.contact_history, { mobile: m.mobile as string | null, email: m.personal_email as string | null }, now), warnings: string[] = []
    if ((bank || fund) && old.changed_at) warnings.push(`Their phone or email was changed ${Math.max(0, Math.floor((now.getTime() - Date.parse(old.changed_at)) / DAY))} days ago. Ring the old number below, or ask them in person.`)
    if (tax && tax.residency !== 'resident') warnings.push('Aria’s tax working covers Australian residents only. Work this person’s tax out with your accountant or the ATO tables.')
    if (tax?.study_loan) warnings.push('They have a study loan. Aria’s tax working does not add the extra amount for that yet.')
    return [{ staff_id: String(m.id), name: `${m.first_name} ${m.last_name ?? ''}`.trim(), bank: bank && { asked_at: bank.asked_at, name: bank.name, bsb: bank.bsb, account: bank.account, old: lastDigits(m.bank_account_number || m.bank_account) }, fund: fund && { asked_at: fund.asked_at, name: fund.name, usi: fund.usi, member_number: fund.member_number, old: (c.hr as { super_fund?: { name?: string } } | undefined)?.super_fund?.name ?? null }, tax, ring: old.mobile, warnings }]
  })
}
/** `asked_at` must be the request the owner was looking at: a different account slipped in since then is not what they agreed to. */
export async function decideMoney(businessId: string, staffId: string, what: 'bank' | 'super' | 'tax', yes: boolean, askedAt: string, now = new Date()): Promise<Ok> {
  const stale = 'This has changed since you opened it. Look again before you decide.'
  return done(await changeOwn(businessId, staffId, j => {
    if (what === 'tax') {
      const t = j.tax_form as TaxForm | undefined
      if (!t || t.applied_at || t.declared_at !== askedAt) return stale
      return { json: { tax_form: { ...t, applied_at: now.toISOString() } }, columns: yes ? { tax_free_threshold: t.threshold } : {} }
    }
    const key = what === 'bank' ? 'bank_change' as const : 'super_change' as const, r = j[key] as BankRequest | SuperRequest | undefined
    if (r?.status !== 'waiting' || r.asked_at !== askedAt) return stale
    const json: Record<string, unknown> = { [key]: closed(r, yes ? 'confirmed' : 'refused', now) }
    if (!yes) return { json }
    if ('account' in r) return { json, columns: { bank_account_name: r.name, bank_bsb: r.bsb, bank_account_number: r.account } }
    // The same place the owner's own pay settings keep the fund, so the payslip and super file read one answer.
    return { json: { ...json, hr: { ...((j.hr as object | undefined) ?? {}), super_fund: { name: r.name, usi: r.usi, member_number: r.member_number } } } }
  }))
}
