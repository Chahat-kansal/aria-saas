'use client'
/** CX-APP-2 — the owner's one screen for the app customers order in. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ExternalLink, Plus, Sparkles, X } from 'lucide-react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { SLIDE_COLOURS, type CxApp, type HomeSlide } from '@/lib/cx/app-doc'
import { foodPicture } from '@/lib/cx/food-picture'
import { drinkLook } from '@/lib/cx/drink-look'
import { ItemStarts, type StartsData } from './ItemStarts'

interface Data {
  app: CxApp; out: string[]; slug: string | null; name: string
  products: Array<{ id: string; name: string; description: string | null; price: number; image_url: string | null; status: string | null }>
  groups: StartsData['groups']; options: StartsData['options']; links: StartsData['links']
  rewards: Array<{ id: string; label: string; cost: number }>
}
const panel: React.CSSProperties = { background: 'var(--bg-surface, rgba(255,255,255,0.04))', border: '1px solid var(--divider)', borderRadius: 16, padding: 20, marginBottom: 18 }
const input: React.CSSProperties = { width: '100%', minHeight: 44, background: 'var(--bg-base)', border: '1px solid var(--divider)', borderRadius: 10, padding: '10px 12px', fontSize: 16, color: 'var(--text-primary)', fontFamily: 'inherit', boxSizing: 'border-box' }
const btn: React.CSSProperties = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid var(--divider)', background: 'transparent', color: 'var(--text-primary)', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }
const main: React.CSSProperties = { ...btn, background: '#2D5240', color: '#fff', border: '1px solid #2D5240' }
const small: React.CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: '4px 0 14px' }

function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} style={{ width: 52, height: 44, padding: 0, border: 'none', background: 'none', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1, flexShrink: 0 }}>
      <span style={{ display: 'block', width: 48, height: 28, borderRadius: 14, background: on ? '#2D5240' : 'rgba(127,127,127,0.4)', position: 'relative', transition: 'background 180ms' }}><span style={{ position: 'absolute', top: 3, left: 3, width: 22, height: 22, borderRadius: 11, background: '#fff', transform: on ? 'translateX(20px)' : 'none', transition: 'transform 180ms' }} /></span>
    </button>
  )
}
function Head({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', justifyContent: 'space-between' }}><div style={{ minWidth: 0 }}><h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>{title}</h2><p style={small}>{children}</p></div>{aside}</div>
}

export default function CustomerAppPage() {
  const [d, setD] = useState<Data | null>(null), [said, setSaid] = useState(''), [busy, setBusy] = useState('')
  const [home, setHome] = useState<CxApp['home']>({ on: false, season: '', slides: [] })
  const [every, setEvery] = useState(5), [rewards, setRewards] = useState<string[]>([]), [amounts, setAmounts] = useState('')
  const [group, setGroup] = useState(''), [item, setItem] = useState(''), [words, setWords] = useState<Record<string, string>>({})

  const fill = useCallback((app: CxApp) => { setHome(app.home); setEvery(app.card.every); setRewards(app.card.rewards); setAmounts(app.gifts.amounts.join(', ')) }, [])
  const read = useRead<Data>('/api/cx-app'), filled = useRef(false)
  useEffect(() => {
    const got = read.data
    if (!got) return
    setD(got)
    // The forms are filled once. Reading again after a save must not wipe what is half typed in another part.
    if (!filled.current) { filled.current = true; fill(got.app); setGroup(got.groups.find(x => got.options.some(o => o.group_id === x.id))?.id ?? '') }
  }, [read.data, fill])

  const save = async (what: string, patch: object, done: string) => {
    setBusy(what); setSaid('')
    const res = await saveFetch('/api/cx-app', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
    setBusy('')
    if (!res.ok) return false
    const got = await res.json() as { app: CxApp; out: string[] }
    setD(x => (x ? { ...x, app: got.app, out: got.out } : x)); setSaid(done)
    if (what === 'home') setHome(got.app.home); if (what === 'card') { setEvery(got.app.card.every); setRewards(got.app.card.rewards) } if (what === 'gifts') setAmounts(got.app.gifts.amounts.join(', '))
    return true
  }
  const propose = async () => {
    setBusy('propose'); setSaid('')
    const res = await saveFetch('/api/cx-app/propose', { method: 'POST', alone: true })
    setBusy('')
    if (!res.ok) return
    const got = await res.json() as { home: CxApp['home'] }
    setHome({ ...got.home, on: home.on }); setSaid('Aria has written a draft below. Change anything you like, then save it.')
  }

  // Only items the app can draw have parts to describe.
  const drawable = useMemo(() => (d?.products ?? []).filter(p => {
    const gs = d!.links.filter(l => l.product_id === p.id).map(l => l.group_id)
    return drinkLook(p.name, []) || foodPicture(p, d!.groups.filter(g => gs.includes(g.id)).map(g => g.name), [], d!.options.filter(o => gs.includes(o.group_id)))
  }), [d])
  const parts = useMemo(() => {
    const p = d?.products.find(x => x.id === item)
    if (!d || !p) return []
    const gs = d.links.filter(l => l.product_id === p.id).map(l => l.group_id), opts = d.options.filter(o => gs.includes(o.group_id))
    const look = drinkLook(p.name, []), pic = look ? null : foodPicture(p, d.groups.filter(g => gs.includes(g.id)).map(g => g.name), opts, opts)
    return Array.from(new Set((look?.layers ?? pic?.layers ?? []).map(l => l.label)))
  }, [d, item])
  useEffect(() => { setWords(Object.fromEntries(parts.map(p => [p, d?.app.notes[item]?.[p.toLowerCase()] ?? '']))) }, [parts, item]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!d && read.error) return <div style={{ padding: 24 }}><p style={{ color: 'var(--text-primary)' }}>{read.error}</p><button style={btn} onClick={() => void read.reload()}>Try again</button></div>
  if (!d) return <div style={{ padding: 24, color: 'var(--text-secondary)' }} role="status">Loading your customer app…</div>
  const slide = (i: number, patch: Partial<HomeSlide>) => setHome(h => ({ ...h, slides: h.slides.map((s, n) => (n === i ? { ...s, ...patch } : s)) }))
  const move = (i: number, by: number) => setHome(h => { const s = [...h.slides]; const [x] = s.splice(i, 1); s.splice(i + by, 0, x!); return { ...h, slides: s } })
  const withPhoto = d.products.filter(p => p.image_url), free = withPhoto.filter(p => !home.slides.some(s => s.product_id === p.id))
  const amountList = amounts.split(/[,\s]+/).map(Number).filter(n => Number.isInteger(n) && n >= 5 && n <= 500)
  const changedLength = !!d.app.card.since && every !== d.app.card.every

  return (
    <div style={{ padding: '20px 16px 80px', maxWidth: 860, margin: '0 auto', color: 'var(--text-primary)' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 18 }}>
        <div><h1 style={{ fontSize: 26, fontWeight: 700, margin: 0 }}>Customer app</h1><p style={{ ...small, margin: '4px 0 0' }}>What customers see when they order from their phone.</p></div>
        {d.slug && <a href={'/' + d.slug} target="_blank" rel="noreferrer" style={{ ...btn, textDecoration: 'none' }}><ExternalLink size={16} aria-hidden /> Open your app</a>}
      </div>
      <p role="status" style={{ minHeight: 22, margin: '0 0 10px', fontSize: 14, fontWeight: 600 }}>{said}</p>

      <section style={panel}>
        <Head title="Run out today" >Switch an option off when the kitchen runs out. It disappears from the picture and from every online menu, and comes back by itself tomorrow.</Head>
        {d.options.length === 0 ? <p style={small}>Options like milks and toppings will appear here once your menu has them.</p> : <>
          <select aria-label="Which options" value={group} onChange={e => setGroup(e.target.value)} style={{ ...input, marginBottom: 6 }}>{d.groups.filter(g => d.options.some(o => o.group_id === g.id)).map(g => <option key={g.id} value={g.id}>{g.name}{d.options.some(o => o.group_id === g.id && d.out.includes(o.id)) ? ' (something is out)' : ''}</option>)}</select>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', columnGap: 22 }}>
            {d.options.filter(o => o.group_id === group).map(o => { const out = d.out.includes(o.id); return (
              <div key={o.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 50, borderTop: '1px solid var(--divider)' }}><span style={{ fontSize: 15 }}>{o.name}{out && <span style={{ color: '#BA7517', fontWeight: 600 }}> · out today</span>}</span>
                <Switch on={!out} disabled={busy === 'out'} label={o.name + ' is available'} onChange={v => void save('out', { out: { option_id: o.id, out: !v } }, v ? o.name + ' is back on.' : o.name + ' is off until tomorrow.')} /></div>) })}
          </div></>}
      </section>

      <section style={panel}>
        <Head title="What each item starts with">Pick an item, then choose what is already in it when a customer opens it, and what costs extra. The till uses the same prices.</Head>
        <ItemStarts d={d} look={{ input, btn, main, small }} Switch={Switch} onSaved={read.reload} />
      </section>

      <section style={panel}>
        <Head title="Seasonal home screen" aside={<Switch on={home.on} disabled={busy === 'home' || (!home.on && !home.slides.length)} label="Seasonal home screen" onChange={v => void save('home', { home: { ...home, on: v } }, v ? 'Your seasonal home screen is live.' : 'Your usual home screen is back.')} />}>Up to six of your own items, one to a page, that customers swipe through. Prices always come from your menu. Sold out items leave by themselves.</Head>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <button style={btn} disabled={!!busy} onClick={() => void propose()}><Sparkles size={16} aria-hidden /> {busy === 'propose' ? 'Aria is choosing…' : 'Let Aria draft this season'}</button>
        </div>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Name of the season<input style={{ ...input, marginTop: 6 }} maxLength={30} value={home.season} onChange={e => setHome({ ...home, season: e.target.value })} placeholder="Summer" /></label>
        {home.slides.map((s, i) => { const p = d.products.find(x => x.id === s.product_id); return (
          <div key={s.product_id} style={{ display: 'flex', gap: 14, borderTop: '1px solid var(--divider)', padding: '14px 0', flexWrap: 'wrap' }}>
            <div style={{ width: 92, height: 116, borderRadius: 14, background: s.colour, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p?.image_url && <img src={p.image_url} alt="" style={{ width: '88%', height: '88%', objectFit: 'contain' }} />}
            </div>
            <div style={{ flex: '1 1 260px', minWidth: 0, display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}><b style={{ flex: 1, fontSize: 15 }}>{p ? p.name + ' · $' + (Number(p.price) || 0).toFixed(2) : 'No longer on your menu'}</b>
                <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} style={{ ...btn, padding: 0, width: 44, justifyContent: 'center', border: 'none', opacity: i === 0 ? 0.35 : 1 }}><ArrowUp size={17} /></button>
                <button aria-label="Move down" disabled={i === home.slides.length - 1} onClick={() => move(i, 1)} style={{ ...btn, padding: 0, width: 44, justifyContent: 'center', border: 'none', opacity: i === home.slides.length - 1 ? 0.35 : 1 }}><ArrowDown size={17} /></button>
                <button aria-label={'Take ' + (p?.name ?? 'it') + ' off'} onClick={() => setHome(h => ({ ...h, slides: h.slides.filter((_, n) => n !== i) }))} style={{ ...btn, padding: 0, width: 44, justifyContent: 'center', border: 'none' }}><X size={17} /></button></div>
              <input aria-label="Headline" style={input} maxLength={40} value={s.headline} placeholder="Headline" onChange={e => slide(i, { headline: e.target.value })} />
              <input aria-label="One line about it" style={input} maxLength={110} value={s.line} placeholder="One line about it" onChange={e => slide(i, { line: e.target.value })} />
              <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>{SLIDE_COLOURS.map(c => <button key={c} aria-label={'Colour ' + c} aria-pressed={c === s.colour} onClick={() => slide(i, { colour: c })} style={{ width: 40, height: 44, padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}><span style={{ display: 'block', width: 26, height: 26, margin: '0 auto', borderRadius: 13, background: c, boxShadow: c === s.colour ? '0 0 0 3px var(--bg-base), 0 0 0 5px var(--text-primary)' : 'none' }} /></button>)}</div>
            </div>
          </div>) })}
        {home.slides.length < 6 && (free.length ? <select aria-label="Add an item" value="" onChange={e => { const id = e.target.value; if (id) setHome(h => ({ ...h, slides: [...h.slides, { product_id: id, headline: '', line: '', colour: SLIDE_COLOURS[h.slides.length % SLIDE_COLOURS.length]! }] })) }} style={{ ...input, margin: '10px 0 14px' }}><option value="">Add an item…</option>{free.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select> : <p style={small}>{withPhoto.length ? '' : 'Items with a photo can go here. Add photos to your menu first.'}</p>)}
        <button style={main} disabled={!!busy || !home.slides.length} onClick={() => void save('home', { home }, home.on ? 'Saved. Customers see it now.' : 'Saved. Switch it on when you are ready.')}>{busy === 'home' ? 'Saving…' : 'Save the home screen'}</button>
      </section>

      <section style={panel}>
        <Head title="What each part is">Customers can take an item apart in the app. Write a line about a part, like where it comes from, and they see it there. Leave the rest empty.</Head>
        {drawable.length === 0 ? <p style={small}>Drinks, burgers, toasties, wraps, bowls and salads will appear here once they are on your menu.</p> : <>
          <select aria-label="Which item" value={item} onChange={e => setItem(e.target.value)} style={{ ...input, marginBottom: 12 }}><option value="">Choose an item…</option>{drawable.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          {parts.map(p => <label key={p} style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>{p}<input style={{ ...input, marginTop: 6 }} maxLength={140} value={words[p] ?? ''} onChange={e => setWords(w => ({ ...w, [p]: e.target.value }))} /></label>)}
          {parts.length > 0 && <button style={main} disabled={!!busy} onClick={() => void save('notes', { notes: { product_id: item, words } }, 'Saved. It shows when customers take it apart.')}>{busy === 'notes' ? 'Saving…' : 'Save these words'}</button>}</>}
      </section>

      <section style={panel}>
        <Head title="Visit card with a scratch panel" aside={<Switch on={d.app.card.on} disabled={!!busy || (!d.app.card.on && !rewards.length)} label="Visit card" onChange={v => void save('card', { card: { on: v, every, rewards } }, v ? 'The visit card is on. Visits count from now.' : 'The visit card is off. Nobody loses what they have.')} />}>Each visit adds a picture of what the customer had. A full card shows a scratch panel with a reward from your own list, given as the points it costs, so your till takes it as usual.</Head>
        {d.rewards.length === 0 ? <p style={small}>Add a reward customers can buy with points in <a href="/pos/loyalty" style={{ color: 'inherit' }}>Loyalty</a> first. It will then be offered here.</p> : <>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Visits to fill a card<input type="number" min={2} max={20} style={{ ...input, marginTop: 6, maxWidth: 140, display: 'block' }} value={every} onChange={e => setEvery(Math.max(2, Math.min(20, Math.round(Number(e.target.value) || 5))))} /></label>
          {changedLength && <p style={{ ...small, color: '#BA7517' }}>A different length starts everyone on a new card, so half full cards begin again.</p>}
          <p style={{ fontSize: 13, fontWeight: 600, margin: '0 0 6px' }}>Rewards, in this order</p>
          <p style={{ ...small, marginTop: 0 }}>The first full card gives the first one, the second card the second, and then it starts over. It is the same for everyone, so there is no luck in it.</p>
          {rewards.map((id, i) => { const r = d.rewards.find(x => x.id === id); return <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, borderTop: '1px solid var(--divider)' }}><span style={{ flex: 1, fontSize: 15 }}>{i + 1}. {r ? r.label + ' · ' + r.cost + ' points' : 'A reward that is switched off (skipped)'}</span><button aria-label="Take it off" onClick={() => setRewards(x => x.filter(y => y !== id))} style={{ ...btn, border: 'none', padding: 0, width: 44, justifyContent: 'center' }}><X size={17} /></button></div> })}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0 16px' }}>{d.rewards.filter(r => !rewards.includes(r.id)).map(r => <button key={r.id} style={btn} onClick={() => setRewards(x => [...x, r.id])}><Plus size={15} aria-hidden /> {r.label}</button>)}</div>
          <button style={main} disabled={!!busy || !rewards.length} onClick={() => void save('card', { card: { on: d.app.card.on, every, rewards } }, 'Saved.')}>{busy === 'card' ? 'Saving…' : 'Save the card'}</button></>}
      </section>

      <section style={panel}>
        <Head title="Gift cards in the app" aside={<Switch on={d.app.gifts.on} disabled={!!busy || !amountList.length} label="Gift cards in the app" onChange={v => void save('gifts', { gifts: { on: v, amounts: amountList } }, v ? 'Customers can now buy gift cards in the app.' : 'Gift cards are off in the app. Cards already sold still work.')} />}>Customers pay by card, then send the link themselves. It unwraps on the other person’s phone, and your till takes the code like any gift card. Each one lasts at least three years, as Australian law asks. The money arrives with your other online payments.</Head>
        <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Amounts in whole dollars<input style={{ ...input, marginTop: 6 }} value={amounts} onChange={e => setAmounts(e.target.value)} placeholder="10, 25, 50, 100" inputMode="numeric" /></label>
        <button style={main} disabled={!!busy || !amountList.length || amountList.length > 6} onClick={() => void save('gifts', { gifts: { on: d.app.gifts.on, amounts: amountList } }, 'Saved.')}>{busy === 'gifts' ? 'Saving…' : 'Save the amounts'}</button>
      </section>

      <section style={panel}>
        <Head title="How busy you are" aside={<Switch on={d.app.pulse.on} disabled={!!busy} label="How busy you are" onChange={v => void save('pulse', { pulse: { on: v } }, v ? 'Your community page can now say how busy you are.' : 'Your community page no longer says how busy you are.')} />}>When this is on, your community page says if you are busier or quieter than usual right now. Aria compares the last hour’s completed sales with the same hour on the same day in earlier weeks. Customers never see a number. With under four weeks of sales at that hour, or only a few sales, it says nothing.</Head>
      </section>

      <section style={{ ...panel, marginBottom: 0 }}>
        <Head title="Shops nearby" aside={<Switch on={d.app.nearby.on} disabled={!!busy} label="Shops nearby" onChange={v => void save('nearby', { nearby: { on: v } }, v ? 'Your shop is listed now.' : 'Your shop is no longer listed, and no other shop shows in your app.')} />}>When this is on, your shop shows in the apps of other shops within about 5 km that also switched it on, and they show in yours, on the customer’s wallet page. They may sell what you sell.</Head>
      </section>
    </div>
  )
}
