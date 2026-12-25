'use client'
/**
 * TEAM-7 — the strip fixed under the roster, 32px: what is open, what staff cannot see yet, what is wrong, who is on leave and where the week is
 * short, each a button; on the right the week's hours and wages. Above it a drawer pulls up, at three heights, holding the cards that used to sit
 * in a long column under the schedule (problems, hours and wages, typing a roster, availability, what Aria built). Every card is mounted
 * once the week is on screen and stays so, so the rule check and the cost card keep working while the drawer is shut. On a phone there is no strip: the cards are in the page, as before.
 */
import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react'
import { GRID, type StripCounts } from '@/lib/staff/schedule-grid'
import { LOOKS, type Look } from '@/lib/staff/schedule-look'

export type Only = 'bad' | 'leave' | null
export interface DrawerTab { id: string; label: string; body: ReactNode; /** A count beside the label. */ n?: number }
/** The names the bar checks know the drawer's tabs by. */
const NAMES: Record<string, string> = { bad: 'problems', money: 'hours-wages', cover: 'who-can-come', shape: 'shape' }
const KEY = 'aria.roster.drawer', SIZES = [220, 360, 520] as const
export default function RosterStrip({ look, inline, counts, only, onOnly, onOpen, onShort, hours, wages, target, tabs, ask, onTab }: {
  look: Look; /** A phone: no strip, the cards one under the other. */ inline: boolean; /** null = the schedule could not be drawn, so there is nothing to count. */ counts: StripCounts | null; only: Only; onOnly: (o: Only) => void; onOpen?: () => void; onShort?: () => void
  hours: number | null; /** null = this person does not see wages. */ wages: string | null; tabs: DrawerTab[]; /** The wages that would meet the owner's target, in cents. null = not known. */ target?: number | null; /** Which tab is open now. */ onTab?: (tab: string | null) => void; /** Open the drawer on this tab; a new `n` asks again. */ ask?: { tab: string; n: number } | null
}) {
  const k = LOOKS[look], [tab, setTab] = useState<string | null>(null), [size, setSize] = useState(1)
  useEffect(() => { try { const s = Number(JSON.parse(localStorage.getItem(KEY) ?? '{}').size); if (s === 0 || s === 1 || s === 2) setSize(s) } catch { /* the middle height */ } }, [])
  // TEAM-7 — the cards are drawn just after the week is, in pieces the browser may put off: they are out of sight and used to be drawn first, with it. One that is asked for is there at once.
  const [after, setAfter] = useState(false)
  useEffect(() => { const t = setTimeout(() => startTransition(() => setAfter(true)), 50); return () => clearTimeout(t) }, [])
  const resize = (s: number) => { setSize(s); try { localStorage.setItem(KEY, JSON.stringify({ size: s })) } catch { /* not kept */ } }
  useEffect(() => { if (ask) setTab(ask.tab) }, [ask])
  const tell = useRef(onTab); tell.current = onTab
  useEffect(() => { tell.current?.(tab) }, [tab])
  useEffect(() => { if (!tab || inline) return; const f = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement | null)?.closest('input, textarea, select, [role=dialog], [role=menu]')) setTab(null) }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [tab, inline])
  if (inline) return <div data-roster-cards>{tabs.map(t => <div key={t.id} className="px-3 py-3">{after ? t.body : null}</div>)}</div>
  const c = counts, chip = (kind: string, label: string, n: number | null, o: { on?: boolean; warn?: boolean; /** Still being worked out. */ wait?: boolean; run?: () => void; title: string }) => <button type="button" data-testid="roster-strip-count" data-kind={kind} data-count={n ?? 'unknown'} className="rs-b m-tap-ok" aria-pressed={!!o.on} disabled={!o.run} title={o.title} onClick={o.run} style={o.warn ? { color: k.warnInk } : undefined}>{label} <b>{n ?? (o.wait ? '…' : 'some')}</b></button>
  const css = `.rs{position:relative;display:flex;align-items:center;gap:4px;height:${GRID.strip}px;padding:0 84px 0 6px;box-sizing:border-box;background:${k.up};color:${k.text};border-top:1px solid ${k.line};flex-shrink:0;font-size:12.5px;white-space:nowrap}
.rs-b{height:24px;min-height:0!important;min-width:0!important;padding:0 8px;border-radius:6px;border:1px solid transparent;background:none;color:${k.text};font:inherit;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
.rs-b:hover:not(:disabled){border-color:${k.muted}}.rs-b:disabled{cursor:default;color:${k.muted}}.rs-b[aria-pressed=true]{background:#2D5240;color:#fff!important}.rs-b:focus-visible{outline:2px solid ${k.accent};outline-offset:1px}
.rs-sep{width:1px;height:16px;background:${k.line};margin:0 4px}
.rs-d{position:relative;z-index:20;flex-shrink:0;display:flex;flex-direction:column;background:var(--team-card,#131A16);color:var(--text-primary,#E8EDE7);border-top:2px solid ${k.accent}}
.rs-dh{display:flex;align-items:center;gap:4px;padding:4px 8px;border-bottom:1px solid var(--divider,rgba(255,255,255,.08));flex-shrink:0}
.rs-dh button{height:30px;min-height:0!important;min-width:0!important;padding:0 10px;border-radius:7px;border:1px solid transparent;background:none;color:var(--text-primary,#E8EDE7);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.rs-dh button[aria-pressed=true]{background:var(--team-accent,#2D5240);color:var(--team-on-accent,#fff)}
@media print{.rs,.rs-d{display:none}}`
  return <>
    <style>{css}</style>
    <section className="rs-d" data-roster-drawer data-testid="roster-drawer" data-open={tab ? 'true' : 'false'} aria-label="More about this week" style={{ height: `min(${SIZES[size]}px, 62%)`, display: tab ? 'flex' : 'none' }}>
      <div className="rs-dh"><div role="group" aria-label="What to look at" style={{ display: 'flex', gap: 4, flex: 1, minWidth: 0, overflowX: 'auto' }}>{tabs.map(t => <button key={t.id} type="button" className="m-tap-ok" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}{t.n ? ` ${t.n}` : ''}</button>)}</div>
        <span role="group" aria-label="Drawer height" style={{ display: 'flex', gap: 2 }}>{(['Low', 'Middle', 'Tall'] as const).map((w, i) => <button key={w} type="button" className="m-tap-ok" aria-pressed={size === i} title={`${w} drawer`} onClick={() => resize(i)}>{w}</button>)}</span>
        <button type="button" className="m-tap-ok" aria-label="Close the drawer" title="Close (Esc)" onClick={() => setTab(null)}>✕</button></div>
      {tabs.map(t => <div key={t.id} role="region" aria-label={t.label} style={{ display: tab === t.id ? 'block' : 'none', flex: 1, minHeight: 0, overflow: 'auto', padding: '10px 84px 10px 14px' }}>{after || tab === t.id ? t.body : null}</div>)}
    </section>
    <footer className="rs" data-roster-strip data-testid="roster-bottom-strip">
      {c ? <>
        {chip('open', 'Open', c.open, { run: c.open ? onOpen : undefined, title: c.open ? 'Open shifts are the first row. Click to go to them.' : 'No open shifts this week' })}
        {chip('not-published', 'Not published', c.unseen, { warn: c.unseen !== 0, title: c.unseen === 0 ? 'Staff can see every shift as it is now' : c.unseen === null ? 'Some changes are not published. Staff still see the week as you last published it.' : `${c.unseen} shifts staff cannot see yet. Publish with the button at the top right.` })}
        {chip('problems', 'Problems', c.bad, { on: only === 'bad', warn: c.bad > 0, run: c.bad || only === 'bad' ? () => { onOnly(only === 'bad' ? null : 'bad'); setTab(only === 'bad' ? null : 'bad') } : undefined, title: c.bad ? 'Show only people with something to fix, and list the problems' : 'The rule check found nothing' })}
        {chip('leave', 'Leave', c.leave, { on: only === 'leave', run: c.leave || only === 'leave' ? () => onOnly(only === 'leave' ? null : 'leave') : undefined, title: c.leave ? 'Show only people on leave this week' : 'Nobody is on approved leave this week' })}
        {chip('short', 'People short', c.short, { warn: !!c.short, wait: c.short === null, run: c.short ? onShort : undefined, title: c.short === null ? 'Working out what each hour needs' : c.short ? 'Stretches of this week with fewer people than needed. Click to see who can come.' : 'No hour is short of people, or what each hour needs is not known' })}
      </> : <span style={{ color: k.muted }}>The schedule could not be drawn, so nothing is counted here.</span>}
      <span className="rs-sep" />
      {tabs.filter(t => NAMES[t.id]).map(t => <button key={t.id} type="button" data-testid="roster-drawer-tab" data-tab={NAMES[t.id]} className="rs-b m-tap-ok" aria-pressed={tab === t.id} aria-expanded={tab === t.id} onClick={() => setTab(tab === t.id ? null : t.id)}>{t.id === 'bad' ? 'Fix list' : t.label}</button>)}
      <span style={{ flex: 1 }} />
      <span data-week-totals title="Paid hours rostered this week, and wages at award rates">{hours === null ? '' : <><b data-testid="roster-strip-hours" data-value={hours} data-target="unknown">{hours.toFixed(1)} h</b>{wages !== null && <> · <span data-testid="roster-strip-wages" data-value={/^\$[\d,]+ wages$/.test(wages) ? Number(wages.replace(/[^\d]/g, '')) * 100 : 'unknown'} data-target={target ?? 'unknown'}>{wages}{target ? <span style={{ color: k.muted }}> of ${Math.round(target / 100).toLocaleString('en-AU')}</span> : null}</span></>}</>}</span>
    </footer>
  </>
}
