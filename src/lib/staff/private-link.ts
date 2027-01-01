/**
 * TEAM-3 — a private link for someone with no login: a new starter's paperwork, an applicant's own page. The link names the
 * business, the record and a version, and is signed with the server's own secret, so it cannot be guessed or altered. The
 * owner can copy it again at any time; making a new one raises the version and the old link stops working. Server only.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export type LinkPurpose = 'join' | 'applicant' | 'pay' | 'waitlist' | 'report'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const secret = () => { const s = process.env.MANAGER_TOKEN_SECRET ?? process.env.CRON_SECRET; if (!s) throw new Error('MANAGER_TOKEN_SECRET (or CRON_SECRET) is not set'); return s }
const raw = (id: string) => { if (!UUID.test(id)) throw new Error('private link needs a uuid'); return Buffer.from(id.replace(/-/g, ''), 'hex') }
const asUuid = (b: Buffer) => b.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
const mac = (purpose: LinkPurpose, body: Buffer) => createHmac('sha256', secret()).update('team3-link:' + purpose + ':').update(body).digest().subarray(0, 20)

export function makeLink(purpose: LinkPurpose, businessId: string, id: string, version: number): string {
  const v = Buffer.alloc(2); v.writeUInt16BE(version % 65536)
  const body = Buffer.concat([raw(businessId), raw(id), v])
  return Buffer.concat([body, mac(purpose, body)]).toString('base64url')
}

export function readLink(purpose: LinkPurpose, token: string): { businessId: string; id: string; version: number } | null {
  if (!/^[A-Za-z0-9_-]{72}$/.test(token)) return null
  const b = Buffer.from(token, 'base64url')
  if (b.length !== 54) return null
  const body = b.subarray(0, 34)
  if (!timingSafeEqual(b.subarray(34), mac(purpose, body))) return null
  return { businessId: asUuid(body.subarray(0, 16)), id: asUuid(body.subarray(16, 32)), version: body.readUInt16BE(32) }
}
