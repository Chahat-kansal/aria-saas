'use client'
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { clampCrop, firstCrop, MAX_ZOOM, MIN_ZOOM, place, readEdges, type Crop } from '@/lib/brand/crop'
import { fitInk, inkRgba, toInk } from '@/lib/brand/ink'
import { CatchInput } from '@/components/catch'
import { ShopLogo } from './ShopLogo'

/** MS-BRAND (M82-2) — add, crop and remove the shop's logo. The one place it is set. */
const SIDE = 1024, VIEW = 260, MAX_BYTES = 5 * 1024 * 1024
const btn = (main = false): CSSProperties => ({ minHeight: 44, padding: '0 16px', borderRadius: 9, border: main ? 'none' : '1px solid var(--divider)', background: main ? '#2D5240' : 'transparent', color: main ? '#fff' : 'var(--text-primary)', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' })
const small: CSSProperties = { fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 }

function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, crop: Crop, side: number) {
  canvas.width = canvas.height = side
  const g = canvas.getContext('2d')!
  g.fillStyle = crop.background; g.fillRect(0, 0, side, side)
  g.imageSmoothingQuality = 'high'
  const p = place(crop, img.naturalWidth, img.naturalHeight, side)
  g.drawImage(img, p.x, p.y, p.w, p.h)
}

export default function LogoEditor() {
  const { business, refreshBusiness } = useBusinessContext()
  const read = useRead<{ name: string; logo_url: string | null; receipt_url: string | null; can_edit: boolean }>('/api/settings/business/logo', { what: 'your logo' })
  const [img, setImg] = useState<HTMLImageElement | null>(null), [crop, setCrop] = useState<Crop | null>(null), [own, setOwn] = useState('#ffffff')
  const [busy, setBusy] = useState(false), [asking, setAsking] = useState(false), [error, setError] = useState(''), [said, setSaid] = useState('')
  const [noInk, setNoInk] = useState(false)
  // What was just saved, until the page has read it back.
  const [saved, setSaved] = useState<{ logo: string | null } | null>(null)
  const bid = business?.id
  useEffect(() => { setSaved(null); setImg(null); setCrop(null) }, [bid]) // another shop chosen in the menu
  const view = useRef<HTMLCanvasElement>(null), paper = useRef<HTMLCanvasElement>(null), pick = useRef<HTMLInputElement>(null), box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; from: Crop } | null>(null)
  const logo = saved ? saved.logo : read.data?.logo_url ?? null, name = read.data?.name ?? business?.name ?? '', can = read.data?.can_edit !== false

  // "Add your logo" on other pages opens settings at this box.
  const ready = !read.loading
  useEffect(() => { if (ready && window.location.hash === '#logo') box.current?.scrollIntoView({ block: 'center' }) }, [ready])

  const paint = useCallback(() => {
    if (!img || !crop) return
    if (view.current) draw(view.current, img, crop, VIEW * 2)
    if (paper.current) {
      const c = document.createElement('canvas'); draw(c, img, crop, 512)
      const found = toInk(c.getContext('2d')!.getImageData(0, 0, 512, 512).data, 512, 512), ink = found && fitInk(found, 360, 160)
      setNoInk(!ink)
      if (ink) { paper.current.width = ink.width; paper.current.height = ink.height; paper.current.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(inkRgba(ink)), ink.width, ink.height), 0, 0) }
    }
  }, [img, crop])
  useEffect(() => { const f = requestAnimationFrame(paint); return () => cancelAnimationFrame(f) }, [paint])

  function choose(file: File | undefined) {
    setError(''); setSaid(''); setAsking(false)
    if (!file) return
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setError('Use a PNG, JPG or WebP picture.'); return }
    if (file.size > MAX_BYTES) { setError('That picture is over 5 MB. Choose a smaller one.'); return }
    const url = URL.createObjectURL(file), el = new Image()
    el.onload = () => {
      URL.revokeObjectURL(url)
      if (!el.naturalWidth) { setError('That file could not be opened.'); return }
      const k = Math.min(1, 200 / Math.max(el.naturalWidth, el.naturalHeight)), w = Math.max(2, Math.round(el.naturalWidth * k)), h = Math.max(2, Math.round(el.naturalHeight * k))
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(el, 0, 0, w, h)
      const first = firstCrop(el.naturalWidth, el.naturalHeight, readEdges(g.getImageData(0, 0, w, h).data, w, h))
      setOwn(first.background); setImg(el); setCrop(first)
      if (Math.max(el.naturalWidth, el.naturalHeight) < 300) setSaid('This picture is small, so it may look soft. A bigger one will be sharper.')
    }
    el.onerror = () => { URL.revokeObjectURL(url); setError('That file could not be opened.') }
    el.src = url
  }

  const stop = () => { setImg(null); setCrop(null); setError(''); setSaid('') }

  async function save() {
    if (!img || !crop) return
    setBusy(true); setError(''); setSaid('')
    const c = document.createElement('canvas'); draw(c, img, crop, SIDE)
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'))
    const type = blob && blob.size > MAX_BYTES ? await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.92)) : blob // a photo can be big as a PNG
    if (!type) { setBusy(false); setError('The logo could not be prepared on this device. Try another picture.'); return }
    const form = new FormData(); form.append('file', type, 'logo')
    const r = await saveFetch('/api/settings/business/logo', { method: 'POST', body: form, inline: true })
    const d = await r.json().catch(() => ({})) as { error?: string; logo_url?: string }
    setBusy(false)
    if (!r.ok) { setError(d.error ?? 'The logo was not saved. Try again.'); return }
    stop(); setSaved({ logo: d.logo_url ?? null }); setSaid('Saved. It is on your pages and receipts now. The till picks it up next time it opens.')
    await Promise.all([read.reload(), refreshBusiness()])
  }

  async function remove() {
    setBusy(true); setError('')
    const r = await saveFetch('/api/settings/business/logo', { method: 'DELETE', inline: true })
    const d = await r.json().catch(() => ({})) as { error?: string }
    setBusy(false); setAsking(false)
    if (!r.ok) { setError(d.error ?? 'The logo was not removed. Try again.'); return }
    setSaved({ logo: null }); setSaid('Removed. Your name shows in its place.')
    await Promise.all([read.reload(), refreshBusiness()])
  }

  const nudge = (dx: number, dy: number) => setCrop(c => c && clampCrop({ ...c, x: c.x + dx, y: c.y + dy }))

  return (
    <div id="logo" ref={box} data-logo-editor style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <div style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 5, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Logo</div>
        <p style={small}>Shown to customers on receipts, your menu and store, bookings, the customer app and links you share.</p>
      </div>
      <CatchInput label="Your logo" busy={busy} ref={pick} accept="image/png,image/jpeg,image/webp" hidden aria-label="Choose a logo picture" onChange={e => { choose(e.target.files?.[0]); e.target.value = '' }} />

      {img && crop ? (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
            <div style={{ width: VIEW, maxWidth: '100%' }}>
              <div role="group" tabIndex={0} aria-label="Your logo in its square. Drag it, or use the arrow keys, to move it."
                onKeyDown={e => { const m = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key]; if (m) { e.preventDefault(); nudge(m[0], m[1]) } }}
                onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: crop } }}
                onPointerMove={e => { const d = drag.current; if (!d || d.id !== e.pointerId) return; const s = e.currentTarget.clientWidth || VIEW; setCrop(c => c && clampCrop({ ...c, x: d.from.x + (e.clientX - d.x) / s, y: d.from.y + (e.clientY - d.y) / s })) }}
                onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
                style={{ position: 'relative', aspectRatio: '1', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--divider)', cursor: 'grab', touchAction: 'none' }}>
                <canvas ref={view} data-logo-crop style={{ width: '100%', height: '100%', display: 'block' }} />
                {/* Many pages show it in a circle: what is outside this line is cut off there. */}
                <span aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: '50%', boxShadow: '0 0 0 1px rgba(255,255,255,.85), 0 0 0 200px rgba(0,0,0,.18)', pointerEvents: 'none' }} />
              </div>
              <p style={{ ...small, marginTop: 8 }}>Drag to move. Keep it inside the circle.</p>
            </div>
            <div style={{ flex: '1 1 220px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label style={{ fontSize: 13, fontWeight: 600 }}>Size
                <input type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01} value={crop.zoom} onChange={e => setCrop(clampCrop({ ...crop, zoom: Number(e.target.value) }))} style={{ display: 'block', width: '100%', height: 44, accentColor: '#2D5240' }} />
              </label>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Behind it</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {[...new Map([['#ffffff', 'White'], ['#0a0a0a', 'Black'], ...(['#ffffff', '#0a0a0a'].includes(own) ? [] : [[own, 'From the logo']])] as Array<[string, string]>)].map(([colour, word]) => (
                    <button key={colour} type="button" aria-pressed={crop.background === colour} onClick={() => setCrop({ ...crop, background: colour })} style={{ ...btn(), display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: crop.background === colour ? 700 : 500, borderColor: crop.background === colour ? '#7FB897' : 'var(--divider)' }}>
                      <span aria-hidden style={{ width: 18, height: 18, borderRadius: 5, background: colour, border: '1px solid rgba(127,127,127,.6)' }} />{word}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>On a printed receipt</div>
                <div style={{ background: '#fff', borderRadius: 8, padding: 12, border: '1px solid var(--divider)', display: 'flex', justifyContent: 'center' }}>
                  <canvas ref={paper} data-logo-paper hidden={noInk} style={{ maxWidth: 160, maxHeight: 64, display: noInk ? 'none' : 'block' }} />
                  {noInk && <span style={{ fontSize: 13, color: '#333' }}>There is nothing to print here yet.</span>}
                </div>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" onClick={() => void save()} disabled={busy || noInk} style={{ ...btn(true), opacity: busy || noInk ? 0.6 : 1 }}>{busy ? 'Saving…' : 'Save logo'}</button>
            <button type="button" onClick={() => pick.current?.click()} disabled={busy} style={btn()}>Choose another</button>
            <button type="button" onClick={stop} disabled={busy} style={btn()}>Cancel</button>
          </div>
        </>
      ) : read.loading ? <p style={small}>Loading…</p> : read.error ? (
        <p role="alert" style={small}>{read.error} <button type="button" onClick={() => void read.reload()} style={{ ...btn(), marginLeft: 8 }}>Try again</button></p>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
          <ShopLogo src={logo} size={72} style={{ border: '1px solid var(--divider)' }} fallback={<span style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontSize: 24, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{name}</span>} />
          {can ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button type="button" onClick={() => pick.current?.click()} style={btn(!logo)}>{logo ? 'Change logo' : 'Add your logo'}</button>
            {logo && !asking && <button type="button" onClick={() => setAsking(true)} style={btn()}>Remove</button>}
            {logo && asking && <>
              <button type="button" onClick={() => void remove()} disabled={busy} style={{ ...btn(), borderColor: '#c0392b' }}>{busy ? 'Removing…' : 'Yes, remove it'}</button>
              <button type="button" onClick={() => setAsking(false)} disabled={busy} style={btn()}>Keep it</button>
            </>}
          </div> : <p style={small}>Only the owner can change the logo.</p>}
        </div>
      )}
      {error && <p role="alert" style={{ ...small, color: '#ef4444' }}>{error}</p>}
      {said && <p role="status" style={small}>{said}</p>}
    </div>
  )
}
