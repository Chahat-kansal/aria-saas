'use client'
/**
 * ARIA-PHONE-7 — the phone's hands. One step in, one true sentence out: done, opened, or why not.
 * Inside the Android app the real thing happens. In a browser only what a web page may do happens, and the rest says so.
 */
import { clockText, lasting, type Step } from './do-it'
import { isNative, native, type InstalledApp } from './native'

export type Ran = { ok: boolean; said: string; /** More than one person by that name: the owner picks. */ pick?: { name: string; number: string }[]; /** An older Android app that does not know this yet. */ old?: boolean }
export interface Hands {
  installed: InstalledApp[]
  /** Aria's own apps by name; answers whether there was one. */
  openAria: (name: string) => boolean
  setting: (page: string) => void
  dark: (on: boolean) => void
  depth: (on: boolean) => void
  camera: () => void
  level: (which: string, v: number) => void
  /** This Android app knows the commands of ARIA-PHONE-7. */
  system: boolean
  /** This Android app has a website view of its own (ARIA-PHONE-8). */
  site?: boolean
  /** She does it in front of him. */
  perform: (s: Extract<Step, { do: 'show' | 'errand' }>) => void
  /** Opens the live conversation. */
  talk?: () => void
}
const OLD = { ok: false, said: 'This needs the newer Aria app for Android.', old: true }, WEB = { ok: false, said: 'Only the Aria app for Android can do this.' }
const go = (u: string) => { if (/^https:/.test(u)) window.open(u, '_blank', 'noopener'); else window.location.href = u }
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim()
/** The app he means: the same name, then one that starts with it, then one that has it. Never a guess between two. */
export function match<T extends { label: string }>(list: T[], name: string): T | null {
  const n = norm(name)
  if (!n) return null
  for (const f of [(l: string) => l === n, (l: string) => l.startsWith(n), (l: string) => (' ' + l).includes(' ' + n)]) { const hit = list.filter(a => f(norm(a.label))); if (hit.length) return hit.sort((a, b) => a.label.length - b.label.length)[0] }
  return null
}
export const digits = (s: string) => { const d = s.replace(/[^\d+]/g, ''); return d.replace(/\D/g, '').length >= 6 && !/[a-z]/i.test(s) ? d : null }
/** wa.me wants the country and no plus. An Australian mobile is the only local number that can be completed without guessing. */
export const whatsapp = (n: string) => { const d = n.replace(/\D/g, ''); return n.startsWith('+') ? d : /^04\d{8}$/.test(d) ? '61' + d.slice(1) : d.length > 10 ? d : null }

async function number(to: string, h: Hands): Promise<{ number: string } | Ran> {
  const n = digits(to)
  if (n) return { number: n }
  if (!isNative()) return { number: '' }
  if (!h.system) return OLD
  const r = await native<{ ok: boolean; people?: { name: string; number: string }[] }>('contacts', to, 60_000)
  if (!r?.ok) return { ok: false, said: 'Aria may not look in your contacts. Allow it in Settings, Privacy.' }
  const people = r.people ?? []
  if (!people.length) return { ok: false, said: 'There is nobody called ' + to + ' in your contacts.' }
  return people.length === 1 ? { number: people[0].number } : { ok: false, said: 'Which one?', pick: people.slice(0, 6) }
}
const google = (s: Extract<Step, { do: 'event' }>) => { const c = (x: string) => x.replace(/[-:]/g, '') + '00', end = s.end || new Date(Date.parse(s.start + 'Z') + 3600_000).toISOString().slice(0, 16); return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(s.title) + '&dates=' + c(s.start) + '/' + c(end) + '&location=' + encodeURIComponent(s.where) + '&details=' + encodeURIComponent(s.notes) }

export async function run(s: Step, h: Hands): Promise<Ran> {
  const app = isNative(), ask = async (cmd: string, arg: unknown, said: string): Promise<Ran> => (!h.system ? OLD : (await native<boolean>(cmd, arg)) === true ? { ok: true, said } : { ok: false, said: 'The phone has no app that can do this.' })
  switch (s.do) {
    case 'alarm': return app ? ask('alarm', { hour: s.hour, minute: s.minute, label: s.label }, 'Alarm set for ' + clockText(s.hour, s.minute)) : WEB
    case 'timer': return app ? ask('timer', { seconds: s.seconds, label: s.label }, 'Timer running for ' + lasting(s.seconds)) : WEB
    case 'switch':
      if (s.what === 'torch') { if (!app) return WEB; const is = await native<boolean>('torchOn'), now = is === s.on ? is : await native<boolean>('torch'); return now === s.on ? { ok: true, said: 'Torch ' + (s.on ? 'on' : 'off') } : { ok: false, said: 'The torch did not answer. The camera may be using it.' } }
      if (s.what === 'depth') h.depth(s.on); else h.dark(s.what === 'dark' ? s.on : !s.on)
      return { ok: true, said: 'Done' }
    case 'level': if (!app) return WEB; if ((s.what === 'ring' || s.what === 'alarm') && !h.system) return OLD; h.level(s.what, s.value); return { ok: true, said: 'Done' }
    case 'event': if (app) return ask('event', s, 'Opened in your calendar. Press save there'); go(google(s)); return { ok: true, said: 'Opened in Google Calendar. Press save there' }
    case 'navigate': if (app) return ask('navigate', s.to, 'Opened in Maps'); go('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s.to)); return { ok: true, said: 'Opened in Maps' }
    case 'web': go('https://www.google.com/search?q=' + encodeURIComponent(s.query)); return { ok: true, said: 'Searched' }
    case 'play': if (app && h.system) return ask('play', s.query, 'Opened in your music app'); go('https://music.youtube.com/search?q=' + encodeURIComponent(s.query)); return { ok: true, said: 'Opened in YouTube Music' }
    case 'setting': h.setting(s.page); return { ok: true, said: 'Opened' }
    case 'camera': h.camera(); return { ok: true, said: 'Opened' }
    case 'open': { if (h.openAria(s.app)) return { ok: true, said: 'Opened' }; const a = match(h.installed, s.app); if (a) return (await native<boolean>('open', a.pkg)) === true ? { ok: true, said: 'Opened ' + a.label } : { ok: false, said: a.label + ' did not open.' }; return { ok: false, said: app ? 'There is no app called ' + s.app + ' on this phone.' : 'Only the Aria app for Android can open your other apps.' } }
    case 'call': { const n = await number(s.to, h); if (!('number' in n)) return n; if (!n.number) return { ok: false, said: 'A web page cannot look in your contacts. Say the number, or use the Aria app for Android.' }; go('tel:' + n.number); return { ok: true, said: 'Ready to call. You press the button' } }
    case 'text': { const n = await number(s.to, h); if (!('number' in n)) return n; const m = encodeURIComponent(s.message); if (s.via === 'whatsapp') { const w = n.number ? whatsapp(n.number) : ''; if (w === null) return { ok: false, said: 'WhatsApp needs the country code for that number.' }; go('https://wa.me/' + w + '?text=' + m) } else go('sms:' + n.number + '?body=' + m); return { ok: true, said: 'Written. You press send' } }
    case 'email': go('mailto:' + (/@/.test(s.to) ? encodeURIComponent(s.to) : '') + '?subject=' + encodeURIComponent(s.subject) + '&body=' + encodeURIComponent(s.body)); return { ok: true, said: 'Written. You press send' }
    default: return { ok: false, said: 'Not something the phone does by itself.' }
  }
}
/** Listen once, in the phone's own way. Null: he said nothing, or this phone cannot. */
export const canListen = (system: boolean) => (isNative() ? system : typeof window !== 'undefined' && ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window))
export function listen(system: boolean, part: (t: string) => void): { text: Promise<string | null>; stop: () => void } {
  if (isNative()) return { text: system ? native<string>('listen', null, 90_000) : Promise.resolve(null), stop: () => undefined }
  interface Rec { lang: string; interimResults: boolean; start(): void; stop(): void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void }
  const w = window as unknown as Record<string, new () => Rec>, C = w.SpeechRecognition ?? w.webkitSpeechRecognition
  if (!C) return { text: Promise.resolve(null), stop: () => undefined }
  const r = new C(); r.lang = 'en-AU'; r.interimResults = true
  let last = ''
  const text = new Promise<string | null>(ok => { r.onresult = e => { last = Array.from(e.results).map(x => x[0].transcript).join(' ').trim(); part(last) }; r.onend = () => ok(last || null); r.onerror = () => ok(last || null) })
  try { r.start() } catch { return { text: Promise.resolve(null), stop: () => undefined } }
  return { text, stop: () => { try { r.stop() } catch { /* it has ended */ } } }
}
