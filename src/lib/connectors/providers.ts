import { parseAttachment } from '@/lib/aria/attachments'
import type { ResolvedCredential } from './vault'
import { callCustomMcpTool, type McpToolInfo } from './mcp-client'

/**
 * PARITY-11 P3 — WHAT EACH CONNECTOR TOOL ACTUALLY DOES against the provider's real API.
 *
 * Only the broker calls these (./broker.ts), after the permission check; a WRITE only ever runs here
 * after the owner approved its proposal. Each returns a compact, plain object — never the raw
 * provider payload (smaller for the model, and nothing the owner didn't ask for). Sizes are capped.
 *
 * API references used (shapes as documented by each provider):
 *   Gmail v1 users.messages list/get/attachments/send · Calendar v3 events list/insert ·
 *   Drive v3 files list/get/export + multipart upload with conversion · Microsoft Graph v1.0
 *   messages/$search, calendarView, events, sendMail, drive/root/search · Xero Accounting API 2.0
 *   Invoices/Contacts · MYOB AccountRight Sale/Invoice · Shopify Admin REST orders · Square v2 payments
 *   · Slack conversations.list / chat.postMessage.
 */

export class ConnectorHttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export interface ProviderCall {
  tool: string
  input: Record<string, unknown>
  cred: ResolvedCredential
  fetchImpl: typeof fetch
  /** For custom MCP rows: the integration key holds which server. */
  integrationKey: string
  timezone?: string
  /** M49 — custom MCP only: the definition the owner approved. A different one now stops the call (ToolChanged). */
  approved?: McpToolInfo | null
}

const MAX_TEXT = 12_000
const s = (v: unknown, d = ''): string => (typeof v === 'string' ? v : v == null ? d : String(v))
const n = (v: unknown, d: number, max: number): number => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.min(Math.floor(x), max) : d }

async function call(fetchImpl: typeof fetch, url: string, token: string, init: RequestInit & { raw?: boolean } = {}, extraHeaders: Record<string, string> = {}): Promise<unknown> {
  const res = await fetchImpl(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.headers as Record<string, string> ?? {}), ...extraHeaders },
    signal: init.signal ?? AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    // Status only: a provider's error body can quote request content.
    throw new ConnectorHttpError(res.status, res.status === 401 || res.status === 403 ? 'The service refused access — reconnect it in Settings › Connections.' : `The service returned an error (${res.status}).`)
  }
  if (init.raw) return res
  const text = await res.text()
  return text ? JSON.parse(text) : {}
}

/* ── Google ─────────────────────────────────────────────────────────────────────────────────── */

const b64urlDecode = (d: string) => Buffer.from(d.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

interface GPart { mimeType?: string; filename?: string; body?: { data?: string; attachmentId?: string; size?: number }; parts?: GPart[]; headers?: Array<{ name: string; value: string }> }
function walk(p: GPart | undefined, out: GPart[] = []): GPart[] { if (!p) return out; out.push(p); for (const c of p.parts ?? []) walk(c, out); return out }
const header = (p: GPart | undefined, name: string) => p?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? null

function plainBody(payload: GPart | undefined): string {
  const parts = walk(payload)
  const plain = parts.find(p => p.mimeType === 'text/plain' && p.body?.data)
  if (plain?.body?.data) return b64urlDecode(plain.body.data).toString('utf8')
  const html = parts.find(p => p.mimeType === 'text/html' && p.body?.data)
  if (html?.body?.data) return b64urlDecode(html.body.data).toString('utf8').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  return ''
}

async function fileToText(name: string, mime: string, buf: Buffer): Promise<Record<string, unknown>> {
  if (mime.startsWith('image/')) return { file: name, kind: 'image', note: 'This is an image — open it from the service to view it.' }
  const parsed = await parseAttachment({ name, type: mime, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer })
  if ('error' in parsed) return { file: name, error: parsed.error }
  return { file: name, kind: parsed.kind, pages: parsed.page_count ?? null, text: s(parsed.extracted_text).slice(0, MAX_TEXT) }
}

const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me'

function dayBounds(from: string, to: string | undefined): { start: string; end: string } {
  const f = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : new Date().toISOString().slice(0, 10)
  const t = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : f
  const end = new Date(t + 'T00:00:00Z'); end.setUTCDate(end.getUTCDate() + 1)
  return { start: f, end: end.toISOString().slice(0, 10) }
}

/* ── the dispatcher ─────────────────────────────────────────────────────────────────────────── */

export async function runProviderTool(c: ProviderCall): Promise<unknown> {
  const { tool, input: i, cred, fetchImpl: f } = c
  const tok = cred.accessToken
  switch (tool) {
    /* Gmail */
    case 'gmail_search': {
      const q = new URLSearchParams({ q: s(i.query), maxResults: String(n(i.limit, 10, 25)) })
      const list = await call(f, `${GMAIL}/messages?${q}`, tok) as { messages?: Array<{ id: string }> }
      const out = []
      for (const m of list.messages ?? []) {
        const msg = await call(f, `${GMAIL}/messages/${encodeURIComponent(m.id)}?format=full`, tok) as { id: string; snippet?: string; payload?: GPart }
        out.push({
          message_id: msg.id, from: header(msg.payload, 'From'), subject: header(msg.payload, 'Subject'), date: header(msg.payload, 'Date'),
          snippet: s(msg.snippet).slice(0, 300),
          attachments: walk(msg.payload).filter(p => p.filename && p.body?.attachmentId).map(p => p.filename),
        })
      }
      return { messages: out, count: out.length }
    }
    case 'gmail_read': {
      const msg = await call(f, `${GMAIL}/messages/${encodeURIComponent(s(i.message_id))}?format=full`, tok) as { id: string; payload?: GPart }
      return { message_id: msg.id, from: header(msg.payload, 'From'), to: header(msg.payload, 'To'), subject: header(msg.payload, 'Subject'), date: header(msg.payload, 'Date'), body: plainBody(msg.payload).slice(0, MAX_TEXT) }
    }
    case 'gmail_get_attachment': {
      const id = encodeURIComponent(s(i.message_id))
      const msg = await call(f, `${GMAIL}/messages/${id}?format=full`, tok) as { payload?: GPart }
      const want = s(i.filename).toLowerCase()
      const part = walk(msg.payload).find(p => p.filename && p.body?.attachmentId && p.filename.toLowerCase() === want)
        ?? walk(msg.payload).find(p => p.filename && p.body?.attachmentId && p.filename.toLowerCase().includes(want))
      if (!part?.body?.attachmentId) return { error: 'No attachment with that name on this email.' }
      const att = await call(f, `${GMAIL}/messages/${id}/attachments/${encodeURIComponent(part.body.attachmentId)}`, tok) as { data?: string }
      return fileToText(s(part.filename), s(part.mimeType, 'application/octet-stream'), b64urlDecode(s(att.data)))
    }
    case 'gmail_send': {
      const to = s(i.to).replace(/[\r\n]/g, ''), subject = s(i.subject).replace(/[\r\n]/g, ' ')
      const mime = [`To: ${to}`, `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: 8bit', '', s(i.body)].join('\r\n')
      const sent = await call(f, `${GMAIL}/messages/send`, tok, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ raw: b64url(Buffer.from(mime, 'utf8')) }) }) as { id?: string }
      return { sent: true, message_id: sent.id ?? null, to }
    }

    /* Google Calendar */
    case 'gcal_list_events': {
      const { start, end } = dayBounds(s(i.from), s(i.to) || undefined)
      const tz = c.timezone || 'Australia/Melbourne'
      const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '50', timeZone: tz, timeMin: localMidnight(start, tz), timeMax: localMidnight(end, tz) })
      const j = await call(f, `https://www.googleapis.com/calendar/v3/calendars/primary/events?${q}`, tok) as { items?: Array<Record<string, unknown>> }
      return { from: start, to_exclusive: end, events: (j.items ?? []).map(e => ({ title: s(e.summary, '(no title)'), start: (e.start as Record<string, string> | undefined)?.dateTime ?? (e.start as Record<string, string> | undefined)?.date ?? null, end: (e.end as Record<string, string> | undefined)?.dateTime ?? (e.end as Record<string, string> | undefined)?.date ?? null, location: e.location ?? null })) }
    }
    case 'gcal_add_event': {
      const body = { summary: s(i.title), description: s(i.description) || undefined, start: { dateTime: s(i.start), timeZone: c.timezone }, end: { dateTime: s(i.end), timeZone: c.timezone } }
      const ev = await call(f, 'https://www.googleapis.com/calendar/v3/calendars/primary/events', tok, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) as { id?: string; htmlLink?: string }
      return { created: true, event_id: ev.id ?? null, link: ev.htmlLink ?? null }
    }

    /* Google Drive */
    case 'gdrive_search': {
      const words = s(i.query).replace(/['\\]/g, ' ').trim()
      const q = new URLSearchParams({ q: `trashed = false and (name contains '${words}' or fullText contains '${words}')`, pageSize: String(n(i.limit, 10, 25)), fields: 'files(id,name,mimeType,modifiedTime,webViewLink)', orderBy: 'modifiedTime desc' })
      const j = await call(f, `https://www.googleapis.com/drive/v3/files?${q}`, tok) as { files?: Array<Record<string, unknown>> }
      return { files: (j.files ?? []).map(x => ({ file_id: x.id, name: x.name, type: x.mimeType, modified: x.modifiedTime, link: x.webViewLink })) }
    }
    case 'gdrive_get_file': {
      const id = encodeURIComponent(s(i.file_id))
      const meta = await call(f, `https://www.googleapis.com/drive/v3/files/${id}?fields=id,name,mimeType,size`, tok) as { name?: string; mimeType?: string; size?: string }
      const mime = s(meta.mimeType)
      if (mime.startsWith('application/vnd.google-apps.')) {
        const exportAs = mime.endsWith('.spreadsheet') ? 'text/csv' : mime.endsWith('.presentation') || mime.endsWith('.document') ? 'text/plain' : null
        if (!exportAs) return { file: meta.name, error: 'This kind of Google file cannot be read as text.' }
        const res = await call(f, `https://www.googleapis.com/drive/v3/files/${id}/export?mimeType=${encodeURIComponent(exportAs)}`, tok, { raw: true }) as Response
        return { file: meta.name, kind: exportAs === 'text/csv' ? 'spreadsheet_text' : 'plain_text', text: (await res.text()).slice(0, MAX_TEXT) }
      }
      if (Number(meta.size ?? 0) > 15 * 1024 * 1024) return { file: meta.name, error: 'File is over 15 MB — too large to bring into Ask.' }
      const res = await call(f, `https://www.googleapis.com/drive/v3/files/${id}?alt=media`, tok, { raw: true }) as Response
      return fileToText(s(meta.name), mime, Buffer.from(await res.arrayBuffer()))
    }
    case 'gdrive_save_doc': {
      const sheet = s(i.format) === 'sheet'
      const boundary = 'aria' + Math.random().toString(36).slice(2)
      const meta = { name: s(i.name, 'Aria document'), mimeType: sheet ? 'application/vnd.google-apps.spreadsheet' : 'application/vnd.google-apps.document' }
      const body = [`--${boundary}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(meta), `--${boundary}`, `Content-Type: ${sheet ? 'text/csv' : 'text/plain'}; charset=UTF-8`, '', s(i.content), `--${boundary}--`, ''].join('\r\n')
      const file = await call(f, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', tok, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }) as { id?: string; name?: string; webViewLink?: string }
      return { saved: true, file_id: file.id ?? null, name: file.name ?? meta.name, link: file.webViewLink ?? null }
    }

    /* Microsoft 365 */
    case 'outlook_search_mail': {
      const q = new URLSearchParams({ $search: `"${s(i.query).replace(/"/g, '')}"`, $top: String(n(i.limit, 10, 25)), $select: 'id,subject,from,receivedDateTime,bodyPreview,hasAttachments' })
      const j = await call(f, `https://graph.microsoft.com/v1.0/me/messages?${q}`, tok, {}, { ConsistencyLevel: 'eventual' }) as { value?: Array<Record<string, unknown>> }
      return { messages: (j.value ?? []).map(m => ({ message_id: m.id, subject: m.subject, from: ((m.from as Record<string, Record<string, string>> | undefined)?.emailAddress?.address) ?? null, date: m.receivedDateTime, preview: s(m.bodyPreview).slice(0, 300), has_attachments: !!m.hasAttachments })) }
    }
    case 'outlook_list_events': {
      const { start, end } = dayBounds(s(i.from), s(i.to) || undefined)
      const q = new URLSearchParams({ startDateTime: `${start}T00:00:00`, endDateTime: `${end}T00:00:00`, $top: '50', $orderby: 'start/dateTime', $select: 'subject,start,end,location' })
      const j = await call(f, `https://graph.microsoft.com/v1.0/me/calendarView?${q}`, tok, {}, { Prefer: `outlook.timezone="${c.timezone || 'AUS Eastern Standard Time'}"` }) as { value?: Array<Record<string, unknown>> }
      return { from: start, to_exclusive: end, events: (j.value ?? []).map(e => ({ title: e.subject, start: (e.start as Record<string, string> | undefined)?.dateTime ?? null, end: (e.end as Record<string, string> | undefined)?.dateTime ?? null, location: (e.location as Record<string, string> | undefined)?.displayName ?? null })) }
    }
    case 'onedrive_search': {
      const j = await call(f, `https://graph.microsoft.com/v1.0/me/drive/root/search(q='${encodeURIComponent(s(i.query).replace(/'/g, ''))}')?$top=15&$select=id,name,webUrl,lastModifiedDateTime`, tok) as { value?: Array<Record<string, unknown>> }
      return { files: (j.value ?? []).map(x => ({ file_id: x.id, name: x.name, link: x.webUrl, modified: x.lastModifiedDateTime })) }
    }
    case 'outlook_send_mail': {
      const body = { message: { subject: s(i.subject), body: { contentType: 'Text', content: s(i.body) }, toRecipients: [{ emailAddress: { address: s(i.to) } }] }, saveToSentItems: true }
      await call(f, 'https://graph.microsoft.com/v1.0/me/sendMail', tok, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), raw: true })
      return { sent: true, to: s(i.to) }
    }
    case 'outlook_add_event': {
      const tz = c.timezone || 'Australia/Melbourne'
      const ev = await call(f, 'https://graph.microsoft.com/v1.0/me/events', tok, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: s(i.title), start: { dateTime: s(i.start), timeZone: tz }, end: { dateTime: s(i.end), timeZone: tz } }) }) as { id?: string; webLink?: string }
      return { created: true, event_id: ev.id ?? null, link: ev.webLink ?? null }
    }

    /* Xero */
    case 'xero_list_invoices': {
      const tenant = s(cred.context.tenant_id ?? cred.context.external_account_id)
      if (!tenant) return { error: 'No Xero organisation is linked — reconnect Xero.' }
      const status = s(i.status, 'unpaid')
      const type = s(i.type) === 'bills' ? 'ACCPAY' : 'ACCREC'
      const statuses = status === 'draft' ? 'DRAFT' : status === 'paid' ? 'PAID' : status === 'all' ? 'DRAFT,SUBMITTED,AUTHORISED,PAID' : 'AUTHORISED'
      const q = new URLSearchParams({ Statuses: statuses, where: `Type=="${type}"`, order: 'DueDate', page: '1' })
      const j = await call(f, `https://api.xero.com/api.xro/2.0/Invoices?${q}`, tok, {}, { 'xero-tenant-id': tenant }) as { Invoices?: Array<Record<string, unknown>> }
      const today = new Date().toISOString().slice(0, 10)
      let rows = (j.Invoices ?? []).map(v => ({ number: v.InvoiceNumber ?? null, contact: (v.Contact as Record<string, string> | undefined)?.Name ?? null, status: v.Status, total: Number(v.Total ?? 0), amount_due: Number(v.AmountDue ?? 0), due_date: xeroDate(v.DueDateString ?? v.DueDate), currency: v.CurrencyCode ?? 'AUD' }))
      if (status === 'overdue') rows = rows.filter(r => r.amount_due > 0 && r.due_date !== null && r.due_date < today)
      rows = rows.slice(0, n(i.limit, 20, 100))
      return { type: type === 'ACCREC' ? 'sales invoices' : 'bills', status, invoices: rows, total_due: Math.round(rows.reduce((a, r) => a + r.amount_due, 0) * 100) / 100 }
    }
    case 'xero_find_contact': {
      const tenant = s(cred.context.tenant_id ?? cred.context.external_account_id)
      const q = new URLSearchParams({ searchTerm: s(i.name), page: '1' })
      const j = await call(f, `https://api.xero.com/api.xro/2.0/Contacts?${q}`, tok, {}, { 'xero-tenant-id': tenant }) as { Contacts?: Array<Record<string, unknown>> }
      return { contacts: (j.Contacts ?? []).slice(0, 10).map(x => ({ contact_id: x.ContactID, name: x.Name, email: x.EmailAddress ?? null, is_supplier: !!x.IsSupplier, is_customer: !!x.IsCustomer })) }
    }
    case 'xero_draft_invoice': {
      const tenant = s(cred.context.tenant_id ?? cred.context.external_account_id)
      const lines = Array.isArray(i.lines) ? (i.lines as Array<Record<string, unknown>>) : []
      const body = { Invoices: [{ Type: 'ACCREC', Status: 'DRAFT', Contact: { Name: s(i.contact_name) }, DueDate: s(i.due_date) || undefined, LineAmountTypes: 'Exclusive', LineItems: lines.map(l => ({ Description: s(l.description), Quantity: Number(l.quantity ?? 1), UnitAmount: Number(l.unit_amount ?? 0) })) }] }
      const j = await call(f, 'https://api.xero.com/api.xro/2.0/Invoices', tok, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { 'xero-tenant-id': tenant }) as { Invoices?: Array<Record<string, unknown>> }
      const inv = j.Invoices?.[0]
      return { drafted: true, invoice_id: inv?.InvoiceID ?? null, number: inv?.InvoiceNumber ?? null, status: inv?.Status ?? 'DRAFT', total: inv?.Total ?? null }
    }

    /* MYOB */
    case 'myob_list_invoices': {
      const uri = s(cred.context.company_file_uri)
      if (!uri.startsWith('https://')) return { error: 'No MYOB company file is linked — reconnect MYOB.' }
      const j = await call(f, `${uri.replace(/\/+$/, '')}/Sale/Invoice?$filter=Status eq 'Open'&$top=${n(i.limit, 20, 100)}`, tok, {}, { 'x-myobapi-key': process.env.MYOB_CLIENT_ID ?? '', 'x-myobapi-version': 'v2' }) as { Items?: Array<Record<string, unknown>> }
      return { invoices: (j.Items ?? []).map(v => ({ number: v.Number, customer: (v.Customer as Record<string, string> | undefined)?.Name ?? null, date: v.Date, total: v.TotalAmount, balance_due: v.BalanceDueAmount })) }
    }

    /* Shopify */
    case 'shopify_recent_orders': {
      const store = s(cred.context.store_url).replace(/^https?:\/\//, '').replace(/\/+$/, '')
      if (!/^[a-z0-9-]+\.myshopify\.com$/i.test(store)) return { error: 'No Shopify store is linked.' }
      const res = await f(`https://${store}/admin/api/2024-10/orders.json?status=any&limit=${n(i.limit, 20, 50)}&fields=name,created_at,total_price,currency,financial_status,fulfillment_status`, { headers: { 'X-Shopify-Access-Token': tok, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
      if (!res.ok) throw new ConnectorHttpError(res.status, `Shopify returned an error (${res.status}).`)
      const j = await res.json() as { orders?: Array<Record<string, unknown>> }
      return { orders: (j.orders ?? []).map(o => ({ order: o.name, created: o.created_at, total: Number(o.total_price ?? 0), currency: o.currency, paid: o.financial_status, fulfilment: o.fulfillment_status ?? 'unfulfilled' })) }
    }

    /* Square */
    case 'square_recent_payments': {
      const base = process.env.SQUARE_ENVIRONMENT === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com'
      const q = new URLSearchParams({ limit: String(n(i.limit, 20, 100)), sort_order: 'DESC' })
      if (cred.context.location_id) q.set('location_id', s(cred.context.location_id))
      const j = await call(f, `${base}/v2/payments?${q}`, tok, {}, { 'Square-Version': '2024-01-17' }) as { payments?: Array<Record<string, unknown>> }
      return { payments: (j.payments ?? []).map(p => ({ created: p.created_at, amount: Number((p.amount_money as Record<string, number> | undefined)?.amount ?? 0) / 100, currency: (p.amount_money as Record<string, string> | undefined)?.currency ?? 'AUD', status: p.status, source: p.source_type })) }
    }

    /* Slack */
    case 'slack_list_channels': {
      const j = await call(f, 'https://slack.com/api/conversations.list?exclude_archived=true&limit=100&types=public_channel', tok) as { ok?: boolean; error?: string; channels?: Array<Record<string, unknown>> }
      if (!j.ok) return { error: `Slack: ${s(j.error, 'error')}` }
      return { channels: (j.channels ?? []).map(ch => ({ channel_id: ch.id, name: ch.name, member: !!ch.is_member })) }
    }
    case 'slack_post': {
      const j = await call(f, 'https://slack.com/api/chat.postMessage', tok, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel: s(i.channel_id), text: s(i.text) }) }) as { ok?: boolean; error?: string; ts?: string }
      if (!j.ok) return { error: `Slack: ${s(j.error, 'error')}` }
      return { posted: true, ts: j.ts ?? null }
    }
  }

  /* Custom MCP: tools are named mcp__<slug>__<tool> */
  if (tool.startsWith('mcp__')) {
    const remote = tool.split('__').slice(2).join('__')
    return callCustomMcpTool(s(cred.context.url), cred.accessToken || null, remote, i, f, undefined, c.approved ?? null)
  }
  throw new Error('Unknown connector tool: ' + tool)
}

/** Midnight of a YYYY-MM-DD in an IANA zone, as an RFC3339 instant. */
export function localMidnight(ymd: string, tz: string): string {
  const guess = new Date(ymd + 'T00:00:00Z')
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(guess)
  const g = (t: string) => Number(parts.find(p => p.type === t)?.value)
  const asLocal = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'))
  const offset = asLocal - guess.getTime()
  return new Date(guess.getTime() - offset).toISOString()
}

/** Xero dates arrive as "2026-12-20T00:00:00" or "/Date(1766188800000+0000)/". */
export function xeroDate(v: unknown): string | null {
  const str = s(v)
  const m = /\/Date\((\d+)/.exec(str)
  if (m) return new Date(Number(m[1])).toISOString().slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : null
}
