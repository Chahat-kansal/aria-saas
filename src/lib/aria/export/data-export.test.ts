import { describe, it, expect } from 'vitest'
import { inflateRawSync } from 'node:zlib'
import { buildZip, crc32 } from './zip'
import { redactRow, toCsv, assertOneBusiness, buildBusinessExport, exportPath, EXPORT_TABLES } from './data-export'
import { retentionPatch } from '../privacy/retention'

/** Read a zip back (local headers) — proves the writer's output is a real archive. */
function unzip(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {}
  let o = 0
  while (buf.readUInt32LE(o) === 0x04034b50) {
    const comp = buf.readUInt32LE(o + 18), nameLen = buf.readUInt16LE(o + 26), extra = buf.readUInt16LE(o + 28)
    const name = buf.subarray(o + 30, o + 30 + nameLen).toString('utf8')
    const data = inflateRawSync(buf.subarray(o + 30 + nameLen + extra, o + 30 + nameLen + extra + comp))
    expect(crc32(data)).toBe(buf.readUInt32LE(o + 14))
    out[name] = data.toString('utf8')
    o += 30 + nameLen + extra + comp
  }
  expect(buf.readUInt32LE(buf.length - 22)).toBe(0x06054b50)
  return out
}

describe('PARITY-14+15 P2 — zip writer', () => {
  it('round-trips names (UTF-8) and contents with correct CRCs', () => {
    const z = unzip(buildZip([{ name: 'a.txt', data: 'hello' }, { name: 'café/b.json', data: '{"x":1}' }]))
    expect(z).toEqual({ 'a.txt': 'hello', 'café/b.json': '{"x":1}' })
  })
  it('table CRC matches the known IEEE vector', () => { expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926) })
})

describe('export content rules', () => {
  it('drops credentials and staff bank/TFN; keeps ordinary columns', () => {
    const r = redactRow({ id: 1, name: 'x', access_token_encrypted: 'c', pin_hash: 'h', auth_state_token: 't', tax_file_number: '123', bank_account_number: '9', bank_bsb: '0', email_enc: 'e', mobile: '04' })
    expect(Object.keys(r).sort()).toEqual(['id', 'mobile', 'name'])
  })
  it('CSV quotes, and neutralises spreadsheet formulas', () => {
    expect(toCsv([{ a: 'x,y', b: '=HYPERLINK("bad")' }])).toBe('a,b\r\n"x,y","\'=HYPERLINK(""bad"")"\r\n')
  })
  it('a row from another business fails the read (scope enforced twice)', () => {
    expect(() => assertOneBusiness('pos_sales', 'A', [{ business_id: 'A' }, { business_id: 'B' }])).toThrow(/scope violation/)
  })
  it('path is the business prefix the table CHECK demands', () => { expect(exportPath('biz', 'e1')).toBe('biz/e1.zip') })
})

/** Fake db: every table holds rows for A and B; records the filters each read used. */
function twoBusinessDb(opts: { ignoreFilter?: boolean } = {}) {
  const reads: Array<{ table: string; business_id: unknown }> = []
  return {
    reads,
    from(table: string) {
      const f: Record<string, unknown> = {}
      const q: Record<string, unknown> = {
        select: () => q, order: () => q,
        eq: (k: string, v: unknown) => { f[k] = v; return q },
        range: async (from: number) => {
          reads.push({ table, business_id: f.business_id })
          if (from > 0) return { data: [], error: null }
          const all = [{ id: 1, business_id: 'A', note: 'mine', access_token_encrypted: 'SECRET-A' }, { id: 2, business_id: 'B', note: 'theirs' }]
          return { data: opts.ignoreFilter ? all : all.filter(r => r.business_id === f.business_id), error: null }
        },
      }
      return q
    },
  }
}

describe('buildBusinessExport — one business only', () => {
  it('every table is read with business_id = the exporting business; no other business\'s row, no secret, in the zip', async () => {
    const db = twoBusinessDb()
    const built = await buildBusinessExport('A', { db: db as never, now: new Date('2026-12-21T00:00:00Z') })
    expect(db.reads.length).toBeGreaterThanOrEqual(EXPORT_TABLES.length)
    expect(db.reads.every(r => r.business_id === 'A')).toBe(true)
    const files = unzip(built.zip)
    const all = Object.values(files).join('\n')
    expect(all).toContain('mine'); expect(all).not.toContain('theirs'); expect(all).not.toContain('SECRET-A')
    expect(files['README.txt']).toMatch(/Every table was read in full/)
  })
  it('a query that leaked another business\'s rows is caught: that table is marked failed, its rows are not shipped', async () => {
    const built = await buildBusinessExport('A', { db: twoBusinessDb({ ignoreFilter: true }) as never })
    const files = unzip(built.zip)
    expect(Object.values(files).join('\n')).not.toContain('theirs')
    expect(built.tables.every(t => t.error && /scope violation/.test(t.error))).toBe(true)
    expect(files['README.txt']).toMatch(/NOT INCLUDED/)
  })
})

describe('retention choices', () => {
  it('accepts only the CHECK\'s values; null = keep (not for evidence)', () => {
    expect(retentionPatch({ chat_days: 90 })).toEqual({ ok: true, cols: { chat_retention_days: 90 } })
    expect(retentionPatch({ files_days: null })).toEqual({ ok: true, cols: { files_retention_days: null } })
    expect(retentionPatch({ chat_days: 45 }).ok).toBe(false)
    expect(retentionPatch({ evidence_days: null }).ok).toBe(false)
    expect(retentionPatch({}).ok).toBe(false)
  })
})
