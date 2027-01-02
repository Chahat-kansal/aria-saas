'use client'
/**
 * ARIA-PHONE-7 — SETTINGS. One place for the whole phone: what Aria runs is changed here, and what Android keeps for itself opens on
 * Android's own page. Every figure is read from the phone when the page opens; one that Android would not give is left out, never guessed.
 */
import { AriaBook, AriaDid } from './AriaBook'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { History, Accessibility, AppWindow, BatteryMedium, Bell, Bluetooth, ChevronLeft, CircleUser, HardDrive, Home, Info, Palette, RefreshCw, Search, ShieldCheck, Sparkles, Sun, Volume2, Wifi, X, EyeOff } from 'lucide-react'
import { ANDROID, compare, findSetting, NOTES, OS, PAGES, patchDay, phoneName, size, upFor, type System, type Update } from '@/lib/owner-phone/about'
import { buzz } from '@/lib/owner-phone/motion'
import type { InstalledApp } from '@/lib/owner-phone/native'
import type { Errands } from './DoItForMe'
import { Chev } from './panels'

const LOOK: Record<string, [JSX.Element, string]> = (() => { const I = { size: 18, strokeWidth: 2.2, 'aria-hidden': true } as const; return {
  network: [<Wifi key="i" {...I} />, '#2c74ee'], devices: [<Bluetooth key="i" {...I} />, '#2c74ee'], assistant: [<Sparkles key="i" {...I} />, '#6a45dd'], did: [<History key="i" {...I} />, '#6a45dd'], notifications: [<Bell key="i" {...I} />, '#dd526c'], sound: [<Volume2 key="i" {...I} />, '#dd526c'],
  display: [<Sun key="i" {...I} />, '#b87410'], home: [<Palette key="i" {...I} />, '#8446e0'], apps: [<AppWindow key="i" {...I} />, '#4e62ea'], battery: [<BatteryMedium key="i" {...I} />, '#258a4c'], storage: [<HardDrive key="i" {...I} />, '#5f6b7d'],
  security: [<ShieldCheck key="i" {...I} />, '#258a4c'], privacy: [<EyeOff key="i" {...I} />, '#2c74ee'], system: [<Accessibility key="i" {...I} />, '#5f6b7d'], update: [<RefreshCw key="i" {...I} />, '#5f6b7d'], about: [<Info key="i" {...I} />, '#5f6b7d'] } })()
const MAY: [string, string, string][] = [['camera', 'Camera', 'Scanning barcodes and photographing bills'], ['mic', 'Microphone', 'Talking to Aria'], ['contacts', 'Contacts', 'Finding who you mean when you say “text Priya”. Names stay on this phone'], ['notes', 'Notifications', 'Telling you when something is waiting']]

export interface SettingsProps {
  page: string | null; go: (p: string | null) => void; close: () => void
  isOwner: boolean; name: string; shop: string; build: string | null
  sys: System | null; /** Inside the Android app, and new enough to answer. */ app: boolean; system: boolean
  call: <T = unknown>(cmd: string, arg?: unknown) => Promise<T | null>; reread: () => void
  installed: InstalledApp[]; openIn: (a: { href: string; label: string }, el: HTMLElement) => void
  look: ReactNode; theme: ReactNode; depth: [boolean, () => void]; her: [boolean, () => void]; level: { bright: number; volume: number }; setLevel: (k: string, v: number) => void
  isHome: boolean | null; reset: () => void; errands: Errands | null; allow: (on: boolean) => Promise<boolean>; live: () => Promise<string | null>; slug: string; businessId: string; space: () => { used: number } | null; forget: () => void
}
export function PhoneSettings(p: SettingsProps) {
  const { page, go, sys, app, system, isOwner, call } = p, s = sys ?? {}
  const [q, setQ] = useState(''), [up, setUp] = useState<Update>(null), [sure, setSure] = useState<string | null>(null), [note, setNote] = useState(''), [vols, setVols] = useState<Record<string, number>>({}), [appQ, setAppQ] = useState('')
  useEffect(() => { setSure(null); setNote(''); document.querySelector('[data-panel=settings]')?.scrollTo(0, 0) }, [page])
  useEffect(() => { if (s.vol) setVols(s.vol) }, [s.vol])
  const look = async () => { setUp('checking'); setUp(compare(p.build, await p.live().catch(() => null))) }
  useEffect(() => { if (page === 'update') void look() /* eslint-disable-next-line react-hooks/exhaustive-deps -- once each time the page opens */ }, [page])
  const found = useMemo(() => findSetting(q, isOwner), [q, isOwner])
  const android = async (a: string) => { const ok = await call<boolean>('page', a); setNote(ok ? '' : 'This phone has no page for that.') }

  /* ── parts ── */
  const mark = (id: string) => <i className="as-ic" style={{ background: LOOK[id][1] }}>{LOOK[id][0]}</i>
  const tap = (k: string, title: string, sub: string | null, run: (el: HTMLElement) => void, icon?: ReactNode, end?: string | null) => <button type="button" key={k} className="ap-r" onClick={e => run(e.currentTarget)}>{icon}<span><span><b>{title}</b>{sub && <small>{sub}</small>}</span>{end && <em className="mu">{end}</em>}<Chev /></span></button>
  const fact = (title: string, v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? null : <div key={title} className="ap-r as-f"><span><b>{title}</b><em>{v}</em></span></div>)
  const flip = (title: string, sub: string | null, on: boolean, run: () => void, off = false) => <button type="button" key={title} role="switch" aria-checked={on} disabled={off} className="ap-r" onClick={() => { buzz(); run() }}><span><span><b>{title}</b>{sub && <small>{sub}</small>}</span><i className="as-tg" aria-hidden="true" /></span></button>
  const slide = (k: string, title: string, v: number, set: (n: number) => void) => <label key={k} className="ap-r as-sl"><span><b>{title}</b><input type="range" min={0} max={100} value={v} aria-label={title} style={{ ['--v' as string]: v + '%' }} onChange={e => set(Number(e.target.value))} /><em>{v}%</em></span></label>
  const group = (...c: ReactNode[]) => { const l = c.flat().filter(Boolean); return l.length ? <div className="ap-ls">{l}</div> : null }
  const bar = (used: number, all: number) => <div className="as-bar" role="img" aria-label={Math.round((used / all) * 100) + '% used'}><i style={{ width: Math.min(100, (used / all) * 100) + '%' }} /></div>
  const theirs = (id: string) => (app && system ? group(...(ANDROID[id] ?? []).map(([a, l]) => tap(a, l, null, () => void android(a)))) : null)
  const say = (t: string) => <p className="ap-mu">{t}</p>
  /** Two taps for what cannot be taken back, with what will happen in between. */
  const twice = (k: string, title: string, what: string, run: () => void) => (sure === k ? <div className="as-sure"><p>{what}</p><button type="button" className="as-b main" onClick={() => { setSure(null); buzz(14); run() }}>{title}</button><button type="button" className="as-b" onClick={() => setSure(null)}>Cancel</button></div> : group(<button type="button" className="ap-r" onClick={() => setSure(k)}><span><b className="go">{title}</b></span></button>))
  const needApp = () => (app ? (system ? null : say('Update the Aria app on this phone to see and change more here.')) : say('A web page can only see part of a phone. The Aria app for Android shows and changes the rest.'))
  const used = s.disk && s.diskFree !== undefined ? s.disk - s.diskFree : null, scr = typeof window === 'undefined' ? null : window.screen

  const side: Record<string, string | null> = {
    network: s.airplane ? 'Aeroplane mode' : s.carrier || null, assistant: p.errands ? (p.errands.allowed && p.errands.connected ? 'Errands on' : null) : null, notifications: s.quiet ? 'Do Not Disturb' : null, battery: s.battery !== undefined ? s.battery + '%' : null,
    storage: used !== null && s.disk ? Math.round((used / s.disk) * 100) + '% used' : null, security: s.locked === false ? 'No screen lock' : null, update: OS.version, apps: p.installed.length ? String(p.installed.length) : null,
  }
  const views: Record<string, () => ReactNode> = {
    network: () => <>{group(fact('Carrier', s.carrier), fact('Aeroplane mode', s.airplane === undefined ? null : s.airplane ? 'On' : 'Off'))}{theirs('network')}{say(app ? 'Android keeps these switches to itself, so each opens on Android’s own page.' : 'Wi-Fi and mobile data are in your phone’s own settings.')}{needApp()}</>,
    devices: () => <>{theirs('devices')}{needApp()}</>,
    assistant: () => <>
      {group(flip('Errands on the web', 'Aria may use websites for you: find, compare, fill in. She never pays, signs in, or types a card or password', !!p.errands?.allowed, () => void p.allow(!p.errands?.allowed).then(ok => setNote(ok ? '' : 'That was not saved. Try again.')), !p.errands), fact('Her web browser', p.errands ? (p.errands.connected ? 'Connected' : 'Not connected yet') : null))}
      {p.errands && !p.errands.connected && say('Until a browser is connected, an errand opens the right search with your details filled in.')}
      {app && system && group(tap('assist', s.assistant ? 'Aria is this phone’s assistant' : 'Make Aria this phone’s assistant', s.assistant ? 'Hold the power or home button to talk to her' : 'Then holding the power or home button opens her', () => void call('askAssistant')))}
      <AriaBook businessId={p.businessId} />
      {group(tap('reach', 'Text or email Aria', 'From WhatsApp, SMS or email, and when she may message you', el => p.openIn({ href: '/owner/' + p.slug + '/autopilot', label: 'Rules and alerts' }, el)))}
      {group(flip('Aria on my home screen', 'She stands on the dock and points out what is waiting', p.her[0], p.her[1]), tap('caps', 'Everything Aria may do', 'Web search, connected services, documents, cost limit', el => p.openIn({ href: '/dashboard/settings/capabilities', label: 'Aria capabilities' }, el)), tap('conn', 'Connected services', 'Gmail, Calendar, Xero and more', el => p.openIn({ href: '/dashboard/settings/connections', label: 'Connected services' }, el)))}</>,
    did: () => <AriaDid businessId={p.businessId} />,
    notifications: () => <>{isOwner && group(tap('rules', 'What reaches you', 'Your rules, and when Aria may interrupt', el => p.openIn({ href: '/owner/' + p.slug + '/autopilot', label: 'Rules and alerts' }, el)))}{group(fact('Do Not Disturb', s.quiet === undefined ? null : s.quiet ? 'On' : 'Off'))}{theirs('notifications')}{needApp()}</>,
    sound: () => <>{app && system && group(...([['volume', 'Media'], ['ring', 'Ringtone'], ['alarm', 'Alarm'], ['note', 'Notifications'], ['call', 'Calls']] as const).filter(([k]) => vols[k] !== undefined).map(([k, n]) => slide(k, n, vols[k], v => { setVols(o => ({ ...o, [k]: v })); p.setLevel(k, v) })))}{theirs('sound')}{needApp()}</>,
    display: () => <><h2>Light or dark</h2>{p.theme}<div className="as-gap" />{app && group(slide('bright', 'Brightness of Aria', p.level.bright, v => p.setLevel('bright', v)))}{group(app && system && flip('Keep the screen on', 'While Aria is in front', !!s.awake, () => void call('awake', !s.awake).then(p.reread)), flip('3D depth', 'The home screen tilts with the phone', p.depth[0], p.depth[1]))}{group(fact('Screen', (s.width ?? (scr && Math.round(scr.width * window.devicePixelRatio))) + ' × ' + (s.height ?? (scr && Math.round(scr.height * window.devicePixelRatio)))), fact('Refresh rate', s.hz ? Math.round(s.hz) + ' Hz' : null), fact('Text size', s.font ? Math.round(s.font * 100) + '%' : null))}{theirs('display')}</>,
    home: () => <>{p.look}{app && p.isHome === false && <div className="as-gap">{group(tap('home', 'Make this my home screen', 'You can switch back in Android settings', () => void call('setHome'), <i className="as-ic" style={{ background: '#6a45dd' }}><Home size={18} aria-hidden="true" /></i>))}</div>}<div className="as-gap" />{twice('reset', 'Put everything back as it was', 'Icons, cards, sizes and their order go back to how they first were. Your shop is not touched.', p.reset)}</>,
    apps: () => { const n = appQ.trim().toLowerCase(), l = p.installed.filter(a => a.label.toLowerCase().includes(n)); return <>{p.installed.length > 0 && <><label className="ap-in"><Search size={17} aria-hidden="true" /><input value={appQ} onChange={e => setAppQ(e.target.value)} placeholder={'Search ' + p.installed.length + ' apps'} aria-label="Search apps" autoComplete="off" /></label>{group(...l.map(a => tap(a.pkg, a.label, null, () => { if (system) void call('appInfo', a.pkg); else void call('open', a.pkg) }, <img className="as-ai" src={a.icon} alt="" />)))}{!l.length && say('No app by that name.')}</>}{theirs('apps')}{needApp()}</> },
    battery: () => <>{s.battery !== undefined && <div className="as-big"><strong>{s.battery}%</strong><span>{s.charging ? 'Charging' : s.saver ? 'Battery saver is on' : 'Not charging'}</span>{bar(s.battery, 100)}</div>}{group(fact('Health', s.health), fact('Temperature', s.heat !== undefined ? s.heat.toFixed(1) + ' °C' : null), fact('Voltage', s.volts ? s.volts.toFixed(2) + ' V' : null), fact('Type', s.cellType))}{theirs('battery')}{needApp()}</>,
    storage: () => { const mine = p.space(); return <>{used !== null && s.disk ? <div className="as-big"><strong>{size(s.diskFree)}</strong><span>free of {size(s.disk)}</span>{bar(used, s.disk)}</div> : null}{group(fact('Used', size(used)), fact('Aria’s saved pages', size(s.cache)), fact('Aria’s notes on this phone', mine ? size(mine.used) : null))}{app && system && twice('cache', 'Clear Aria’s saved pages', 'Pages load a little slower once. You stay signed in and nothing in your shop changes.', () => void call('clearCache').then(() => { p.reread(); setNote('Cleared.') }))}{theirs('storage')}{needApp()}</> },
    security: () => <>{s.locked === false && <p className="as-warn">This phone has no screen lock. Anyone who picks it up can open your shop.</p>}{group(fact('Screen lock', s.locked === undefined ? null : s.locked ? 'On' : 'Off'), fact('Android security update', patchDay(s.patch)))}{isOwner && group(tap('check', 'Security check', 'Sign-ins, PINs and who has access', el => p.openIn({ href: '/dashboard/settings/security-check', label: 'Security' }, el)))}{theirs('security')}{needApp()}</>,
    privacy: () => <>{app && system && <><h2>What Aria may use</h2>{group(...MAY.filter(([k]) => s.may?.[k] !== undefined).map(([k, n, why]) => flip(n, why, !!s.may?.[k], () => void (s.may?.[k] ? android('ariaperms') : call('permit', k).then(p.reread)))))}{say('Turning one off happens on Android’s page.')}</>}{theirs('privacy')}{group(fact('Location services', s.location === undefined ? null : s.location ? 'On' : 'Off'))}{twice('forget', 'Forget what this phone learned', 'The apps you usually open, what you put off, and news you cleared. It is only kept on this phone.', () => { p.forget(); setNote('Forgotten.') })}{say('The list of apps on this phone never leaves it.')}{needApp()}</>,
    system: () => <>{group(fact('Language', s.locale ?? (typeof navigator === 'undefined' ? null : navigator.language)), fact('Time zone', s.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone), fact('Clock', s.h24 === undefined ? null : s.h24 ? '24-hour' : '12-hour'), fact('On for', upFor(s.up)))}{theirs('system')}{needApp()}</>,
    update: () => <><div className="as-big" role="status"><strong>{OS.name} {OS.version}</strong><span>{up === 'new' ? 'A newer one is ready' : up === 'same' ? 'Up to date' : up === 'checking' ? 'Checking' : 'Could not check'}</span></div>{up === 'new' ? <button type="button" className="as-b main wide" onClick={() => window.location.reload()}>Update now</button> : <button type="button" className="as-b wide" disabled={up === 'checking'} onClick={() => void look()}>Check again</button>}{group(fact('Android', s.android), fact('Android security update', patchDay(s.patch)), fact('Aria app', s.app))}{theirs('update')}<h2>What came with each version</h2>{NOTES.map(n => <div key={n.v} className="as-nt"><b>{n.v}<small>{n.on}</small></b><ul>{n.what.map(w => <li key={w}>{w}</li>)}</ul></div>)}</>,
    about: () => <><div className="as-big"><strong>{phoneName(s) ?? 'This phone'}</strong><span>{OS.name} {OS.version}</span></div>
      <h2>Software</h2>{group(fact('Aria OS version', OS.version), fact('Aria OS build', p.build), fact('Aria app', s.app ? s.app + (s.appCode ? ' (' + s.appCode + ')' : '') : null), fact('Android version', s.android), fact('Android security update', patchDay(s.patch)), fact('Android build', s.build), fact('Kernel', s.kernel), fact('Web engine', s.web))}
      <h2>Hardware</h2>{group(fact('Phone name', s.name), fact('Model', s.model), fact('Processor', [s.chip, s.cores ? s.cores + ' cores' : ''].filter(Boolean).join(', ') || (typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency + ' cores' : null)), fact('Memory', s.ram ? size(s.ram) + (s.ramFree !== undefined ? ', ' + size(s.ramFree) + ' free' : '') : null), fact('Storage', s.disk ? size(s.disk) : null), fact('Screen', s.width ? s.width + ' × ' + s.height : scr ? Math.round(scr.width * window.devicePixelRatio) + ' × ' + Math.round(scr.height * window.devicePixelRatio) : null), fact('On for', upFor(s.up)))}
      {theirs('about')}{app && system && say('Android only shows the serial number and IMEI on its own page.')}{needApp()}</>,
  }
  const here = PAGES.find(x => x.id === page)
  if (here && views[here.id]) return <><header className="ap-sh"><button type="button" className="ap-x" aria-label="Back to Settings" onClick={() => go(null)}><ChevronLeft size={22} strokeWidth={2.4} aria-hidden="true" /></button><h1>{here.label}</h1><button type="button" className="ap-x" aria-label="Close" onClick={p.close}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></header><div className="as-pg">{views[here.id]()}{note && <p className="ap-mu" role="status">{note}</p>}</div></>
  const shown = PAGES.filter(x => isOwner || !x.owner)
  return <>
    <header className="ap-sh"><h1>Settings</h1><button type="button" className="ap-x" aria-label="Close" onClick={p.close}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></header>
    <label className="ap-in"><Search size={17} strokeWidth={2.4} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search settings" aria-label="Search settings" autoComplete="off" enterKeyHint="search" /></label>
    <div className="as-pg">{q.trim() ? <>{group(...found.map(f => tap(f.page + (f.android ?? ''), f.label, f.under ?? null, () => { if (f.android && app && system) void android(f.android); else { setQ(''); go(f.page) } }, mark(f.page))))}{!found.length && say('No setting by that name.')}</> : <>
      {group(isOwner ? tap('shop', p.name || p.shop, p.name ? p.shop + '. Shop settings' : 'Shop settings', el => p.openIn({ href: '/dashboard/settings', label: 'Settings' }, el), <i className="as-me2"><CircleUser size={28} strokeWidth={1.8} aria-hidden="true" /></i>) : null)}
      {[0, 1, 2, 3, 4, 5].map(g => <div key={g}>{group(...shown.filter(x => x.group === g).map(x => tap(x.id, x.label, null, () => go(x.id), mark(x.id), side[x.id])))}</div>)}</>}{note && <p className="ap-mu" role="status">{note}</p>}</div>
  </>
}
