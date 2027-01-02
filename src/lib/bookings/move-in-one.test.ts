/** BEAT-THEM-2 — what each answer of the database function means. */
import { expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: h.rpc } }))
import { moveInOne } from './move-in-one'

const go = (error: { code: string; message: string } | null, data: unknown = null) => { h.rpc.mockResolvedValueOnce({ data, error }); return moveInOne('b', [{ booking_id: 'k', from: 'x', to: 'y', name: 'Ann' } as never], { p_party_size: 6 }) }
it('sends ids only, and gives back the booking', async () => {
  expect(await go(null, { id: 'n' })).toEqual({ state: 'done', booking: { id: 'n' } })
  expect(h.rpc).toHaveBeenCalledWith('move_bookings_atomic', { p_business_id: 'b', p_moves: [{ booking_id: 'k', from: 'x', to: 'y' }], p_book: { p_party_size: 6 } })
})
it.each([['P0001', 'changed'], ['40P01', 'changed'], ['PGRST202', 'no_function'], ['42883', 'no_function']])('%s is %s', async (code, state) => { expect(await go({ code, message: 'm' })).toEqual({ state }) })
it('any other fault is not read as an answer', async () => { await expect(go({ code: '23514', message: 'check' })).rejects.toThrow(/not moved/) })
