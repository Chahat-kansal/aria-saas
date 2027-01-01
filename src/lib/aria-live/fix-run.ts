/** ARIA-LIVE-1 — does what a find offers. Browser only. Says it worked only after the server has said so. */
import { saveFetch } from '@/lib/api/save-fetch'
import { answerBody, type Fix } from './find-types'

type Result = { ok: true; words: string } | { ok: false; words: string }
const call = async (s: { url: string; method: string; body: Record<string, unknown> }): Promise<{ ok: boolean; j: Record<string, unknown> }> => {
  const r = await saveFetch(s.url, { inline: true, method: s.method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s.body) })
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, unknown> }
}
const sorry = (j: Record<string, unknown>) => (typeof j.error === 'string' && j.error.length < 160 ? j.error : 'That didn’t go through. Try again.')
/** `value` is what the owner typed: the time, the amount, or the reply they have read. */
export async function runFix(f: Extract<Fix, { type: 'tap' | 'ask' | 'write' }>, value = ''): Promise<Result> {
  let body = f.body
  if (f.type === 'ask') { const a = answerBody(f, value); if ('error' in a) return { ok: false, words: a.error }; body = a.body }
  if (f.type === 'write') { if (!value.trim()) return { ok: false, words: 'There is nothing written yet.' }; body = { ...f.body, [f.field]: value.trim() } }
  const r = await call({ ...f, body }).catch(() => ({ ok: false, j: {} }))
  return r.ok ? { ok: true, words: f.done } : { ok: false, words: sorry(r.j) }
}
export async function draftFix(f: Extract<Fix, { type: 'write' }>): Promise<Result> {
  const r = await call(f.draft).catch(() => ({ ok: false, j: {} as Record<string, unknown> })), t = r.j.draft
  return r.ok && typeof t === 'string' && t ? { ok: true, words: t } : { ok: false, words: sorry(r.j) }
}

/** Put off for today, on this device. */
const key = () => 'aria_later:' + new Date().toLocaleDateString('en-CA')
export function readLater(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(key()) ?? '[]') as string[]) } catch { return new Set() } }
export function addLater(id: string): Set<string> { const s = readLater(); s.add(id); try { for (const k of Object.keys(localStorage)) if (k.startsWith('aria_later:') && k !== key()) localStorage.removeItem(k); localStorage.setItem(key(), JSON.stringify([...s])) } catch { /* until the page closes */ } return s }

/** The row on a page that is about one of these words. The biggest box that is still one row (it stops where its neighbours look the same), so she stands on it and not on a word. */
export function spotOn(doc: Document, words: string[]): HTMLElement | null {
  const root = doc.querySelector<HTMLElement>('main, #main-content') ?? doc.body, want = words.map(w => w.trim().toLowerCase()).filter(w => w.length > 2)
  if (!root || !want.length) return null
  const w = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n: Node | null, seen = 0
  while ((n = w.nextNode()) && seen++ < 6000) {
    const t = (n.textContent ?? '').trim().toLowerCase(); if (!t || t.length > 200 || !want.some(x => t === x || (x.length > 4 && t.includes(x)))) continue
    let e = n.parentElement; if (!e || e.closest('.al-desk, script, style, [hidden]')) continue
    const twin = (x: Element) => x.getBoundingClientRect().height >= 26 && [...(x.parentElement?.children ?? [])].some(y => y !== x && y.tagName === x.tagName && y.className === x.className)
    for (let up = e.parentElement; up && up !== root; up = up.parentElement) { const r = up.getBoundingClientRect(); if (r.height > 130 || r.height === 0 || (twin(e) && e.getBoundingClientRect().width > 170)) break; e = up }
    const r = e.getBoundingClientRect(); if (r.width > 90 && r.height > 14) return e
  }
  return null
}
