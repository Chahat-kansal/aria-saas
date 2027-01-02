/**
 * MS-MONEY (V6) — takes the files off a supplier's email: keeps each in the private aria-files bucket, reads it on the same path as a photographed bill, and
 * puts it in the Receipt Scan list for a person. Nothing here pays, changes stock or a cost, or writes to the supplier. The words of the email are never
 * given to a model; the file is, as data. Server only.
 */
import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { matchSupplier } from './bill-checks'
import { freshStock, matchAndCheckBill, readBillFile } from './read-bill'
import { fileKind, isLogo, looksLikeBill, MAX_BYTES, MAX_FILES, normaliseBills, READS_A_DAY, senderFlags, supplierOfSender, withBill, type EmailBill, type EmailBillsDoc, type KnownSupplier } from './email-bills'

const BUCKET = 'aria-files', DOC = 'email_bills' as const
/** Started this long ago and never finished: the server stopped half way. A person can have it read again. */
const STALLED_MS = 10 * 60_000
interface Attachment { id: string; filename?: string | null; size?: number | null; content_type?: string | null; content_disposition?: string | null; download_url?: string | null }
export interface BillEmail { businessId: string; emailId: string; from: string; replyTo: string | null; subject: string; authenticated: boolean }
export interface Kept { kept: number; waiting: number; refused: string[] }

const change = <R>(bid: string, fn: (d: EmailBillsDoc) => { doc: EmailBillsDoc; result?: R }) => mutateDoc<EmailBillsDoc, R>(bid, DOC, normaliseBills, fn)
const patch = (bid: string, id: string, p: Partial<EmailBill>) => change(bid, d => ({ doc: { bills: d.bills.map(b => (b.id === id ? { ...b, ...p } : b)) } }))
const dataSourceOf = async (bid: string) => { const { data, error } = await supabaseAdmin.from('businesses').select('data_source').eq('id', bid).maybeSingle(); if (error) throw new Error('business read failed: ' + error.message); return ((data as { data_source?: string | null } | null)?.data_source ?? 'aria_pos') as 'square' | 'aria_pos' }
async function suppliersOf(bid: string): Promise<KnownSupplier[]> {
  const { data, error } = await supabaseAdmin.from('pos_suppliers').select('id, name, email, order_email').eq('business_id', bid).limit(1000)
  if (error) throw new Error('suppliers read failed: ' + error.message)
  return (data ?? []) as KnownSupplier[]
}
/** At most MAX_BYTES, whatever the sender said the size was. null = too big or not there. */
async function download(url: string): Promise<Buffer | null> {
  if (!/^https:\/\//i.test(url)) return null
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }); if (!r.ok || !r.body) return null
  const parts: Uint8Array[] = [], reader = r.body.getReader(); let size = 0
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { await reader.cancel(); return null } parts.push(value) }
  return Buffer.concat(parts)
}

async function read(bid: string, b: EmailBill, bytes: Buffer, suppliers: KnownSupplier[]): Promise<Partial<EmailBill>> {
  const out = await readBillFile({ businessId: bid, base64: bytes.toString('base64'), type: b.type }), known = supplierOfSender(b.from, suppliers)
  const plain = senderFlags({ from: b.from, replyTo: b.reply_to, authenticated: b.authenticated, known, suppliers, billFrom: null, billSupplier: null })
  if (!out.ok || !out.bill.extractedLines.length) return { state: 'unread', flags: plain, why_unread: 'Aria could not read this file. Open it and check it yourself.' }
  const m = await matchAndCheckBill({ businessId: bid, dataSource: await dataSourceOf(bid), bill: out.bill, imagePath: b.path, sender: { email: b.from, replyTo: b.reply_to } })
  const billId = matchSupplier(out.bill.supplierName, suppliers), billSupplier = suppliers.find(s => s.id === billId) ?? null
  const flags = senderFlags({ from: b.from, replyTo: b.reply_to, authenticated: b.authenticated, known, suppliers, billFrom: out.bill.supplierName, billSupplier })
  const c = m.bill_check
  return {
    state: 'waiting', why_unread: null, supplier: out.bill.supplierName, number: m.invoiceNumber, date: out.bill.invoiceDate, total: out.bill.invoiceTotal === null ? null : Number(out.bill.invoiceTotal), lines: m.result, scan_id: m.scanId ?? null, same: m.same_bill,
    check: c ? { message: c.message, warn: c.warn, dock: c.dock, bank: c.bank } : null,
    flags: [...(m.same_bill ? [m.same_bill.message] : []), ...(c?.bank === 'changed' ? ['The bank details are different from this supplier’s last bill. Do not pay it until you have rung them on a number you already have.'] : []), ...flags],
  }
}

/** Every file on one email. Safe to run twice for the same email: a file already on the list is neither read nor listed again. */
export async function takeEmailBills(m: BillEmail, apiKey: string): Promise<Kept> {
  const res = await fetch('https://api.resend.com/emails/receiving/' + encodeURIComponent(m.emailId) + '/attachments', { headers: { Authorization: 'Bearer ' + apiKey }, signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error('attachments list failed: ' + res.status)
  const list = ((await res.json()) as { data?: Attachment[] }).data ?? [], out: Kept = { kept: 0, waiting: 0, refused: [] }
  const suppliers = await suppliersOf(m.businessId), known = supplierOfSender(m.from, suppliers)
  for (const [i, a] of list.entries()) {
    const file = String(a.filename ?? 'file').replace(/[\u0000-\u001f/\\]+/g, ' ').trim().slice(0, 120) || 'file'
    if (i >= MAX_FILES) { out.refused.push(`${file}: only the first ${MAX_FILES} files are kept`); continue }
    if (Number(a.size) > MAX_BYTES || !a.download_url) { out.refused.push(`${file}: too big, the limit is 10 MB`); continue }
    const bytes = await download(a.download_url).catch(() => null)
    if (!bytes) { out.refused.push(`${file}: could not be fetched, or is over 10 MB`); continue }
    const kind = fileKind(bytes)
    if (!kind) { out.refused.push(`${file}: only PDF, JPEG, PNG and WebP files are kept`); continue }
    if (isLogo(kind.type, bytes.length, a.content_disposition === 'inline')) continue
    const hash = createHash('sha256').update(bytes).digest('hex'), path = `${m.businessId}/email/${hash}.${kind.ext}`
    const { error: upErr } = await supabaseAdmin.storage.from(BUCKET).upload(path, bytes, { contentType: kind.type, upsert: false })
    if (upErr && !/exist|duplicate/i.test(upErr.message)) { console.error('[email-bills] not kept:', upErr.message); out.refused.push(`${file}: could not be saved`); continue }
    out.kept++
    if (!looksLikeBill(!!known, m.subject, file)) continue
    const now = new Date(), bill: EmailBill = {
      id: randomUUID(), hash, path, file, type: kind.type, state: 'reading', at: now.toISOString(), from: m.from, subject: m.subject.slice(0, 200), reply_to: m.replyTo, authenticated: m.authenticated,
      supplier: known?.name ?? null, number: null, date: null, total: null, lines: [], check: null, same: null, flags: [], why_unread: null,
    }
    // Claimed on the list before it is read, so the same file, sent twice or delivered twice, is read and paid for once.
    const { result } = await change<'same' | 'full' | 'mine'>(m.businessId, d => {
      if (d.bills.some(b => b.hash === hash)) return { doc: d, result: 'same' }
      const full = d.bills.filter(b => b.at > new Date(now.getTime() - 86_400_000).toISOString()).length >= READS_A_DAY
      return { doc: withBill(d, full ? { ...bill, state: 'unread', why_unread: `Not read yet: ${READS_A_DAY} bills have come by email in the last day.`, flags: senderFlags({ from: m.from, replyTo: m.replyTo, authenticated: m.authenticated, known, suppliers, billFrom: null, billSupplier: null }) } : bill), result: full ? 'full' : 'mine' }
    })
    if (result === 'same') { out.refused.push(`${file}: you already have this exact file`); continue }
    out.waiting++
    if (result === 'mine') await patch(m.businessId, bill.id, await read(m.businessId, bill, bytes, suppliers).catch((e: Error) => { console.error('[email-bills] read failed:', e.message); return { state: 'unread' as const, why_unread: 'Aria could not read this file just now.' } }))
  }
  return out
}

/** Waiting for a person, newest first. */
export async function waitingBills(bid: string, now = new Date()): Promise<EmailBill[]> {
  return normaliseBills((await loadDoc(bid, DOC)).config).bills.filter(b => b.state !== 'done' && b.state !== 'set_aside').map(b => (b.state === 'reading' && now.getTime() - Date.parse(b.at) > STALLED_MS ? { ...b, state: 'unread' as const, why_unread: 'Reading it stopped half way.' } : b))
}
const one = async (bid: string, id: string) => (await waitingBills(bid)).find(b => b.id === id) ?? null
/** Opens one for review with today's stock figures. A bill not read yet is read now: a person asked. */
export async function openBill(bid: string, id: string): Promise<EmailBill | null> {
  let b = await one(bid, id); if (!b || b.state === 'reading') return b
  if (b.state === 'unread') {
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).download(b.path); if (error || !data) throw new Error('file read failed: ' + (error?.message ?? 'not there'))
    const got = await read(bid, b, Buffer.from(await data.arrayBuffer()), await suppliersOf(bid)); await patch(bid, id, got); b = { ...b, ...got }
  }
  return b.lines.length ? { ...b, lines: await freshStock(bid, await dataSourceOf(bid), b.lines) } : b
}
export async function settleBill(bid: string, id: string, state: 'done' | 'set_aside'): Promise<boolean> {
  const { result } = await change<boolean>(bid, d => ({ doc: { bills: d.bills.map(b => (b.id === id ? { ...b, state } : b)) }, result: d.bills.some(b => b.id === id) }))
  return !!result
}
/** A link to the file that lasts five minutes. */
export async function billFile(bid: string, id: string): Promise<string | null> {
  const b = await one(bid, id); if (!b) return null
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(b.path, 300)
  if (error) throw new Error('file link failed: ' + error.message)
  return data?.signedUrl ?? null
}
