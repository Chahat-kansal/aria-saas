/**
 * M29 MODEL-ROUTER — PHONE NUMBERS, EMAILS, CARD, BANK AND TAX NUMBERS STAY WITH US.
 *
 * Before a request goes to an AI company each one is swapped for a stand-in ("[phone#1]"). When the reply comes back
 * the real one is put in again, so the owner, the draft and the tool all see the real number and the model never does.
 *
 * Pure: no network, no clock. The same value always gets the same stand-in inside one request, numbered in the order
 * met, so a growing conversation keeps the same opening words and stays in the provider's cache.
 *
 * NOT covered, on purpose and said plainly: names, street addresses, birthdays, photos and sound. Aria cannot answer
 * "who is lapsing?" without names, and a picture has no text to swap.
 */
export type Vault = { byValue: Map<string, string>; byToken: Map<string, string>; counts: Record<string, number> }
export const newVault = (): Vault => ({ byValue: new Map(), byToken: new Map(), counts: {} })

const TOKEN = /\[(?:phone|email|card|private)#\d+\]/g
/** The end of a streamed piece that may be the start of a stand-in. */
const HALF_TOKEN = /\[(?:p(?:h(?:o(?:n(?:e(?:#\d*)?)?)?)?|r(?:i(?:v(?:a(?:t(?:e(?:#\d*)?)?)?)?)?)?)?|e(?:m(?:a(?:i(?:l(?:#\d*)?)?)?)?)?|c(?:a(?:r(?:d(?:#\d*)?)?)?)?)?$/

const EMAIL = /[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
/** Tax file, BSB, bank account and Medicare numbers, only where the words beside them say so. */
const LABELLED = /\b(tfn|tax[ _]file(?:[ _]number)?|bsb|(?:bank[ _])?account[ _](?:no\.?|number)|medicare(?:[ _](?:no\.?|number))?)(\\?["'\s:#=]{1,8}(?:is\s+)?\\?["']?)(\d(?:[ -]?\d){5,11})(?!\d)/gi
const CARD = /(?<![\w.#-])\d(?:[ -]?\d){14,15}(?![\w-]|\.\d)/g
/** +country numbers; Australian and New Zealand mobiles, landlines; 13/1300/1800 lines are public and left alone. */
const PHONE = /(?<![\w.#/=-])(?:\+\d{1,3}[ -]?(?:\(0\)[ -]?)?\(?\d(?:[ ()-]{0,2}\d){6,11}|61[2-478]\d{8}|\(0[2-8]\)[ -]?\d{4}[ -]?\d{4}|0[2-8](?:[ -]?\d){7,8})(?![\w/-]|\.\d)/g

function luhn(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

function stand(v: Vault, kind: string, value: string): string {
  const had = v.byValue.get(value)
  if (had) return had
  v.counts[kind] = (v.counts[kind] ?? 0) + 1
  const token = `[${kind}#${v.counts[kind]}]`
  v.byValue.set(value, token); v.byToken.set(token, value)
  return token
}

export function hide(text: string, v: Vault): string {
  if (!/@|\d{2}/.test(text)) return text
  return text
    .replace(EMAIL, m => stand(v, 'email', m))
    .replace(LABELLED, (_m, label: string, gap: string, n: string) => label + gap + stand(v, 'private', n))
    .replace(CARD, m => (/^[3-6]/.test(m) && luhn(m.replace(/\D/g, '')) ? stand(v, 'card', m) : m))
    .replace(PHONE, m => stand(v, 'phone', m))
}

/** A stand-in the model made up is left as it is written: never a guess at somebody's number. */
export const show = (text: string, v: Vault): string => text.replace(TOKEN, t => v.byToken.get(t) ?? t)

/** What can be passed on now, and the tail to keep until more arrives. */
export function showPart(text: string, v: Vault): { ready: string; held: string } {
  const cut = text.search(HALF_TOKEN)
  return cut < 0 ? { ready: show(text, v), held: '' } : { ready: show(text.slice(0, cut), v), held: text.slice(cut) }
}

/** Never touched: pictures, signed or encrypted blocks, ids, and the tool definitions (no one's details, and they are cached). */
const LEAVE = new Set(['data', 'signature', 'encrypted_content', 'encrypted_index', 'id', 'tool_use_id', 'model', 'tools', 'custom_id', 'call_id'])

export function walk(node: unknown, f: (s: string) => string): unknown {
  if (typeof node === 'string') return node.startsWith('data:') ? node : f(node)
  if (Array.isArray(node)) return node.map(n => walk(n, f))
  if (!node || typeof node !== 'object') return node
  const o = node as Record<string, unknown>
  // A thinking block is signed by the model: one changed character and the next request is refused.
  if (o.type === 'thinking' || o.type === 'redacted_thinking') return node
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(o)) out[k] = LEAVE.has(k) ? val : walk(val, f)
  return out
}
