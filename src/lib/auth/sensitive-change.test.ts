import { describe, it, expect } from 'vitest'
import { changesBankDetails } from './sensitive-change'

describe('changesBankDetails', () => {
  const now = { bank_bsb: '063-000', bank_account_number: '12345678', bank_account_name: 'Sam Lee', bank_account: null }
  it('re-saving the same values is not a change (the profile form re-sends everything)', () => {
    expect(changesBankDetails(now, { ...now, first_name: 'Sam' })).toBe(false)
    expect(changesBankDetails(now, { bank_account_number: ' 1234 5678 ' })).toBe(false)
  })
  it('a new BSB or account number IS a change', () => {
    expect(changesBankDetails(now, { bank_bsb: '062-000' })).toBe(true)
    expect(changesBankDetails(now, { bank_account_number: '87654321' })).toBe(true)
  })
  it('clearing a bank field is a change; empty string equals null', () => {
    expect(changesBankDetails(now, { bank_bsb: '' })).toBe(true)
    expect(changesBankDetails({ bank_bsb: null }, { bank_bsb: '' })).toBe(false)
  })
  it('fields absent from the body are untouched; fields the route ignores are not checked', () => {
    expect(changesBankDetails(now, { mobile: '0400' })).toBe(false)
    expect(changesBankDetails(now, { bank_account: '999' }, ['bank_bsb', 'bank_account_number', 'bank_account_name'])).toBe(false)
  })
})
