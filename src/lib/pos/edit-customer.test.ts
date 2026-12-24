import { describe, expect, it } from 'vitest'
import { customerChange, saveProblem } from './edit-customer'
const was = { id: 'c', name: 'Maya', phone: '0412 345 678', email: null }
describe('FEAT-186 — editing a customer', () => {
  it('sends only what changed, with the phone in the form it is looked up by', () => {
    expect(customerChange(was, { name: 'Maya', phone: '0412 345 678', email: '' })).toEqual({ patch: {} })
    expect(customerChange(was, { name: ' Maya  Rao ', phone: '0412345678', email: 'm@x.au' })).toEqual({ patch: { name: 'Maya Rao', email: 'm@x.au' } })
    expect(customerChange(was, { name: 'Maya', phone: '0499 111 222', email: '' })).toEqual({ patch: { phone: '+61499111222' } })
    expect(customerChange(was, { name: 'Maya', phone: '', email: '' })).toEqual({ patch: { phone: null } })
  })
  it('says what is wrong instead of saving it', () => {
    for (const bad of [{ name: ' ', phone: '', email: '' }, { name: 'M', phone: '123', email: '' }, { name: 'M', phone: '', email: 'nope' }]) expect(customerChange(was, bad)).toHaveProperty('error')
    expect(saveProblem('duplicate key value violates unique constraint "pos_customers_phone_uniq"')).toContain('already has this phone')
    expect(saveProblem('column x does not exist')).not.toContain('column')
  })
})
