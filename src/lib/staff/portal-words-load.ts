/** TEAM-8 — gets the words of the language this phone is set to. English needs none. One language is ever downloaded: the one chosen. */
import { loadJson } from '@/lib/ui/load-json'
import { addWords, hasWords, LANG_KEY, type Lang, type Table } from './portal-lang'
import { WORD_FILES } from './portal-words-files'

const WAIT = 10_000
type Early = { lang: string; words: Promise<Table | null> }
/**
 * Runs in the page's first answer, before any of the app's code has arrived, so a person who reads Hindi has their words by the time there is something to draw.
 * It only fetches; a failure here is nothing, `loadWords` asks again.
 */
export const EARLY_WORDS = `(function(){try{var f=${JSON.stringify(WORD_FILES)},l=localStorage.getItem('${LANG_KEY}');if(!l||!Object.prototype.hasOwnProperty.call(f,l))return;var c=new AbortController();setTimeout(function(){c.abort()},${WAIT});window.__staffWords={lang:l,words:fetch(f[l],{signal:c.signal}).then(function(r){return r.ok?r.json():null}).catch(function(){return null})}}catch(e){}})()`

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
