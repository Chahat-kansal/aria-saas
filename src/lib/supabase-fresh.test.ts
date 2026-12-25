import { afterEach, describe, expect, it, vi } from 'vitest'
import { freshFetch } from './supabase-fresh'
const url = 'https://x.supabase.co/rest/v1/pos_sales?select=id'
const answer = () => vi.stubGlobal('fetch', async () => new Response(null, { status: 200, headers: { 'content-range': '0-999/1804' } }))
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
describe('the warning for a list cut short', () => {
  it('speaks when 1,000 rows came back and no page was asked for', async () => {
    answer(); const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    await freshFetch(url, { method: 'GET' })
    expect(said).toHaveBeenCalledWith(expect.stringContaining('stopped at 1,000 rows'), 'pos_sales')
  })
  it('says nothing for a count, which reads no rows, or for a page that was asked for', async () => {
    answer(); const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    await freshFetch(url, { method: 'HEAD' }); await freshFetch(url + '&offset=0&limit=1000', { method: 'GET' })
    expect(said).not.toHaveBeenCalled()
  })
})
