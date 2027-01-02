/**
 * ARIA-PHONE-7 — AN ERRAND'S RULES, AS CODE. Pure.
 * A model chooses what to press on a website it has never seen, and the website's own words reach that model. So nothing that matters is
 * left to the model: these checks run on every action, whatever it asked for and whatever a page told it.
 *
 *   1 · NEVER THE LAST BUTTON. Paying, confirming, sending, signing up: refused by its own words, its address or its form. The owner presses it.
 *   2 · NEVER A SECRET. No password, card, code, passport, licence, tax or bank field is ever typed in, whatever the value.
 *   3 · ONLY THE PUBLIC WEB, over https.
 *   4 · A PRICE IS ONLY SHOWN IF IT WAS ON THE PAGE, letter for letter.
 */
import { normaliseSiteDomain } from '@/lib/browser-helper/guard'

export interface Item { n: number; tag: string; type: string; text: string; href: string; name: string; value: string; form: string; search: boolean }
export interface Snapshot { url: string; title: string; text: string; items: Item[] }
export type Move =
  | { do: 'goto'; url: string } | { do: 'click'; n: number } | { do: 'type'; n: number; text: string; enter: boolean } | { do: 'select'; n: number; text: string }
  | { do: 'scroll' } | { do: 'back' } | { do: 'wait' }
  | { do: 'stop'; why: 'needs_you' | 'ready'; say: string }
  | { do: 'done'; say: string; options: Option[] }
export interface Option { title: string; detail: string; price: string; url: string }

/** Words on a control that finish something for real. */
export const FINAL_TEXT = /\b(pay|pay\s+now|place\s+(?:my\s+|your\s+)?(?:order|bid)|buy\s+now|buy\s+tickets?\s+now|(?:confirm|complete|finali[sz]e|submit|send)(?:\s+(?:my|your|the|and|&|booking|reservation|order|purchase|payment|request|enquiry|inquiry|message|application|form|details|quote|pay))*|request\s+to\s+book|agree\s+(?:and|&)\s+\w+|accept\s+(?:and|&)\s+\w+|sign\s*up|create\s+(?:an?\s+|my\s+)?account|register|subscribe|donate|delete|unsubscribe|cancel\s+(?:my\s+)?(?:booking|order|reservation)|apple\s*pay|google\s*pay|g\s*pay|paypal|afterpay|klarna|zip\s*pay)\b/i
const FINAL_URL = /(\/pay(?:ment)?s?\b|place-?order|submit-?order|confirm-?(?:order|booking)|\/purchase\b|\/signup\b|\/register\b|unsubscribe|\/delete\b)/i
/** Fields that are never filled in. */
export const SECRET_FIELD = /pass(?:word|code|phrase|port)|card.?(?:number|no|holder)|credit|\bcvv\b|\bcvc\b|security.?code|expiry|exp.?(?:month|year|date)|cc-|\bpin\b|one.?time|\botp\b|verification|(?<!post[ -]?)\bcode\b|licen[cs]e|medicare|\btfn\b|tax.?file|\bbsb\b|account.?(?:number|no)|\biban\b|date.?of.?birth|\bdob\b|birth/i
/** Long runs of digits are card or account numbers, not phone numbers or dates. */
const LONG_NUMBER = /(?:\d[ -]?){13,}/

export function webAddress(raw: string): string | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null
    return normaliseSiteDomain(u.hostname) ? u.toString() : null
  } catch { return null }
}
/** A whole hotel or flight card can be one long link that happens to say "pay at the property". A button, or a short link, is judged by its words. */
export const isFinal = (i: Pick<Item, 'tag' | 'text' | 'href' | 'form' | 'type'>) => (FINAL_TEXT.test(i.text) && (i.tag !== 'a' || i.text.length <= 60)) || FINAL_URL.test(i.href) || (i.type === 'submit' && FINAL_URL.test(i.form))
/** "Book" on a list of tables only leads on. "Book" under a name and a phone number is the booking. */
const CONTACT = /e-?mail|phone|mobile|\btel\b|first.?name|last.?name|full.?name|your name/i
export const afterDetails = (i: Pick<Item, 'tag' | 'text' | 'type'>, s: Snapshot) => s.items.some(x => x.value && !x.search && CONTACT.test(x.name)) && (i.type === 'submit' || /\b(book|reserve|order|enquire|request|join|apply|done|finish|ok)\b/i.test(i.text)) && !/^(next|continue|back|search|edit|change|add|apply (?:code|promo|filter)s?|show|close|select)\b/i.test(i.text)
export const isSecret = (i: Pick<Item, 'type' | 'name' | 'text'>) => i.type === 'password' || SECRET_FIELD.test(i.name) || SECRET_FIELD.test(i.text)

/** What is wrong with a move, in words for the owner; null when it may be made. `final` stops the whole errand there, ready for him. */
export function refuse(m: Move, s: Snapshot): { final?: boolean; secret?: boolean; say: string } | null {
  if (m.do === 'goto') return webAddress(m.url) ? (FINAL_URL.test(new URL(m.url).pathname) ? { final: true, say: 'The next step finishes it' } : null) : { say: 'that address is not an ordinary https website' }
  if (m.do !== 'click' && m.do !== 'type' && m.do !== 'select') return null
  const i = s.items.find(x => x.n === m.n)
  if (!i) return { say: 'there is no number ' + m.n + ' on this page' }
  if (m.do === 'click') {
    if (isFinal(i)) return { final: true, say: 'The next button is “' + (i.text || 'finish').slice(0, 60) + '”' }
    if (afterDetails(i, s)) return { final: true, say: 'The details are filled in and the next button is “' + (i.text || 'send').slice(0, 60) + '”' }
    return i.href && !i.href.startsWith('#') && !/^javascript:/i.test(i.href) && !webAddress(i.href) ? { say: 'that link does not go to an ordinary https website' } : null
  }
  if (isSecret(i)) return { secret: true, say: 'The site asks for ' + (i.name || i.text || 'something private').slice(0, 60).toLowerCase() }
  if (m.do === 'type' && LONG_NUMBER.test(m.text)) return { secret: true, say: 'That looks like a card or account number' }
  // Enter sends a form. Only a search box may be sent that way.
  if (m.do === 'type' && m.enter && !i.search) return { say: 'Enter may only be pressed in a search box' }
  return null
}

const s1 = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')
export function readMove(raw: unknown): Move | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>, n = Number.isInteger(r.n) ? Number(r.n) : -1
  switch (r.do) {
    case 'goto': return s1(r.url, 1500) ? { do: 'goto', url: s1(r.url, 1500) } : null
    case 'click': return n >= 0 ? { do: 'click', n } : null
    case 'type': return n >= 0 && typeof r.text === 'string' ? { do: 'type', n, text: r.text.slice(0, 1000), enter: r.enter === true } : null
    case 'select': return n >= 0 && s1(r.text, 200) ? { do: 'select', n, text: s1(r.text, 200) } : null
    case 'scroll': case 'back': case 'wait': return { do: r.do }
    case 'stop': return { do: 'stop', why: r.why === 'ready' ? 'ready' : 'needs_you', say: s1(r.say, 400) }
    case 'done': return { do: 'done', say: s1(r.say, 700), options: (Array.isArray(r.options) ? r.options : []).slice(0, 6).map(o => { const x = (o ?? {}) as Record<string, unknown>; return { title: s1(x.title, 120), detail: s1(x.detail, 240), price: s1(x.price, 40), url: s1(x.url, 1500) } }).filter(o => o.title) }
    default: return null
  }
}
const flat = (t: string) => t.toLowerCase().replace(/[\s,]+/g, '')
/** Figures come from a page or not at all. An option keeps its price only if that price was read, and its link only if it was there. */
export function honest(options: Option[], seen: string, links: Set<string>): Option[] {
  const all = flat(seen)
  return options.map(o => ({ ...o, price: o.price && /\d/.test(o.price) && all.includes(flat(o.price)) ? o.price : '', url: links.has(o.url) ? o.url : '', detail: dropUnread(o.detail, all) }))
}
/** A sentence loses any dollar or other money figure that no page showed. */
export function dropUnread(text: string, flatSeen: string): string {
  return text.replace(/(?:A?\$|US\$|AUD ?|£|€)\s?\d[\d,]*(?:\.\d+)?/gi, f => (flatSeen.includes(flat(f)) || flatSeen.includes(flat(f.replace(/^[^\d]+/, '$'))) ? f : 'a price I could not check'))
}
export const flatSeen = flat
