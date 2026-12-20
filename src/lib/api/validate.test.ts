import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  validateBody, validateOptionalBody, validateInput, zId, zNumeric, zFlag, zJsonObject,
  validateQuery, queryObject, validateForm, parseForm, formObject, zFormText, zFormFile,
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

// M21 B6 — validateQuery / queryObject. MUTATION CHECK: make queryObject keep the LAST value
// ("first value, like get()" goes red) or make validateQuery skip the parse ("refuses" goes red).

describe('validateQuery — the query-string boundary', () => {
  const Q = z.object({ id: z.string().optional(), limit: z.string().regex(/^\d+$/).optional() }).passthrough()
  const get = (qs: string) => new Request('http://aria.test/api/x' + qs)

  it('takes each key\'s first value, like searchParams.get()', () => {
    expect(queryObject(new URLSearchParams('a=1&a=2&b=3'))).toEqual({ a: '1', b: '3' })
  })

  it('returns the data and the SAME params, so get/getAll/has are unchanged', () => {
    const r = validateQuery(get('?id=x&tag=a&tag=b'), Q)
    expect('error' in r).toBe(false)
    if ('error' in r) return
    expect(r.data.id).toBe('x')
    expect(r.params.get('id')).toBe('x')
    expect(r.params.getAll('tag')).toEqual(['a', 'b'])
    expect(r.params.get('missing')).toBeNull()
  })

  it('an empty query string is {}', () => {
    const r = validateQuery(get(''), Q)
    expect('error' in r ? 'error' : r.data).toEqual({})
  })

  it('refuses a value the schema rejects, with a 400', () => {
    const r = validateQuery(get('?limit=abc'), Q)
    expect('error' in r ? r.error.status : 'ok').toBe(400)
  })
})

// M21 B6 — validateForm / parseForm. MUTATION CHECK: make parseForm return an error for an unreadable
// body ("keeps the route's own answer" goes red) or make formObject keep the LAST value.
describe('validateForm / parseForm — the multipart boundary', () => {
  const F = z.object({ file: zFormFile.optional(), kind: zFormText.optional() }).passthrough()
  const multipart = (fd: FormData) => new Request('http://aria.test/api/x', { method: 'POST', body: fd })
  const notMultipart = () => new Request('http://aria.test/api/x', { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } })

  it('returns the data and the SAME form, so get/getAll are unchanged', async () => {
    const fd = new FormData()
    fd.append('file', new Blob(['a']), 'a.txt'); fd.append('kind', 'image'); fd.append('kind', 'video')
    const r = await validateForm(multipart(fd), F)
    expect('error' in r).toBe(false)
    if ('error' in r) return
    expect(r.data.kind).toBe('image')
    expect(r.form.getAll('kind')).toEqual(['image', 'video'])
    expect(formObject(r.form).kind).toBe('image')
  })

  it('validateForm: an unreadable body is a 400', async () => {
    const r = await validateForm(notMultipart(), F)
    expect('error' in r ? r.error.status : 'ok').toBe(400)
  })

  it('parseForm: an unreadable body gives form null, so the route keeps its own answer', async () => {
    const r = await parseForm(notMultipart(), F)
    expect('error' in r).toBe(false)
    if ('error' in r) return
    expect(r.form).toBeNull()
  })

  it('refuses a file where text is expected, with a 400', async () => {
    const fd = new FormData()
    fd.append('kind', new Blob(['x']), 'x.bin')
    const r = await parseForm(multipart(fd), F)
    expect('error' in r ? r.error.status : 'ok').toBe(400)
  })
})
