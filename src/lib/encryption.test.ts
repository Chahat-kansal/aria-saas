import { describe, it, expect, beforeAll } from 'vitest'
import { encryptField, decryptFieldSafe } from './encryption'

// LIVE-REPAIR-3 — decryptFieldSafe treated any value containing ':' as ciphertext. A plaintext
// value such as "Dr: Jane Roe" (or a pre-encryption token with a colon) went to decryptField,
// failed, and came back null. Only encryptField's exact output shape (iv24:tag32:ciphertext, hex)
// is decrypted now; everything else passes through unchanged.
//
// MUTATION CHECK: put back `if (!value.includes(':')) return value;` in place of the
// ENCRYPTED_FIELD_RE check and the plaintext-with-colon tests go red.

beforeAll(() => { process.env.ARIA_MASTER_ENCRYPTION_KEY = '22'.repeat(32) })

describe('decryptFieldSafe', () => {
  it('decrypts encryptField output exactly as before', () => {
    const enc = encryptField('Jane Roe', 'b1')
    expect(decryptFieldSafe(enc, 'b1')).toBe('Jane Roe')
  })

  it('a plaintext value containing ":" passes through unchanged', () => {
    expect(decryptFieldSafe('Dr: Jane Roe', 'b1')).toBe('Dr: Jane Roe')
    expect(decryptFieldSafe('a:b:c', 'b1')).toBe('a:b:c')
  })

  it('a plaintext value with no colon passes through unchanged (as before)', () => {
    expect(decryptFieldSafe('plain-token-123', 'b1')).toBe('plain-token-123')
  })

  it('null / undefined / empty still return null', () => {
    expect(decryptFieldSafe(null, 'b1')).toBeNull()
    expect(decryptFieldSafe(undefined, 'b1')).toBeNull()
    expect(decryptFieldSafe('', 'b1')).toBeNull()
  })

  it('a value in the encrypted format that fails to decrypt still returns null (unchanged)', () => {
    const enc = encryptField('Jane Roe', 'b1')
    expect(decryptFieldSafe(enc, 'other-business')).toBeNull()
  })
})
