'use client'
import { useState } from 'react'
import {
  ToggleSquash, HoldToConfirm, useTabPill, SkeletonHandoff, SkeletonLines, ProgressButton, SearchExpand,
  LiquidHeart, LiquidBurst, magnetic, originPop, velocityTilt,
} from '@/components/motion'

/**
 * MICRO-10 — the motion library's demo page: all ten micro-interactions, live, on one screen.
 * Nothing here touches data — every action is local state. Turn on "Reduce motion" in the OS to see
 * each one fall back to an instant change.
 */
const card: React.CSSProperties = { background: '#fff', border: '1px solid rgba(45,82,64,.12)', borderRadius: 16, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }
const h2: React.CSSProperties = { margin: 0, fontSize: 15, color: '#2D5240', fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic' }
const sub: React.CSSProperties = { margin: 0, fontSize: 12, color: '#475467' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 18px', borderRadius: 12, border: 'none', background: '#2D5240', color: '#fff', fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: 'Inter, system-ui, sans-serif' }
const ghost: React.CSSProperties = { ...btn, background: 'transparent', color: '#2D5240', border: '1px solid rgba(45,82,64,.25)' }

export default function MotionDemoPage() {
  const [on, setOn] = useState(true)
  const [held, setHeld] = useState(0)
  const [tab, setTab] = useState(0)
  const [loading, setLoading] = useState(false)
  const [menu, setMenu] = useState(false)
  const [q, setQ] = useState('')
  const [liked, setLiked] = useState(false)
  const [thumb, setThumb] = useState(false)
  const pill = useTabPill<HTMLDivElement>(tab)
  const tabs = ['Today', 'Week', 'Month']

  return (
    <main style={{ padding: 16, maxWidth: 760, margin: '0 auto', fontFamily: 'Inter, system-ui, sans-serif', color: '#101828' }}>
      <h1 style={{ ...h2, fontSize: 22 }}>Motion — Aria’s micro-interactions</h1>
      <p style={{ ...sub, margin: '4px 0 16px' }}>All ten, live. With “Reduce motion” on in your phone or computer settings, every one changes instantly instead.</p>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
        <section style={card}><h2 style={h2}>01 Toggle squash</h2><p style={sub}>Settings → Capabilities, Channels.</p>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ToggleSquash checked={on} onChange={setOn} label="Demo switch" /> {on ? 'On' : 'Off'}</span></section>

        <section style={card}><h2 style={h2}>02 Hold to confirm</h2><p style={sub}>Approve money proposals; delete account. Tap twice also works.</p>
          <HoldToConfirm onConfirm={() => setHeld(n => n + 1)} style={btn}>Hold to approve</HoldToConfirm>
          <span style={sub} role="status">Confirmed {held} time{held === 1 ? '' : 's'}</span></section>

        <section style={card}><h2 style={h2}>03 Magnetic button</h2><p style={sub}>Ask’s send button and primary buttons — mouse only.</p>
          <button ref={magnetic} style={btn} type="button">Send ↑</button></section>

        <section style={card}><h2 style={h2}>04 Tab pill glide</h2><p style={sub}>Ask rooms, Quick/Think, owner domain chips, Settings tabs.</p>
          <div ref={pill} role="tablist" style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 999, background: 'rgba(45,82,64,.06)' }}>
            {tabs.map((t, i) => <button key={t} role="tab" aria-selected={tab === i} onClick={() => setTab(i)} type="button"
              style={{ minHeight: 44, flex: 1, borderRadius: 999, border: 'none', background: tab === i ? '#2D5240' : 'transparent', color: tab === i ? '#fff' : '#2D5240', fontWeight: 600, cursor: 'pointer' }}>{t}</button>)}
          </div></section>

        <section style={card}><h2 style={h2}>05 Skeleton handoff</h2><p style={sub}>Dashboard live tiles; Ask while Aria is thinking.</p>
          <SkeletonHandoff loading={loading} skeleton={<SkeletonLines n={3} />}><p style={{ margin: 0, fontSize: 14 }}>Takings today are in. The content lands exactly where the placeholder was.</p></SkeletonHandoff>
          <button type="button" style={ghost} onClick={() => { setLoading(true); setTimeout(() => setLoading(false), 1400) }}>Reload</button></section>

        <section style={card}><h2 style={h2}>06 Button to progress</h2><p style={sub}>Download my data; Refresh figures on a document.</p>
          <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ProgressButton style={btn} onRun={() => new Promise(r => setTimeout(r, 1200))} workingLabel="Preparing…" successLabel="Downloaded">⬇ Export</ProgressButton>
            <ProgressButton style={ghost} onRun={async () => { await new Promise(r => setTimeout(r, 900)); return false }}>Try a failure</ProgressButton>
          </span></section>

        <section style={card}><h2 style={h2}>07 Origin-aware menu</h2><p style={sub}>Ask’s export menu, @/ suggestions, Share sheet.</p>
          <span style={{ position: 'relative', alignSelf: 'flex-start' }}>
            <button type="button" style={ghost} aria-expanded={menu} onClick={() => setMenu(v => !v)}>⋯ More</button>
            {menu && <div ref={originPop} role="menu" style={{ position: 'absolute', top: 50, left: 0, background: '#fff', borderRadius: 12, boxShadow: '0 12px 32px rgba(16,24,40,.16)', padding: 6, minWidth: 200, zIndex: 5 }}>
              {['Markdown (.md)', 'Document (.html)', 'Print or save as PDF'].map(x => <button key={x} role="menuitem" type="button" onClick={() => setMenu(false)} style={{ display: 'block', width: '100%', minHeight: 44, textAlign: 'left', border: 'none', background: 'transparent', padding: '0 10px', cursor: 'pointer' }}>{x}</button>)}
            </div>}
          </span></section>

        <section style={card}><h2 style={h2}>08 Search expand</h2><p style={sub}>Your threads; the dashboard search.</p>
          <SearchExpand value={q} onChange={setQ} label="Search threads" placeholder="Search your conversations…" /></section>

        <section style={card}><h2 style={h2}>09 Velocity tilt</h2><p style={sub}>Documents, recipes, skills. Flick across it.</p>
          <div ref={velocityTilt} style={{ height: 110, borderRadius: 16, background: 'linear-gradient(135deg,#2D5240,#7FB897)', color: '#fff', padding: 14, fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 18 }}>Weekly takings report</div></section>

        <section style={card}><h2 style={h2}>10 Liquid heart</h2><p style={sub}>Favourites in Studio; 👍 on an answer.</p>
          <span style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <LiquidHeart liked={liked} onToggle={setLiked} label="Favourite" size={28} />
            <button type="button" aria-pressed={thumb} aria-label="Good answer" onClick={() => setThumb(v => !v)} style={{ position: 'relative', minWidth: 44, minHeight: 44, borderRadius: 22, border: '1px solid rgba(45,82,64,.2)', background: thumb ? 'rgba(127,184,151,.25)' : '#fff', cursor: 'pointer', fontSize: 18 }}>👍<LiquidBurst active={thumb} /></button>
          </span></section>
      </div>
    </main>
  )
}
