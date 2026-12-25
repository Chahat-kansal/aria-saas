'use client'
/**
 * TEAM-7 — the one tool row over the roster, 44px on a laptop: site, the week with its presets, the view, an area filter, a search, six small
 * buttons with their names on hover, and ONE status button on the right that saves or publishes. It replaced a page title, a status sentence, a
 * row of links, the week toolbar and the schedule's own row of buttons. Everything those held is here or one press away in a menu.
 * On a phone it is two lines, the second one the days, every button is finger-sized, and the rest is behind the dots.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { rangeWords, statusOf, GRID } from '@/lib/staff/schedule-grid'
import { LOOKS, type Look } from '@/lib/staff/schedule-look'
import { shiftWeek, venueMonday } from '@/lib/staff/schedule-week'

export interface MenuItem { label: string; hint?: string; run?: () => void; href?: string; /** Opens in a new tab. */ out?: boolean; off?: boolean; on?: boolean }
export type Mode = 'person' | 'area' | 'day' | 'weeks'
export type Preset = 'today' | 'this-week' | 'next-week' | 'last-week'
export interface BarBase {
  look: Look; /** Two lines, finger-sized, the rest behind the dots. */ phone: boolean; weekStart: string; thisWeek: string; /** False = the owner stayed on the week with unsaved changes. */ onWeek: (monday: string) => boolean
  sites: Array<{ id: string; name: string }>; site: string | null; onSite: (id: string) => void
  /** False while the week is being read, or could not be. */ known: boolean; status: Parameters<typeof statusOf>[0]; onSave: () => void; onPublish: () => void
  drafting: boolean; draftOpen: boolean; onDraft: () => void
  copy: { onLastWeek: () => void; templates: Array<{ id: string; name: string; count: number }>; onLoad: (id: string) => void; onDelete: (id: string) => void; name: string; setName: (v: string) => void; onSaveAs: () => void; canSave: boolean }
  more: MenuItem[]
}
export interface BarView {
  mode: Mode; onMode: (m: Mode) => void; /** The dates on screen. */ from: string; to: string; onPreset: (p: Preset) => void; onDates: (from: string, to: string) => void; areas: Array<{ id: string; name: string }>; area: string; onArea: (id: string) => void; find: string; onFind: (v: string) => void
  undo: (() => void) | null; redo: (() => void) | null; onShow: () => void; /** What is narrowing the list, in words. */ filters: string[]; onClear: () => void; more: MenuItem[]
  /** The phone's row of days. */ days: string[]; day: string; today: string; onDay: (d: string) => void; short: ReadonlySet<string>
}
const MODES: Array<[Mode, string, string]> = [['person', 'Week', 'Week by person'], ['area', 'Areas', 'Week by area'], ['day', 'Day', 'One day, hour by hour'], ['weeks', '4 weeks', 'Four weeks']]
const PRESETS: Array<[Preset, string, string]> = [['today', 'Today', 'Today'], ['last-week', 'Last', 'Last week'], ['this-week', 'This', 'This week'], ['next-week', 'Next', 'Next week']]
const I = { draft: 'M8 1.5l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z', copy: 'M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z', undo: 'M6 3.5L2.5 7 6 10.5M3 7h6.5a4 4 0 010 8H7', redo: 'M10 3.5L13.5 7 10 10.5M13 7H6.5a4 4 0 000 8H9', show: 'M2 3.5h12M2 8h12M2 12.5h12M6 2v12', more: 'M3.5 8h.01M8 8h.01M12.5 8h.01', down: 'M4 6.5l4 4 4-4' }
const Icon = ({ d, fat }: { d: string; fat?: boolean }) => <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={fat ? 2.6 : 1.5} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>

/** A small menu under the button that opened it. It stays on the screen, and Escape or a press outside closes it. */
export function Pop({ at, onClose, children, width = 248, label }: { at: DOMRect; onClose: () => void; children: ReactNode; width?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => { const b = box.current!.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(window.innerWidth - b.width - 8, at.left)), top: at.bottom + 4 + b.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - b.height - 8) : at.bottom + 4 }) }, [at])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; window.addEventListener('keydown', k, true); box.current?.querySelector<HTMLElement>('button,a,input,select')?.focus({ preventScroll: true }); return () => window.removeEventListener('keydown', k, true) }, [onClose])
  return <><div aria-hidden onPointerDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1150 }} />
    <div ref={box} role="menu" aria-label={label} className="rb-pop" style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', zIndex: 1160, width, maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', background: 'var(--team-card, #16211b)', color: 'var(--text-primary, #E8EDE7)', border: '1px solid var(--team-accent, #7FB897)', borderRadius: 12, padding: 6, boxShadow: '0 14px 40px var(--team-shade, rgba(0,0,0,.45))', fontSize: 14.5 }}>{children}</div></>
}
export function Items({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return <>{items.map(m => m.href ? <a key={m.label} role="menuitem" className="rb-item m-tap-ok" href={m.href} {...(m.out ? { target: '_blank', rel: 'noreferrer' } : {})} onClick={onClose}>{m.label}{m.hint && <span>{m.hint}</span>}</a>
    : <button key={m.label} type="button" role={m.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.on} className="rb-item m-tap-ok" disabled={m.off} onClick={() => { onClose(); m.run?.() }}>{m.on ? '✓ ' : ''}{m.label}{m.hint && <span>{m.hint}</span>}</button>)}</>
}

const boxed = { display: 'block', width: '100%', height: 40, marginTop: 2, borderRadius: 8, border: '1px solid var(--team-line, rgba(232,237,231,.25))', background: 'var(--team-field, #0f1813)', color: 'var(--text-primary, #E8EDE7)', padding: '0 8px', fontSize: 15, boxSizing: 'border-box' } as const
/** Custom dates. A range inside one week shows just those days; a longer one opens four weeks from its first Monday. */
function Dates({ from, to, onGo }: { from: string; to: string; onGo: (from: string, to: string) => void }) {
  const [a, setA] = useState(from), [z, setZ] = useState(to), ok = /^20\d\d-\d\d-\d\d$/.test(a) && /^20\d\d-\d\d-\d\d$/.test(z) && z >= a
  return <div style={{ padding: '4px 12px 8px', fontSize: 13, color: 'var(--text-secondary, #A8B5A8)' }}>
    <label style={{ display: 'block' }}>From<input type="date" data-testid="roster-date-from" className="m-tap-ok" value={a} onChange={e => { setA(e.target.value); if (z < e.target.value) setZ(e.target.value) }} style={boxed} /></label>
    <label style={{ display: 'block', marginTop: 4 }}>To<input type="date" data-testid="roster-date-to" className="m-tap-ok" value={z} min={a} onChange={e => setZ(e.target.value)} style={boxed} /></label>
    <button type="button" data-testid="roster-date-apply" className="m-tap-ok" disabled={!ok} onClick={() => onGo(a, z)} style={{ width: '100%', height: 40, marginTop: 8, borderRadius: 8, border: 'none', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontWeight: 600, fontSize: 14, opacity: ok ? 1 : .45, cursor: ok ? 'pointer' : 'default' }}>Show these dates</button>
    <span style={{ display: 'block', marginTop: 4, lineHeight: 1.35 }}>Days inside one week show just those days. Longer opens four weeks.</span>
  </div>
}

export default function RosterBar({ base: p, view: v }: { base: BarBase; /** Missing while the schedule itself cannot be drawn: the week, the menus and the status button still work. */ view?: BarView }) {
  const k = LOOKS[p.look], phone = p.phone, [menu, setMenu] = useState<{ k: 'dates' | 'copy' | 'more' | 'status'; at: DOMRect } | null>(null), close = () => setMenu(null)
  // The button's place is read now: by the time React runs a state updater the event no longer knows which button it was.
  const open = (kind: NonNullable<typeof menu>['k']) => (e: React.MouseEvent<HTMLElement>) => { const at = e.currentTarget.getBoundingClientRect(); setMenu(m => (m?.k === kind ? null : { k: kind, at })) }
  const st = statusOf(p.status), act = st.does === 'save' ? p.onSave : st.does === 'publish' ? p.onPublish : undefined, live = p.known && !!act, end = new Date(Date.parse(p.weekStart + 'T12:00:00Z') + 6 * 86_400_000).toISOString().slice(0, 10), from = v?.from ?? p.weekStart, to = v?.to ?? end
  const css = `.rb{position:relative;display:flex;align-items:center;gap:5px;height:${GRID.bar}px;padding:0 6px;box-sizing:border-box;background:${k.up};color:${k.text};border-bottom:1px solid ${k.line};flex-shrink:0;font-size:12.5px}
.rb button,.rb select,.rb input{font-family:inherit;box-sizing:border-box;min-height:0;min-width:0}
.rb-b{height:32px;padding:0 9px;border-radius:7px;border:1px solid ${k.line};background:${k.paper};color:${k.text};font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;gap:5px}
.rb-b:hover:not(:disabled){border-color:${k.muted}}.rb-b:disabled{opacity:.45;cursor:default}.rb-b:focus-visible,.rb-seg button:focus-visible{outline:2px solid ${k.accent};outline-offset:1px}
.rb-i{width:30px;padding:0}.rb-i[aria-pressed=true]{background:#2D5240;color:#fff;border-color:#2D5240}
.rb-seg{display:flex;flex-shrink:0;border:1px solid ${k.line};border-radius:7px;overflow:hidden;background:${k.paper}}
.rb-seg button{height:30px;padding:0 7px;border:none;background:none;color:${k.text};font-size:12.5px;font-weight:600;cursor:pointer;white-space:nowrap}
.rb-seg button+button{border-left:1px solid ${k.line}}.rb-seg button[aria-pressed=true]{background:#2D5240;color:#fff}
.rb-find{height:32px;flex:1 1 60px;min-width:50px!important;max-width:170px;border-radius:7px;border:1px solid ${k.line};background:${k.paper};color:${k.text};padding:0 8px;font-size:12.5px}.rb-find::placeholder{color:${k.muted}}
.rb-go{background:#2D5240;color:#fff;border-color:#2D5240;border-radius:7px 0 0 7px}.rb-go:disabled{opacity:1;background:${k.paper};color:${k.muted};border-color:${k.line}}.rb-go+.rb-b{border-radius:0 7px 7px 0;margin-left:-6px;width:24px}
.rb-phone{display:block;height:auto;padding:4px 6px}.rb-phone .rb-b{height:44px;font-size:14px}.rb-phone .rb-i{width:40px}.rb-line{display:flex;align-items:center;gap:5px}.rb-phone .rb-go{flex:1;min-width:0;overflow:hidden}
.rb-phone .rb-long{display:none}@media(max-width:1440px){.rb-long{display:none}}.rb-days{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-top:4px}.rb-days button{height:44px;border-radius:9px;border:2px solid transparent;background:${k.paper};color:${k.text};font-size:13px;line-height:1.2;padding:0;cursor:pointer}.rb-days button[aria-pressed=true]{background:#2D5240;color:#fff;font-weight:700}
.rb-item{display:block;width:100%;box-sizing:border-box;min-height:38px!important;padding:7px 12px;border:none;border-radius:8px;background:none;color:inherit;font:inherit;font-weight:600;text-align:left;text-decoration:none;cursor:pointer}
.rb-item:hover:not(:disabled),.rb-item:focus-visible{background:var(--bg-elevated,rgba(127,184,151,.16));outline:none}.rb-item:disabled{opacity:.45;cursor:default}.rb-item span{display:block;font-size:13px;font-weight:400;color:var(--text-secondary,#A8B5A8)}
.rb-pop p{margin:0;padding:8px 12px 4px;font-size:13px;color:var(--text-secondary,#A8B5A8)}.rb-pop hr{border:none;border-top:1px solid var(--team-line,rgba(232,237,231,.14));margin:4px 0}
.rb-pick{display:grid;gap:6px;padding:4px 8px}.rb-pick button{min-height:44px;border-radius:9px;border:1px solid var(--team-line,rgba(232,237,231,.25));background:none;color:inherit;font:inherit;font-size:14px;font-weight:600;cursor:pointer}.rb-pick button[aria-pressed=true]{background:var(--team-accent,#2D5240);color:var(--team-on-accent,#fff)}.rb-pick button:disabled{opacity:.45}
@media print{.rb{display:none}}`
  const prev = <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-week-prev" aria-label="Week before" title="Week before" onClick={() => p.onWeek(shiftWeek(p.weekStart, -1))} style={{ fontSize: 17 }}>‹</button>
  const next = <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-week-next" aria-label="Week after" title="Week after" onClick={() => p.onWeek(shiftWeek(p.weekStart, 1))} style={{ fontSize: 17 }}>›</button>
  const range = <button type="button" className="rb-b m-tap-ok" data-testid="roster-week-range" data-from={from} data-to={to} aria-haspopup="menu" aria-expanded={menu?.k === 'dates'} aria-label={`${rangeWords(from, to)}. Pick other dates`} title="Pick other dates" onClick={open('dates')} style={{ padding: '0 6px', background: 'transparent', borderColor: 'transparent', fontSize: 13.5 }}>{rangeWords(from, to)}</button>
  const presets = v && PRESETS.map(([id, t, long]) => <button key={id} type="button" data-testid="roster-preset" data-preset={id} className="m-tap-ok" title={long} aria-label={long} onClick={() => { close(); v.onPreset(id) }}>{phone ? long : t}</button>)
  const modes = v && MODES.map(([m, t, long]) => <button key={m} type="button" data-testid="roster-view" data-view={m} className="m-tap-ok" aria-pressed={v.mode === m} title={long} onClick={() => { close(); v.onMode(m) }}>{t}</button>)
  const area = v && v.areas.length > 0 && <select data-testid="roster-area-filter" aria-label="Show one area" title="Show one area" className={phone ? 'm-tap-ok' : 'rb-b m-tap-ok'} value={v.area} onChange={e => v.onArea(e.target.value)} style={phone ? { ...boxed, height: 44 } : { width: 98, padding: '0 4px', ...(v.area ? { borderColor: k.warn } : {}) }}><option value="">All areas</option>{v.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
  const find = v && <input type="search" data-testid="roster-search" className={phone ? 'm-tap-ok' : 'rb-find m-tap-ok'} aria-label="Search people" placeholder={phone ? 'Search people' : 'Search'} value={v.find} onChange={e => v.onFind(e.target.value)} style={phone ? { ...boxed, height: 44, fontSize: 16 } : undefined} />
  const said = p.known && <p role="status" data-testid="roster-save-state" data-state={p.status.saving ? 'saving' : p.status.dirty ? 'unsaved' : 'saved'} data-seen={p.status.published ? 'published' : 'draft'} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: 0 }}>{st.said}</p>
  const go = <><button type="button" className="rb-b rb-go m-tap-ok" data-testid="roster-status-button" data-state={st.does === 'save' ? 'save-draft' : p.status.published && !p.status.waiting && !p.status.dirty ? 'published' : 'publish'} data-count={p.status.published ? 'unknown' : p.status.count} data-status={st.does} disabled={!live} title={p.known ? st.said : 'Reading the week…'} aria-label={p.known ? st.label : undefined} onClick={act}>{p.known ? <>{st.label.replace(/ shifts?$/, '')}{/ shifts?$/.test(st.label) && <span className="rb-long">{' ' + st.label.split(' ').pop()}</span>}</> : '…'}</button>
    <button type="button" className="rb-b rb-i m-tap-ok" aria-label="Save and publish choices" title="Save and publish choices" aria-haspopup="menu" aria-expanded={menu?.k === 'status'} disabled={!p.known} onClick={open('status')}><Icon d={I.down} /></button></>
  const site = p.sites.length > 1 && <select aria-label="Site" className={phone ? 'm-tap-ok' : 'rb-b m-tap-ok'} value={p.site ?? ''} onChange={e => p.onSite(e.target.value)} style={phone ? { ...boxed, height: 44 } : { maxWidth: 110 }}>{p.sites.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
  const more = <button type="button" className="rb-b rb-i m-tap-ok" aria-label="More for this week" title="More" aria-haspopup="menu" aria-expanded={menu?.k === 'more'} onClick={open('more')}><Icon d={I.more} fat /></button>
  const day3 = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })
  return <header className={phone ? 'rb rb-phone' : 'rb'} data-roster-bar data-testid="roster-tool-row">
    <style>{css}</style>
    {phone ? <>
      <div className="rb-line">{prev}{range}{next}{more}{said}{go}</div>
      {v && v.mode !== 'weeks' && <div className="rb-days" role="group" aria-label="Day">{v.days.map(d => <button key={d} type="button" data-testid="roster-day-heading" data-day={d} className="m-tap-ok" aria-pressed={v.mode === 'day' && d === v.day} aria-label={`${day3(d)} ${Number(d.slice(8, 10))}${d === v.today ? ', today' : ''}${v.short.has(d) ? ', short of people' : ''}`} onClick={() => v.onDay(d)} style={v.short.has(d) ? { borderColor: k.warn } : undefined}>{day3(d)}<br />{Number(d.slice(8, 10))}</button>)}</div>}
      {v && v.filters.length > 0 && <button type="button" className="rb-b m-tap-ok" onClick={v.onClear} style={{ marginTop: 4, width: '100%', borderColor: k.warn, color: k.warnInk }}>Showing {v.filters.join(', ')} only. Show everyone</button>}
    </> : <>
      {site}{prev}{range}{next}
      {v && <><div role="group" aria-label="Go to" className="rb-seg">{presets}<button type="button" data-testid="roster-preset" data-preset="custom" className="m-tap-ok" aria-haspopup="menu" aria-expanded={menu?.k === 'dates'} title="Pick dates" onClick={open('dates')}>Dates</button></div>
        <div role="group" aria-label="How much to show" className="rb-seg">{modes}</div>{area}{find}
        {v.filters.length > 0 && <button type="button" className="rb-b m-tap-ok" role="status" title={`Showing ${v.filters.join(', ')} only. Click to show everyone.`} aria-label={`Showing ${v.filters.join(', ')} only. Show everyone`} onClick={v.onClear} style={{ borderColor: k.warn, color: k.warnInk, padding: '0 6px' }}>Clear ✕</button>}</>}
      <span style={{ flex: 1 }} />
      <button type="button" data-testid="roster-auto-build" className="rb-b rb-i m-tap-ok" aria-label="Draft with Aria" title={p.drafting ? 'Drafting…' : 'Draft with Aria'} aria-pressed={p.draftOpen} disabled={p.drafting || !p.known} onClick={p.onDraft}><Icon d={I.draft} /></button>
      <button type="button" className="rb-b rb-i m-tap-ok" aria-label="Copy last week, and templates" title="Copy last week, and templates" aria-haspopup="menu" aria-expanded={menu?.k === 'copy'} disabled={!p.known} onClick={open('copy')}><Icon d={I.copy} /></button>
      {v && <>
        <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-undo" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!v.undo} onClick={() => v.undo?.()}><Icon d={I.undo} /></button>
        <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-redo" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!v.redo} onClick={() => v.redo?.()}><Icon d={I.redo} /></button>
        <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-columns" aria-label="What to show" title="What to show: columns, order, groups" onClick={v.onShow}><Icon d={I.show} /></button>
      </>}
      {more}{said}{go}
    </>}

    {menu?.k === 'dates' && <Pop at={menu.at} onClose={close} label="Pick dates" width={240}><Dates from={from} to={to} onGo={(a, z) => { close(); if (v) v.onDates(a, z); else p.onWeek(venueMonday('UTC', new Date(a + 'T12:00:00Z'))) }} /></Pop>}
    {menu?.k === 'copy' && <Pop at={menu.at} onClose={close} label="Copy and templates" width={300}>
      <Items onClose={close} items={[{ label: 'Copy last week', hint: 'Onto this week, unsaved until you save', run: p.copy.onLastWeek }]} />
      <hr /><p>Templates</p>
      {p.copy.templates.length === 0 && <p style={{ color: 'var(--text-primary, #E8EDE7)' }}>None yet. Build a week, then save it here.</p>}
      {p.copy.templates.map(t => <span key={t.id} style={{ display: 'flex' }}><button type="button" role="menuitem" className="rb-item m-tap-ok" onClick={() => { close(); p.copy.onLoad(t.id) }}>{t.name}<span>{t.count} {t.count === 1 ? 'shift' : 'shifts'}</span></button><button type="button" className="rb-item m-tap-ok" aria-label={`Delete the template ${t.name}`} onClick={() => p.copy.onDelete(t.id)} style={{ width: 44, flexShrink: 0, textAlign: 'center' }}>✕</button></span>)}
      <span style={{ display: 'flex', gap: 6, padding: '6px 8px 4px' }}><input className="m-tap-ok" aria-label="Template name" placeholder="Template name" value={p.copy.name} onChange={e => p.copy.setName(e.target.value)} style={{ ...boxed, flex: 1, width: 'auto', minWidth: 0, marginTop: 0 }} /><button type="button" className="m-tap-ok" disabled={!p.copy.canSave} onClick={p.copy.onSaveAs} style={{ height: 40, padding: '0 10px', borderRadius: 8, border: 'none', background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #fff)', fontWeight: 600, fontSize: 13.5, opacity: p.copy.canSave ? 1 : .45, cursor: p.copy.canSave ? 'pointer' : 'default' }}>Save week as template</button></span>
    </Pop>}
    {menu?.k === 'more' && <Pop at={menu.at} onClose={close} label="More" width={phone ? 360 : 272}>
      {phone && v && <>{site && <div className="rb-pick">{site}</div>}<div className="rb-pick" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>{modes}</div><div className="rb-pick" style={{ gridTemplateColumns: '1fr 1fr' }}>{presets}</div>
        <div className="rb-pick">{find}{area}</div>
        <div className="rb-pick" style={{ gridTemplateColumns: '1fr 1fr' }}><button type="button" data-testid="roster-undo" className="m-tap-ok" disabled={!v.undo} onClick={() => v.undo?.()}>Undo</button><button type="button" data-testid="roster-redo" className="m-tap-ok" disabled={!v.redo} onClick={() => v.redo?.()}>Redo</button>
          <button type="button" data-testid="roster-auto-build" className="m-tap-ok" disabled={p.drafting || !p.known} onClick={() => { close(); p.onDraft() }}>{p.drafting ? 'Drafting…' : 'Draft with Aria'}</button><button type="button" data-testid="roster-columns" className="m-tap-ok" onClick={() => { close(); v.onShow() }}>What to show</button></div><hr /></>}
      <Items onClose={close} items={[...(phone ? [{ label: 'Copy last week, and templates', run: () => { const at = menu.at; setTimeout(() => setMenu({ k: 'copy', at }), 0) } }] : []), ...(v?.more ?? []), ...p.more]} /></Pop>}
    {menu?.k === 'status' && <Pop at={menu.at} onClose={close} label="Save and publish" width={280}>
      <p style={{ color: 'var(--text-primary, #E8EDE7)', lineHeight: 1.45 }}>{st.said}</p><hr />
      <Items onClose={close} items={[{ label: 'Save draft', hint: 'Staff see nothing until you publish', off: !p.status.dirty || p.status.saving, run: p.onSave }, { label: p.status.published ? 'Publish again' : `Publish ${p.status.count} ${p.status.count === 1 ? 'shift' : 'shifts'}`, hint: 'Anyone whose shift is new or changed is told', off: !p.status.count || p.status.publishing, run: p.onPublish }]} />
    </Pop>}
  </header>
}
