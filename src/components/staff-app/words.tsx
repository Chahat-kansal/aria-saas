'use client'
/** TEAM-8 — which language the staff app is in on this phone, and the words in it (lib/staff/portal-words.ts). Outside the provider, everything is English. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { clock, minuteOf } from '@/lib/staff/dayline'
import { known, LANG_KEY, langOf, LANGS, readLang, say, sayDay, type Lang, type Phrase } from '@/lib/staff/portal-words'

const Here = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: 'en', setLang: () => {} })
export function WordsProvider({ children }: { children: ReactNode }) {
  const [lang, set] = useState<Lang>('en')
  useEffect(() => { try { set(readLang(localStorage.getItem(LANG_KEY))) } catch { /* no storage: English */ } }, [])
  const setLang = useCallback((l: Lang) => { set(l); try { localStorage.setItem(LANG_KEY, l) } catch { /* for this visit */ } }, [])
  const v = useMemo(() => ({ lang, setLang }), [lang, setLang])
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
  const { lang, setLang } = useContext(Here)
  return useMemo(() => ({
    lang, setLang, dir: langOf(lang).dir,
    w: (en: Phrase, v?: Record<string, string | number>) => say(lang, en, v), known: (text: string) => known(lang, text),
    day: (naive: string, o?: Intl.DateTimeFormatOptions) => sayDay(lang, naive, o),
    /** A moment, on this phone's own clock: the time if it was today, the day and time if not. */
    at: (iso: string) => { const d = new Date(iso), l = langOf(lang).locale, t = d.toLocaleTimeString(l, { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString(l, { weekday: 'short', day: 'numeric', month: 'short' })}, ${t}` },
    /** Both ends in full, "2:30 pm to 8:30 pm": a start that borrows its am or pm from the finish is read wrongly at a glance. */
    times: (start: string, end: string) => (lang === 'en' ? `${clock(minuteOf(start.slice(0, 10), start))} to ${clock(minuteOf(start.slice(0, 10), end))}` : `${start.slice(11, 16)}–${end.slice(11, 16)}`),
  }), [lang, setLang])
}
/** Each language in its own name, so it can be found by somebody who cannot read the one that is on. */
export function LanguagePicker({ onPick }: { onPick?: (l: Lang) => void }) {
  const { lang, setLang, w } = useWords()
  return <select data-testid="language" translate="no" aria-label={w('Language')} value={lang} onChange={e => { const l = readLang(e.target.value); setLang(l); onPick?.(l) }} style={{ width: '100%', minHeight: 48, borderRadius: 10, border: '1px solid #BDBFB2', padding: '10px 13px', fontSize: '1rem', color: '#1C2620', background: '#fff', fontFamily: 'inherit', boxSizing: 'border-box' }}>{LANGS.map(l => <option key={l.code} value={l.code} lang={l.code}>{l.label}</option>)}</select>
}
