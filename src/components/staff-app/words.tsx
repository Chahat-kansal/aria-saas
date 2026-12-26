'use client'
/** TEAM-8 — which language the staff app is in on this phone, and the words in it (lib/staff/portal-words.ts). Outside the provider, everything is English. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { sayClock, sayTimes, shortClock } from '@/lib/staff/clock-words'
import { LANG_COOKIE, remember } from '@/lib/staff/first-path'
import { addWords, hasWords, known, LANG_KEY, langOf, LANGS, readLang, say, sayAt, sayDay, type Lang, type Table } from '@/lib/staff/portal-lang'
import type { Phrase } from '@/lib/staff/portal-words'
import { loadWords } from '@/lib/staff/portal-words-load'

interface Words { lang: Lang; /** false = the words could not be had, and nothing has changed. */ setLang: (l: Lang) => Promise<boolean>; /** A language is chosen on this phone and its words are not here yet: nothing is drawn in English meanwhile. */ waiting: boolean; /** Chosen, but its words could not be had: the app is in English. */ missed: Lang | null }
const Here = createContext<Words>({ lang: 'en', setLang: async () => true, waiting: false, missed: null })
// Before the first paint in a browser. On the server there is no paint, and React warns about the other one.
const useFirst = typeof window === 'undefined' ? useEffect : useLayoutEffect
/** What the server drew the very first page in: the language this phone told it, and that language's words. */
export interface FirstWords { lang: Lang; words: Table | null }
/** The page may be drawn: it was held back only if the server had drawn it in another language than this phone is set to (portal-words-load.ts). */
const show = () => document.documentElement.removeAttribute('data-staff-wait')
export function WordsProvider({ children, first }: { children: ReactNode; first?: FirstWords }) {
  const [x, set] = useState<Omit<Words, 'setLang'>>(() => { if (first?.words && !hasWords(first.lang)) addWords(first.lang, first.words); return { lang: first && hasWords(first.lang) ? first.lang : 'en', waiting: false, missed: null } }), turn = useRef(0)
  const { lang } = x
  /** `keep` = their own choice just now. If it fails the choice from before stands. On opening, a failure means English until there is a signal. */
  const go = useCallback(async (l: Lang, keep: boolean) => {
    const mine = ++turn.current, ok = await loadWords(l)
    if (mine !== turn.current) return ok
    if (ok) { set({ lang: l, waiting: false, missed: null }); if (keep) { try { localStorage.setItem(LANG_KEY, l) } catch { /* for this visit */ } remember(LANG_COOKIE, l) } } else set(v => ({ ...v, waiting: false, missed: l }))
    return ok
  }, [])
  const setLang = useCallback((l: Lang) => go(l, true), [go])
  useFirst(() => {
    let l: Lang = 'en'; try { l = readLang(localStorage.getItem(LANG_KEY)) } catch { /* no storage: English */ }
    remember(LANG_COOKIE, l)
    if (l === first?.lang) return
    if (l === 'en') { set({ lang: l, waiting: false, missed: null }); return }
    if (hasWords(l)) { set({ lang: l, waiting: false, missed: null }); return }
    set(v => ({ ...v, waiting: true })); void go(l, false)
  }, [go, first?.lang])
  useEffect(() => { if (!x.waiting) show() }, [x])
  // No signal when it was asked for: asked again when there is one.
  useEffect(() => { const l = x.missed; if (!l) return; const again = () => void go(l, true); window.addEventListener('online', again); return () => window.removeEventListener('online', again) }, [x.missed, go])
  const v = useMemo(() => ({ ...x, setLang }), [x, setLang])
  // Said on the page itself too, so the browser, a screen reader and anything drawn over the page agree. Put back when the person leaves the staff app.
  useEffect(() => {
    const el = document.documentElement, was = { lang: el.lang, dir: el.dir }
    el.lang = langOf(lang).locale.slice(0, 2); el.dir = langOf(lang).dir
    return () => { el.lang = was.lang; el.dir = was.dir }
  }, [lang])
  // The page's own `lang` is what a screen reader reads by, and `dir` turns the whole app round for Arabic.
  return <Here.Provider value={v}><div lang={langOf(lang).locale.slice(0, 2)} dir={langOf(lang).dir}>{children}</div></Here.Provider>
}
/** `w` a sentence of ours, `known` one the server wrote, `day` a date, `times` a start and finish. */
export function useWords() {
  const { lang, setLang, waiting, missed } = useContext(Here)
  return useMemo(() => ({
    lang, setLang, waiting, missed, dir: langOf(lang).dir,
    w: (en: Phrase, v?: Record<string, string | number>) => say(lang, en, v), known: (text: string) => known(lang, text),
    day: (naive: string, o?: Intl.DateTimeFormatOptions) => sayDay(lang, naive, o),
    /** A moment, on this phone's own clock: the time if it was today, the day and time if not. */
    at: (iso: string) => sayAt(lang, iso),
    /** Both ends in full, "2:30 pm to 8:30 pm": a start that borrows its am or pm from the finish is read wrongly at a glance. */
    times: (start: string, end: string) => sayTimes(lang, start.slice(11, 16), end.slice(11, 16)),
    /** One time of day, given as the venue's own "08:00"; and the shortest form of it, for a day cell. */
    clock: (hhmm: string) => sayClock(lang, hhmm), shortTime: (hhmm: string) => shortClock(lang, hhmm),
  }), [lang, setLang, waiting, missed])
}
/** Each language in its own name, so it can be found by somebody who cannot read the one that is on. */
export function LanguagePicker({ onPick }: { onPick?: (l: Lang) => void }) {
  const { lang, setLang, missed, w } = useWords(), [getting, setGetting] = useState<Lang | null>(null)
  const pick = async (l: Lang) => { setGetting(l); const ok = await setLang(l); setGetting(null); if (ok) onPick?.(l) }
  return <>
    <select data-testid="language" translate="no" aria-label={w('Language')} aria-busy={!!getting || undefined} disabled={!!getting} value={getting ?? lang} onChange={e => void pick(readLang(e.target.value))} style={{ width: '100%', minHeight: 48, borderRadius: 10, border: '1px solid #BDBFB2', padding: '10px 13px', fontSize: '1rem', color: '#1C2620', background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' }}>{LANGS.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}</select>
    {missed && !getting && <div data-testid="load-failed" role="alert" style={{ marginTop: 10 }}>
      <p style={{ margin: 0, fontSize: '0.90625rem', lineHeight: 1.45, color: '#1C2620' }}>{w('{what} could not be loaded.', { what: langOf(missed).label })} {w('Check your signal. Nothing has been lost.')}</p>
      <button type="button" data-testid="try-again" onClick={() => void pick(missed)} style={{ minHeight: 48, marginTop: 8, padding: '0 16px', borderRadius: 10, border: '1px solid #BDBFB2', background: '#fff', color: '#1C2620', fontSize: '0.9375rem', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{w('Try again')}</button>
    </div>}
  </>
}
