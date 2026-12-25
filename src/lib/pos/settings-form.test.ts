/** POS-1 — a settings form never shows, or saves, values the owner did not choose. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPosSettings, savePosSettings } from './settings-form'
const DEF = { gst_rate: 10, tax_inclusive: true }
const answer = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })))
beforeEach(() => vi.unstubAllGlobals())
describe('settings form', () => {
  it('takes this page\'s saved values only, false included; a new shop gets the defaults', async () => {
    answer({ settings: { gst_rate: 0, tax_inclusive: false, receipt_header: 'older text', id: 'x' } }); expect(await loadPosSettings(DEF)).toEqual({ gst_rate: 0, tax_inclusive: false })
    answer({ settings: { gst_rate: null } }); expect(await loadPosSettings(DEF)).toEqual(DEF); answer({ settings: null }); expect(await loadPosSettings(DEF)).toEqual(DEF)
  })
  it('a failed read is a failure, never the defaults', async () => {
    answer({ error: 'x' }, 500); await expect(loadPosSettings(DEF)).rejects.toThrow(); answer({ error: 'x' }); await expect(loadPosSettings(DEF)).rejects.toThrow()
    answer('<html>', 200); await expect(loadPosSettings(DEF)).rejects.toThrow()
  })
  it('says when it was not saved', async () => {
    answer({ ok: true }); expect(await savePosSettings(DEF)).toBeNull(); answer({ error: 'no' }, 500); expect(await savePosSettings(DEF)).toBe('Not saved. no')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('x') })); expect(await savePosSettings(DEF)).toMatch(/No connection/)
  })
})
