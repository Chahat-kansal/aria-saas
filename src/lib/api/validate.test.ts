import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  validateBody, validateOptionalBody, validateInput, zId, zNumeric, zFlag, zJsonObject,
} from './validate'

// M21 ZOD-BOUNDARY phase 2 — the helpers every migrated route reads its body through.
//
// MUTATION CHECK: in validateOptionalBody, change the catch to rethrow (or drop the null check)
// and "treats a missing body as {}" goes red; make validateInput return { data: value } without
// parsing and the three "refuses" tests go red.

const Body = z.object({
  product_id: zId.optional(),
  quantity: zNumeric.optional(),
  notify: zFlag.optional(),
  meta: zJsonObject.optional(),
  name: z.string().optional(),
}).passthrough()

function post(body: string | undefined): Request {
  return new Request('http://aria.test/api/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })
}

async function status(r: { data: unknown } | { error: Response }): Promise<number | 'ok'> {
  return 'error' in r ? r.error.status : 'ok'
}

describe('validateInput', () => {
  it('accepts every form the wide primitives exist for', () => {
    for (const v of [
      { product_id: 'a3f1', quantity: 2, notify: true },
      { product_id: 17, quantity: '2.5', notify: 'true' },
      { notify: 0, meta: { any: ['thing'] } },
      {},
    ]) {
      const r = validateInput(v, Body)
      expect('data' in r, JSON.stringify(v)).toBe(true)
    }
  })

  it('keeps fields the schema does not name (an older client may still send them)', () => {
    const r = validateInput({ name: 'Flat white', legacy_field: 'kept' }, Body)
    expect('data' in r && (r.data as Record<string, unknown>).legacy_field).toBe('kept')
  })

  it('refuses a value of the wrong type, with a 400 that names the field', async () => {
    const r = validateInput({ quantity: { $gt: 0 } }, Body)
    expect(await status(r)).toBe(400)
    if ('error' in r) {
      const json = await r.error.json()
      expect(json.error).toBe('Invalid request')
      expect(Object.keys(json.details.fieldErrors)).toEqual(['quantity'])
    }
  })

  it('refuses an array where one id is expected', async () => {
    expect(await status(validateInput({ product_id: ['a', 'b'] }, Body))).toBe(400)
  })

  it('refuses a body that is not an object', async () => {
    expect(await status(validateInput('DROP TABLE', Body))).toBe(400)
    expect(await status(validateInput([1, 2, 3], Body))).toBe(400)
  })
})

describe('validateOptionalBody', () => {
  it('treats a missing body as {} — what `req.json().catch(() => ({}))` did', async () => {
    const r = await validateOptionalBody(post(undefined), Body)
    expect('data' in r && r.data).toEqual({})
  })

  it('treats an unparseable body and a literal null as {}', async () => {
    const a = await validateOptionalBody(post('not json'), Body)
    const b = await validateOptionalBody(post('null'), Body)
    expect('data' in a && a.data).toEqual({})
    expect('data' in b && b.data).toEqual({})
  })

  it('still validates a body that is present', async () => {
    const ok = await validateOptionalBody(post(JSON.stringify({ quantity: '3' })), Body)
    const bad = await validateOptionalBody(post(JSON.stringify({ name: 42 })), Body)
    expect(await status(ok)).toBe('ok')
    expect(await status(bad)).toBe(400)
  })
})

describe('validateBody (unchanged by M21)', () => {
  it('still answers 400 for a body that is not JSON', async () => {
    const r = await validateBody(post('not json'), Body)
    expect(await status(r)).toBe(400)
  })
})
