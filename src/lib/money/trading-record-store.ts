/** M93h / V10 — trading records the owner has shared. Kept as they were on the day, in agent_settings ('trading_records'). The link's secret is shown once and only its hash is kept. Server only. */
import { randomUUID } from 'node:crypto'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { hashShareToken, isShareTokenShape, newShareToken } from '@/lib/sharing/tokens'
import { loadLenderPack } from './lender-pack'
import { checkCode, toRecord, type TradingRecord } from './trading-record'

const DOC = 'trading_records', KEEP = 20
export const LINK_DAYS = [7, 30, 90] as const
interface Kept { id: string; token_sha256: string; code: string; record: TradingRecord; made_at: string; expires_at: string; stopped_at: string | null }
export interface RecordDoc { records: Kept[] }
export interface Listed { id: string; code: string; from: string; to: string; made_at: string; expires_at: string; stopped: boolean }
const read = (raw: unknown): RecordDoc => ({ records: Array.isArray((raw as RecordDoc | null)?.records) ? (raw as RecordDoc).records : [] })

export async function makeRecord(businessId: string, months: number, days: number, now = new Date()): Promise<{ id: string; token: string; code: string; record: TradingRecord; expires_at: string }> {
  const record = toRecord(await loadLenderPack(businessId, months, now)), token = newShareToken(), k: Kept = { id: randomUUID(), token_sha256: hashShareToken(token), code: checkCode(record), record, made_at: now.toISOString(), expires_at: new Date(now.getTime() + days * 864e5).toISOString(), stopped_at: null }
  await mutateDoc<RecordDoc, null>(businessId, DOC, read, d => ({ doc: { records: [k, ...d.records].slice(0, KEEP) } }))
  return { id: k.id, token, code: k.code, record, expires_at: k.expires_at }
}
export async function listRecords(businessId: string): Promise<Listed[]> {
  return read((await loadDoc(businessId, DOC)).config).records.map(k => ({ id: k.id, code: k.code, from: k.record.from, to: k.record.to, made_at: k.made_at, expires_at: k.expires_at, stopped: !!k.stopped_at }))
}
export async function stopRecord(businessId: string, id: string, now = new Date()): Promise<boolean> {
  const { result } = await mutateDoc<RecordDoc, boolean>(businessId, DOC, read, d => ({ doc: { records: d.records.map(k => (k.id === id ? { ...k, stopped_at: k.stopped_at ?? now.toISOString() } : k)) }, result: d.records.some(k => k.id === id) }))
  return !!result
}
/** For whoever holds the link. null = no such link, stopped or run out: all three look the same from outside. */
export async function openRecord(businessId: string, token: string, now = new Date()): Promise<{ record: TradingRecord; code: string; made_at: string; expires_at: string } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(businessId) || !isShareTokenShape(token)) return null
  const hash = hashShareToken(token), k = read((await loadDoc(businessId, DOC)).config).records.find(r => r.token_sha256 === hash)
  if (!k || k.stopped_at || Date.parse(k.expires_at) <= now.getTime()) return null
  // The stored figures themselves are checked too.
  if (checkCode(k.record) !== k.code) { console.error('[trading-record] stored figures do not match their code:', k.id); return null }
  return { record: k.record, code: k.code, made_at: k.made_at, expires_at: k.expires_at }
}
