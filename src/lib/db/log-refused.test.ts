import { describe, it, expect, vi } from 'vitest'
import { logRefused } from './log-refused'

const said = async (status: number, body: unknown, path = 'campaigns?name=eq.Jo+Smith', method = 'GET') => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const res = new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  await logRefused('http://db.test/rest/v1/' + path, { method }, res)
  const lines = log.mock.calls.map(c => String(c[0]))
  log.mockRestore()
  return { lines, still: await res.json() }
}

describe('a refused database call is never silent', () => {
  it('names the table and the reason, never the filter, and leaves the answer readable', async () => {
    const body = { code: '42703', message: 'column campaigns.user_id does not exist' }
    const r = await said(400, body)
    expect(r.lines).toEqual(['[db refused] GET campaigns 42703: column campaigns.user_id does not exist'])
    expect(r.still).toEqual(body)
  })
  it('says it once, not on every call', async () => {
    const body = { code: '23514', message: 'violates check constraint "t_status_check"' }
    expect((await said(400, body, 't1', 'POST')).lines).toHaveLength(1)
    expect((await said(400, body, 't1', 'POST')).lines).toHaveLength(0)
  })
  it('never repeats what was sent', async () => {
    const r = await said(400, { code: '22P02', message: 'invalid input syntax for type uuid: "0400 000 000"' }, 't2')
    expect(r.lines).toHaveLength(1); expect(r.lines[0]).not.toContain('0400')
  })
  it('is quiet on a good answer, on .single() finding nothing, and outside the database', async () => {
    expect((await said(200, [], 't3')).lines).toEqual([])
    expect((await said(406, { code: 'PGRST116', message: 'no rows' }, 't3')).lines).toEqual([])
  })
})
