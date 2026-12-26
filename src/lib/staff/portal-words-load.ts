/** TEAM-8 — gets the words of the language this phone is set to. English needs none. One language is ever downloaded: the one chosen. */
import { loadJson } from '@/lib/ui/load-json'
import { addWords, hasWords, LANG_KEY, langOf, type Lang, type Table } from './portal-lang'
import { WORD_FILES } from './portal-words-files'

const WAIT = 10_000
type Early = { lang: string; words: Promise<Table | null> }
/**
 * Runs in the page's first answer, before any of the app's code has arrived, so a person who reads Hindi has their words by the time there is something to draw.
 * It only fetches; a failure here is nothing, `loadWords` asks again.
 */
export const EARLY_WORDS = `(function(){try{var f=${JSON.stringify(WORD_FILES)},l=localStorage.getItem('${LANG_KEY}');if(!l||!Object.prototype.hasOwnProperty.call(f,l))return;var c=new AbortController();setTimeout(function(){c.abort()},${WAIT});window.__staffWords={lang:l,words:fetch(f[l],{signal:c.signal}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}}catch(e){}})()`

/**
 * The buttons are on the page a moment before the code behind them. A button pressed in that moment is dimmed and kept, and pressed for the person once when the code is here (`pressHeld`):
 * the last one only, and not when more than fifteen seconds have gone. A link works by itself.
 */
const HOLD_TAPS = `document.addEventListener('click',window.__staffHold=function(v){var b=v.target&&v.target.closest&&v.target.closest('main button');if(!b||b.disabled)return;v.preventDefault();v.stopImmediatePropagation();var o=window.__staffHeld;if(o)o.b.style.opacity='';window.__staffHeld={b:b,at:Date.now()};b.style.opacity='.6'},true);`
type Held = { __staffHold?: (e: Event) => void; __staffHeld?: { b: HTMLElement; at: number } }
export function pressHeld() {
  const w = window as unknown as Held, held = w.__staffHeld
  if (w.__staffHold) document.removeEventListener('click', w.__staffHold, true)
  w.__staffHold = undefined; w.__staffHeld = undefined
  if (!held) return
  held.b.style.opacity = ''
  if (held.b.isConnected && Date.now() - held.at < 15_000) held.b.click()
}
/**
 * The first answer's page already has its words in it, so nothing is fetched. If this phone is set to another language than the server was told (it had no way to be told yet), the page is
 * held back until the right words are here: nobody sees it in one language and then another.
 */
export const firstScript = (lang: Lang) => `(function(){try{var e=document.documentElement,l=localStorage.getItem('${LANG_KEY}')||'en';${HOLD_TAPS}e.lang='${langOf(lang).locale.slice(0, 2)}';e.dir='${langOf(lang).dir}';if(l!=='${lang}'&&(l==='en'||Object.prototype.hasOwnProperty.call(${JSON.stringify(WORD_FILES)},l))){e.setAttribute('data-staff-wait','');var s=document.createElement('style');s.textContent='html[data-staff-wait] body{visibility:hidden}';document.head.appendChild(s);setTimeout(function(){e.removeAttribute('data-staff-wait')},${WAIT * 2})}}catch(e){}})()`

const good = (t: unknown): t is Table => !!t && typeof t === 'object' && typeof (t as Table)['Try again'] === 'string'
/** true = the words are here. false = they could not be had, and the app stays in the language it is in. Never throws. */
export async function loadWords(lang: Lang): Promise<boolean> {
  if (lang === 'en' || hasWords(lang)) return true
  const w = window as unknown as { __staffWords?: Early }, early = w.__staffWords; w.__staffWords = undefined
  try {
    let t: unknown = early?.lang === lang ? await early.words : null
    if (!good(t)) t = await loadJson<Table>(WORD_FILES[lang], { timeoutMs: WAIT, partial: true })
    if (!good(t)) return false
    addWords(lang, t); return true
  } catch { return false }
}
