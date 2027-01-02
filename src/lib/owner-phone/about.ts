/** ARIA-PHONE-7 — the phone's own facts: which Aria OS this is, what changed, and how the figures Android gives are said. Pure. */
export const OS = { name: 'Aria OS', version: '2.0', date: '2027-01-03' } as const
/** What each version brought. From the run log (docs/aria/RUN-ARIA-PHONE-1.md); add the new one at the top. */
export const NOTES: { v: string; on: string; what: string[] }[] = [
  { v: '2.0', on: '3 January 2027', what: ['Aria browser: open any website on this phone and tell her what to do on it', 'Type an address or a search, upload and download files, and stay signed in', 'She asks before going to a website you did not name, and leaves bank sites to you'] },
  { v: '1.9', on: '3 January 2027', what: ['Show Aria a job once and she does it again when you say its name', 'Say yes to the same button three times and she offers to stop asking. Never for money, orders, deleting or customers', 'What Aria did: every job, step by step, with undo for an hour', '“Catch me up”, “carry on”, and rules you say out loud', 'Choose how much she asks'] },
  { v: '1.8', on: '3 January 2027', what: ['Talk to Aria and she talks back', 'She does it in front of you: her character goes to the button, presses it, and moves through the pages', 'She can use websites on this phone, in the Android app'] },
  { v: '1.7', on: '2 January 2027', what: ['Do it for me: say it once and Aria sets the alarm, writes the text, adds the event or runs the errand', 'Settings, with everything about this phone in one place', 'Aria can be the assistant your phone opens when you hold the power button'] },
  { v: '1.6', on: '2 January 2027', what: ['My shop, Shelf and Sales in 3D', 'Aria herself on the home screen'] },
  { v: '1.5', on: '2 January 2027', what: ['Depth: the home screen tilts with the phone and pages turn in space'] },
  { v: '1.4', on: '2 January 2027', what: ['Sales first, and a shorter list of what is waiting', 'Repeated questions are one card'] },
  { v: '1.3', on: '2 January 2027', what: ['Apps stay open, so going home and back is immediate'] },
  { v: '1.2', on: '1 January 2027', what: ['Lilac and Green designs', 'Grid, List or Tiles', 'Open apps, search and drag to arrange'] },
  { v: '1.1', on: '1 January 2027', what: ['New icons, wallpapers, light and dark'] },
  { v: '1.0', on: '1 January 2027', what: ['The first Aria phone'] },
]
/** The published code this page came from, as its short name. Null when it was not published by Vercel. */
export const buildId = (env: Record<string, string | undefined> = process.env) => env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null

/** What Android tells the page (PhoneSystem.java). Every field may be missing: an older phone, or Android saying no. */
export interface System {
  name?: string; maker?: string; model?: string; android?: string; sdk?: number; patch?: string; build?: string; kernel?: string; chip?: string; cores?: number; abi?: string
  ram?: number; ramFree?: number; disk?: number; diskFree?: number; width?: number; height?: number; dpi?: number; hz?: number
  battery?: number; charging?: boolean; saver?: boolean; heat?: number; volts?: number; health?: string; cellType?: string
  up?: number; web?: string; app?: string; appCode?: number; carrier?: string; locale?: string; zone?: string; h24?: boolean; font?: number
  locked?: boolean; airplane?: boolean; quiet?: boolean; location?: boolean; home?: boolean; assistant?: boolean; awake?: boolean; cache?: number
  may?: Record<string, boolean>; vol?: Record<string, number>
}
export const size = (b: number | null | undefined) => (typeof b !== 'number' || !Number.isFinite(b) || b < 0 ? null : b >= 1e9 ? (b / 1e9).toFixed(b >= 1e11 ? 0 : 1).replace(/\.0$/, '') + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(b ? 1 : 0, Math.round(b / 1e3)) + ' KB')
export const upFor = (ms: number | null | undefined) => { if (typeof ms !== 'number' || !(ms >= 0)) return null; const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return [d ? d + (d === 1 ? ' day' : ' days') : '', h ? h + (h === 1 ? ' hour' : ' hours') : '', !d ? (m % 60) + ' min' : ''].filter(Boolean).join(' ') }
export const patchDay = (p: string | undefined) => { if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(p)) return p || null; const d = new Date(p + 'T00:00:00Z'); return Number.isNaN(d.getTime()) ? p : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) }
/** "samsung" and "samsung SM-S918B" say the maker once. */
export const phoneName = (s: System) => { const m = (s.maker ?? '').trim(), x = (s.model ?? '').trim(), M = m ? m.charAt(0).toUpperCase() + m.slice(1) : ''; return !x ? M || null : x.toLowerCase().startsWith(m.toLowerCase()) ? x : (M + ' ' + x).trim() }
export type Update = 'checking' | 'same' | 'new' | 'unknown' | null
export const compare = (here: string | null, live: string | null | undefined): Update => (!here || !live ? 'unknown' : here === live ? 'same' : 'new')

/** Every page of Settings, in order, with the words people look for. `android` rows open Android's own page: an app may not flip those itself. */
export interface Page { id: string; label: string; words: string; group: number; owner?: boolean }
export const PAGES: Page[] = [
  { id: 'network', label: 'Network and internet', words: 'wifi wi-fi internet mobile data sim hotspot tether vpn aeroplane airplane flight mode carrier roaming', group: 0 },
  { id: 'devices', label: 'Connected devices', words: 'bluetooth nfc tap pay cast printer pair headphones', group: 0 },
  { id: 'assistant', label: 'Aria assistant', words: 'do it for me errands voice power button assistant browser siri gemini trust ask permission teach show learn rules', group: 1, owner: true },
  { id: 'did', label: 'What Aria did', words: 'history log undo steps replay activity while you were busy', group: 1, owner: true },
  { id: 'notifications', label: 'Notifications', words: 'alerts do not disturb dnd quiet hours rules', group: 1 },
  { id: 'sound', label: 'Sound', words: 'vibration volume ringtone alarm media haptics', group: 1 },
  { id: 'display', label: 'Display', words: 'brightness dark light mode night font text size screen timeout awake 3d depth tilt', group: 2 },
  { id: 'home', label: 'Home screen and design', words: 'lilac green canopy wallpaper grid list tiles arrange icons default launcher reset', group: 2 },
  { id: 'apps', label: 'Apps', words: 'uninstall default force stop installed', group: 3 },
  { id: 'battery', label: 'Battery', words: 'charge power saver health temperature', group: 3 },
  { id: 'storage', label: 'Storage', words: 'space memory free cache clear', group: 3 },
  { id: 'security', label: 'Security', words: 'screen lock fingerprint face pin password sign in find my phone play protect', group: 4 },
  { id: 'privacy', label: 'Privacy', words: 'permissions camera microphone contacts calendar location allow', group: 4 },
  { id: 'system', label: 'System', words: 'language keyboard date time zone accessibility backup developer gestures reset', group: 5 },
  { id: 'update', label: 'Software update', words: 'version new upgrade patch what is new release', group: 5 },
  { id: 'about', label: 'About phone', words: 'model android version security patch kernel build processor ram serial name os', group: 5 },
]
/** Android's own pages that Aria can take you to, by where they belong. The names match the allow-list in PhoneSystem.java. */
export const ANDROID: Record<string, [page: string, label: string, words: string][]> = {
  network: [['wifi', 'Wi-Fi', 'wireless internet'], ['data', 'Mobile data and roaming', 'sim carrier'], ['hotspot', 'Hotspot and tethering', 'share internet'], ['airplane', 'Aeroplane mode', 'airplane flight'], ['vpn', 'VPN', 'private network'], ['usage', 'Data usage', 'how much data']],
  devices: [['bluetooth', 'Bluetooth', 'pair headphones'], ['nfc', 'NFC and tap to pay', 'contactless'], ['cast', 'Cast to a screen', 'tv mirror'], ['print', 'Printing', 'printer']],
  notifications: [['dnd', 'Do Not Disturb', 'quiet silent'], ['alerts', 'Aria’s alerts', 'channels notification']],
  sound: [['sound', 'Ringtones and vibration', 'haptics']],
  display: [['display', 'Screen timeout and text size', 'font sleep refresh'], ['nightlight', 'Night light', 'blue light']],
  apps: [['apps', 'All apps in Android', 'uninstall'], ['defaults', 'Default apps', 'browser phone messages home']],
  battery: [['battery', 'Battery saver', 'power'], ['batteryuse', 'What uses the battery', 'usage']],
  storage: [['storage', 'Manage storage', 'free up space files']],
  security: [['security', 'Screen lock and fingerprint', 'pin face password'], ['accounts', 'Accounts on this phone', 'google sync']],
  privacy: [['privacy', 'Privacy dashboard', 'who used camera'], ['location', 'Location', 'gps'], ['ariaperms', 'What Aria may use', 'permissions camera microphone contacts']],
  system: [['language', 'Language', 'region'], ['keyboard', 'Keyboard', 'typing'], ['date', 'Date and time', 'time zone clock'], ['accessibility', 'Accessibility', 'talkback magnify captions'], ['backup', 'Backup', 'restore'], ['developer', 'Developer options', 'usb debugging']],
  update: [['update', 'Android updates', 'system upgrade']],
  about: [['about', 'Everything Android shows', 'imei serial legal regulatory']],
}
/** Find a setting by any word for it: Aria's pages first, then Android's. */
export function findSetting(q: string, isOwner: boolean): { page: string; android?: string; label: string; under?: string }[] {
  const n = q.toLowerCase().trim(), has = (s: string) => n.split(/\s+/).every(w => s.toLowerCase().includes(w))
  if (!n) return []
  const mine = PAGES.filter(p => (isOwner || !p.owner) && has(p.label + ' ' + p.words)).map(p => ({ page: p.id, label: p.label }))
  const theirs = PAGES.flatMap(p => (ANDROID[p.id] ?? []).filter(([, l, w]) => has(l + ' ' + w)).map(([a, l]) => ({ page: p.id, android: a, label: l, under: p.label })))
  return [...mine, ...theirs].slice(0, 14)
}
/** The setting pages Aria may be asked for by name, and where each is. Android's own name when there is one, otherwise a page of Aria's. */
export const pageOf = (asked: string): { page: string; android?: string } | null => {
  for (const [page, l] of Object.entries(ANDROID)) if (l.some(([a]) => a === asked)) return ['about', 'update', 'battery', 'storage', 'display', 'sound', 'security', 'privacy', 'apps'].includes(asked) ? { page: asked } : { page, android: asked }
  return PAGES.some(p => p.id === asked) ? { page: asked } : null
}
