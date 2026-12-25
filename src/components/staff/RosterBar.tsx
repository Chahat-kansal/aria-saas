'use client'
/**
 * TEAM-7 — the one tool row over the roster, 44px on a laptop: site, the week with its presets, the view, an area filter, a search, six small
 * buttons with their names on hover, and ONE status button on the right that saves or publishes. It replaced a page title, a status sentence, a
 * row of links, the week toolbar and the schedule's own row of buttons. Everything those held is here or one press away in a menu.
 * On a phone it wraps to two lines and every button is finger-sized.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { statusOf, weekWords, GRID } from '@/lib/staff/schedule-grid'
import { LOOKS, type Look } from '@/lib/staff/schedule-look'
import { shiftWeek, venueMonday } from '@/lib/staff/schedule-week'

export interface MenuItem { /** A name the bar checks look for. */ id?: string; label: string; hint?: string; run?: () => void; href?: string; /** Opens in a new tab. */ out?: boolean; off?: boolean; on?: boolean }
export type Mode = 'person' | 'area' | 'day' | 'weeks'
export interface BarBase {
  look: Look; weekStart: string; thisWeek: string; /** False = the owner stayed on the week with unsaved changes. */ onWeek: (monday: string) => boolean
  sites: Array<{ id: string; name: string }>; site: string | null; onSite: (id: string) => void
  /** False while the week is being read, or could not be. */ known: boolean; status: Parameters<typeof statusOf>[0]; onSave: () => void; onPublish: () => void
  drafting: boolean; draftOpen: boolean; onDraft: () => void
  copy: { onLastWeek: () => void; templates: Array<{ id: string; name: string; count: number }>; onLoad: (id: string) => void; onDelete: (id: string) => void; name: string; setName: (v: string) => void; onSaveAs: () => void; canSave: boolean }
  more: MenuItem[]
}
export interface BarView {
  mode: Mode; onMode: (m: Mode) => void; areas: Array<{ id: string; name: string }>; area: string; onArea: (id: string) => void; find: string; onFind: (v: string) => void
  undo: (() => void) | null; redo: (() => void) | null; onShow: () => void; /** What is narrowing the list, in words. */ filters: string[]; onClear: () => void; more: MenuItem[]
}
const MODES: Array<[Mode, string, string]> = [['person', 'Week', 'Week by person'], ['area', 'By area', 'Week by area'], ['day', 'Day', 'One day, hour by hour'], ['weeks', '4 weeks', 'Four weeks']]
const I = { draft: 'M8 1.5l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6z', copy: 'M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z', undo: 'M6 3.5L2.5 7 6 10.5M3 7h6.5a4 4 0 010 8H7', redo: 'M10 3.5L13.5 7 10 10.5M13 7H6.5a4 4 0 000 8H9', show: 'M2 3.5h12M2 8h12M2 12.5h12M6 2v12', more: 'M3.5 8h.01M8 8h.01M12.5 8h.01', cal: 'M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3', down: 'M4 6.5l4 4 4-4' }
const Icon = ({ d, fat }: { d: string; fat?: boolean }) => <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={fat ? 2.6 : 1.5} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>

/** A small menu under the button that opened it. It stays on the screen, and Escape or a press outside closes it. */
export function Pop({ at, onClose, children, width = 248, label }: { at: DOMRect; onClose: () => void; children: ReactNode; width?: number; label: string }) {
  const box = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => { const b = box.current!.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(window.innerWidth - b.width - 8, at.left)), top: at.bottom + 4 + b.height > window.innerHeight - 8 ? Math.max(8, window.innerHeight - b.height - 8) : at.bottom + 4 }) }, [at])
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; window.addEventListener('keydown', k, true); box.current?.querySelector<HTMLElement>('button,a,input,select')?.focus({ preventScroll: true }); return () => window.removeEventListener('keydown', k, true) }, [onClose])
  return <><div aria-hidden onPointerDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 1150 }} />
    <div ref={box} role="menu" aria-label={label} className="rb-pop" style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden', zIndex: 1160, width, maxWidth: 'calc(100vw - 16px)', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto', background: '#16211b', color: '#E8EDE7', border: '1px solid #7FB897', borderRadius: 12, padding: 6, boxShadow: '0 14px 40px rgba(0,0,0,.55)', fontSize: 14.5 }}>{children}</div></>
}
export function Items({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return <>{items.map(m => m.href ? <a key={m.label} role="menuitem" className="rb-item m-tap-ok" href={m.href} {...(m.out ? { target: '_blank', rel: 'noreferrer' } : {})} onClick={onClose}>{m.label}{m.hint && <span>{m.hint}</span>}</a>
    : <button key={m.label} type="button" data-testid={m.id ? 'roster-preset' : undefined} data-preset={m.id} role={m.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={m.on} className="rb-item m-tap-ok" disabled={m.off} onClick={() => { onClose(); m.run?.() }}>{m.on ? '✓ ' : ''}{m.label}{m.hint && <span>{m.hint}</span>}</button>)}</>
}

/** Custom dates. One week is drawn at a time, or four: a range inside one week opens that week, a longer one opens four weeks from its Monday. */
function Dates({ from, onGo }: { from: string; onGo: (from: string, to: string) => void }) {
  const [a, setA] = useState(from), [z, setZ] = useState(new Date(Date.parse(from + 'T12:00:00Z') + 6 * 86_400_000).toISOString().slice(0, 10)), ok = /^20\d\d-\d\d-\d\d$/.test(a) && /^20\d\d-\d\d-\d\d$/.test(z) && z >= a
  const box = { display: 'block', width: '100%', height: 40, marginTop: 2, borderRadius: 8, border: '1px solid rgba(232,237,231,.25)', background: '#0f1813', color: '#E8EDE7', padding: '0 8px', fontSize: 15, colorScheme: 'dark' } as const
  return <div data-testid="roster-preset" data-preset="custom" style={{ padding: '4px 12px 8px', fontSize: 13, color: '#A8B5A8' }}>Custom dates
    <label style={{ display: 'block', marginTop: 4 }}>From<input type="date" data-testid="roster-date-from" className="m-tap-ok" value={a} onChange={e => setA(e.target.value)} style={box} /></label>
    <label style={{ display: 'block', marginTop: 4 }}>To<input type="date" data-testid="roster-date-to" className="m-tap-ok" value={z} min={a} onChange={e => setZ(e.target.value)} style={box} /></label>
    <button type="button" data-testid="roster-date-apply" className="m-tap-ok" disabled={!ok} onClick={() => onGo(a, z)} style={{ width: '100%', height: 40, marginTop: 8, borderRadius: 8, border: 'none', background: '#2D5240', color: '#fff', fontWeight: 600, fontSize: 14, opacity: ok ? 1 : .45, cursor: ok ? 'pointer' : 'default' }}>Show these dates</button>
    <span style={{ display: 'block', marginTop: 4, lineHeight: 1.35 }}>Up to a week opens that week. Longer opens four weeks.</span>
  </div>
}

export default function RosterBar({ base: p, view: v }: { base: BarBase; /** Missing while the schedule itself cannot be drawn: the week, the menus and the status button still work. */ view?: BarView }) {
  const k = LOOKS[p.look], [menu, setMenu] = useState<{ k: 'week' | 'copy' | 'more' | 'status'; at: DOMRect } | null>(null), close = () => setMenu(null)
  // The button's place is read now: by the time React runs a state updater the event no longer knows which button it was.
  const open = (kind: NonNullable<typeof menu>['k']) => (e: React.MouseEvent<HTMLElement>) => { const at = e.currentTarget.getBoundingClientRect(); setMenu(m => (m?.k === kind ? null : { k: kind, at })) }
  const st = statusOf(p.status), act = st.does === 'save' ? p.onSave : st.does === 'publish' ? p.onPublish : undefined, live = p.known && !!act
  const css = `.rb{position:relative;display:flex;align-items:center;gap:6px;height:${GRID.bar}px;padding:0 8px;box-sizing:border-box;background:${k.up};color:${k.text};border-bottom:1px solid ${k.line};flex-shrink:0;font-size:13px}
.rb button,.rb select,.rb input{font-family:inherit;box-sizing:border-box;min-height:0;min-width:0}
.rb-b{height:32px;padding:0 9px;border-radius:7px;border:1px solid ${k.line};background:${k.paper};color:${k.text};font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;display:inline-flex;align-items:center;gap:5px}
.rb-b:hover:not(:disabled){border-color:${k.muted}}.rb-b:disabled{opacity:.45;cursor:default}.rb-b:focus-visible,.rb-seg button:focus-visible{outline:2px solid ${k.accent};outline-offset:1px}
.rb-i{width:32px;padding:0;justify-content:center}.rb-i[aria-pressed=true]{background:#2D5240;color:#fff;border-color:#2D5240}
.rb-seg{display:flex;flex-shrink:0;border:1px solid ${k.line};border-radius:7px;overflow:hidden;background:${k.paper}}
.rb-seg button{height:30px;padding:0 9px;border:none;background:none;color:${k.text};font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
.rb-seg button[aria-pressed=true]{background:#2D5240;color:#fff}
.rb-find{height:32px;flex:1 1 120px;min-width:70px!important;max-width:170px;border-radius:7px;border:1px solid ${k.line};background:${k.paper};color:${k.text};padding:0 8px;font-size:13px}
.rb-find::placeholder{color:${k.muted}}
.rb-go{background:#2D5240;color:#fff;border-color:#2D5240;border-radius:7px 0 0 7px}.rb-go:disabled{opacity:1;background:${k.paper};color:${k.muted};border-color:${k.line}}
.rb-go+.rb-b{border-radius:0 7px 7px 0;margin-left:-7px;width:26px}
.rb-item{display:block;width:100%;box-sizing:border-box;min-height:40px;padding:9px 12px;border:none;border-radius:8px;background:none;color:inherit;font:inherit;font-weight:600;text-align:left;text-decoration:none;cursor:pointer}
.rb-item:hover:not(:disabled),.rb-item:focus-visible{background:rgba(127,184,151,.16);outline:none}.rb-item:disabled{opacity:.45;cursor:default}.rb-item span{display:block;font-size:13px;font-weight:400;color:#A8B5A8}
.rb-pop p{margin:0;padding:8px 12px 4px;font-size:13px;color:#A8B5A8}.rb-pop hr{border:none;border-top:1px solid rgba(232,237,231,.14);margin:4px 0}
@media (max-width:819px){.rb{height:auto;flex-wrap:wrap;padding:6px 8px;gap:6px}.rb-b,.rb-find{height:44px}.rb-i{width:40px}.rb-o1{order:1}.rb-seg{order:2;flex:1 1 100%}.rb-seg button{flex:1;height:42px;padding:0 4px}.rb-o3{order:3;flex:1 1 40%;max-width:none!important}.rb-o4{order:4}.rb-gap{display:block!important;flex:1 1 100%!important;order:3;height:0}.rb-go{flex:1;overflow:hidden;justify-content:center}.rb-go+.rb-b{width:40px}}
@media print{.rb{display:none}}`
  return <header className="rb" data-roster-bar data-testid="roster-tool-row">
    <style>{css}</style>
    {p.sites.length > 1 && <select aria-label="Site" className="rb-b m-tap-ok" value={p.site ?? ''} onChange={e => p.onSite(e.target.value)} style={{ maxWidth: 150 }}>{p.sites.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-week-prev" aria-label="Week before" title="Week before" onClick={() => p.onWeek(shiftWeek(p.weekStart, -1))} style={{ fontSize: 17 }}>‹</button>
    <button type="button" className="rb-b m-tap-ok" data-testid="roster-week-range" data-from={p.weekStart} data-to={shiftWeek(p.weekStart, 1) > p.weekStart ? new Date(Date.parse(p.weekStart + 'T12:00:00Z') + 6 * 86_400_000).toISOString().slice(0, 10) : p.weekStart} aria-haspopup="menu" aria-expanded={menu?.k === 'week'} aria-label={`${weekWords(p.weekStart)}. Pick another week`} title="Pick another week" onClick={open('week')}><Icon d={I.cal} />{weekWords(p.weekStart)}</button>
    <button type="button" className="rb-b rb-i m-tap-ok" data-testid="roster-week-next" aria-label="Week after" title="Week after" onClick={() => p.onWeek(shiftWeek(p.weekStart, 1))} style={{ fontSize: 17 }}>›</button>
    {v && <>
      <div role="group" aria-label="How much to show" className="rb-seg">{MODES.map(([m, t, long]) => <button key={m} type="button" data-testid="roster-view" data-view={m} className="m-tap-ok" aria-pressed={v.mode === m} title={long} onClick={() => v.onMode(m)}>{t}</button>)}</div>
      {v.areas.length > 0 && <select data-testid="roster-area-filter" aria-label="Show one area" title="Show one area" className="rb-b rb-o3 m-tap-ok" value={v.area} onChange={e => v.onArea(e.target.value)} style={{ maxWidth: 128 }}><option value="">All areas</option>{v.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
      <input type="search" data-testid="roster-search" className="rb-find rb-o3 m-tap-ok" aria-label="Search people" placeholder="Search people" value={v.find} onChange={e => v.onFind(e.target.value)} />
      {v.filters.length > 0 && <button type="button" className="rb-b rb-o3 m-tap-ok" role="status" title={`Showing ${v.filters.join(', ')} only. Click to show everyone.`} onClick={v.onClear} style={{ maxWidth: 150, overflow: 'hidden', borderColor: k.warn, color: k.warnInk }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>Show everyone</span> ✕</button>}
    </>}
    <span className="rb-gap" style={{ flex: 1 }} />
    <button type="button" className="rb-b rb-i rb-o1 m-tap-ok" aria-label="Draft with Aria" title={p.drafting ? 'Drafting…' : 'Draft with Aria'} aria-pressed={p.draftOpen} disabled={p.drafting || !p.known} onClick={p.onDraft}><Icon d={I.draft} /></button>
    <button type="button" className="rb-b rb-i rb-o1 m-tap-ok" aria-label="Copy last week, and templates" title="Copy last week, and templates" aria-haspopup="menu" aria-expanded={menu?.k === 'copy'} disabled={!p.known} onClick={open('copy')}><Icon d={I.copy} /></button>
    {v && <>
      <button type="button" className="rb-b rb-i rb-o4 m-tap-ok" data-testid="roster-undo" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!v.undo} onClick={() => v.undo?.()}><Icon d={I.undo} /></button>
      <button type="button" className="rb-b rb-i rb-o4 m-tap-ok" data-testid="roster-redo" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!v.redo} onClick={() => v.redo?.()}><Icon d={I.redo} /></button>
      <button type="button" className="rb-b rb-i rb-o4 m-tap-ok" data-testid="roster-columns" aria-label="What to show" title="What to show: columns, order, groups" onClick={v.onShow}><Icon d={I.show} /></button>
    </>}
    <button type="button" className="rb-b rb-i rb-o4 m-tap-ok" aria-label="More for this week" title="More" aria-haspopup="menu" aria-expanded={menu?.k === 'more'} onClick={open('more')}><Icon d={I.more} fat /></button>
    {p.known && <p role="status" data-testid="roster-save-state" data-state={p.status.saving ? 'saving' : p.status.dirty ? 'unsaved' : 'saved'} data-seen={p.status.published ? 'published' : 'draft'} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', margin: 0 }}>{st.said}</p>}
    <button type="button" className="rb-b rb-go rb-o4 m-tap-ok" data-testid="roster-status-button" data-state={st.does === 'save' ? 'save-draft' : p.status.published && !p.status.waiting && !p.status.dirty ? 'published' : 'publish'} data-count={p.status.published ? 'unknown' : p.status.count} data-status={st.does} disabled={!live} title={p.known ? st.said : 'Reading the week…'} onClick={act}>{p.known ? st.label : '…'}</button>
    <button type="button" className="rb-b rb-i rb-o4 m-tap-ok" aria-label="Save and publish choices" title="Save and publish choices" aria-haspopup="menu" aria-expanded={menu?.k === 'status'} disabled={!p.known} onClick={open('status')}><Icon d={I.down} /></button>

    {menu?.k === 'week' && <Pop at={menu.at} onClose={close} label="Pick a week" width={232}>
      <Items onClose={close} items={[
        { id: 'today', label: 'Today', hint: 'This week, on today', run: () => { if (p.onWeek(p.thisWeek)) v?.onMode('day') } },
        { id: 'this-week', label: 'This week', on: p.weekStart === p.thisWeek, run: () => { p.onWeek(p.thisWeek) } }, { id: 'next-week', label: 'Next week', on: p.weekStart === shiftWeek(p.thisWeek, 1), run: () => { p.onWeek(shiftWeek(p.thisWeek, 1)) } }, { id: 'last-week', label: 'Last week', on: p.weekStart === shiftWeek(p.thisWeek, -1), run: () => { p.onWeek(shiftWeek(p.thisWeek, -1)) } },
        ...(v ? [{ label: 'Four weeks from here', run: () => v.onMode('weeks') }] : []),
      ]} />
      <hr /><Dates from={p.weekStart} onGo={(from, to) => { close(); const m = venueMonday('UTC', new Date(from + 'T12:00:00Z')); if (p.onWeek(m)) v?.onMode(to > new Date(Date.parse(m + 'T12:00:00Z') + 6 * 86_400_000).toISOString().slice(0, 10) ? 'weeks' : from === to ? 'day' : v.mode === 'area' ? 'area' : 'person') }} />
    </Pop>}
    {menu?.k === 'copy' && <Pop at={menu.at} onClose={close} label="Copy and templates" width={300}>
      <Items onClose={close} items={[{ label: 'Copy last week', hint: 'Onto this week, unsaved until you save', run: p.copy.onLastWeek }]} />
      <hr /><p>Templates</p>
      {p.copy.templates.length === 0 && <p style={{ color: '#E8EDE7' }}>None yet. Build a week, then save it here.</p>}
      {p.copy.templates.map(t => <span key={t.id} style={{ display: 'flex' }}><button type="button" role="menuitem" className="rb-item m-tap-ok" onClick={() => { close(); p.copy.onLoad(t.id) }}>{t.name}<span>{t.count} {t.count === 1 ? 'shift' : 'shifts'}</span></button><button type="button" className="rb-item m-tap-ok" aria-label={`Delete the template ${t.name}`} onClick={() => p.copy.onDelete(t.id)} style={{ width: 44, flexShrink: 0, textAlign: 'center' }}>✕</button></span>)}
      <span style={{ display: 'flex', gap: 6, padding: '6px 8px 4px' }}><input className="m-tap-ok" aria-label="Template name" placeholder="Template name" value={p.copy.name} onChange={e => p.copy.setName(e.target.value)} style={{ flex: 1, minWidth: 0, height: 40, borderRadius: 8, border: '1px solid rgba(232,237,231,.25)', background: '#0f1813', color: '#E8EDE7', padding: '0 8px', fontSize: 15 }} /><button type="button" className="m-tap-ok" disabled={!p.copy.canSave} onClick={p.copy.onSaveAs} style={{ height: 40, padding: '0 10px', borderRadius: 8, border: 'none', background: '#2D5240', color: '#fff', fontWeight: 600, fontSize: 13.5, opacity: p.copy.canSave ? 1 : .45, cursor: p.copy.canSave ? 'pointer' : 'default' }}>Save week as template</button></span>
    </Pop>}
    {menu?.k === 'more' && <Pop at={menu.at} onClose={close} label="More" width={264}><Items onClose={close} items={[...(v?.more ?? []), ...p.more]} /></Pop>}
    {menu?.k === 'status' && <Pop at={menu.at} onClose={close} label="Save and publish" width={280}>
      <p style={{ color: '#E8EDE7', lineHeight: 1.45 }}>{st.said}</p><hr />
      <Items onClose={close} items={[{ label: 'Save draft', hint: 'Staff see nothing until you publish', off: !p.status.dirty || p.status.saving, run: p.onSave }, { label: p.status.published ? 'Publish again' : `Publish ${p.status.count} ${p.status.count === 1 ? 'shift' : 'shifts'}`, hint: 'Anyone whose shift is new or changed is told', off: !p.status.count || p.status.publishing, run: p.onPublish }]} />
    </Pop>}
  </header>
}
