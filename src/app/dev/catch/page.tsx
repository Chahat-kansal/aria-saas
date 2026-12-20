'use client'
// DEV ONLY — CATCH-1 demo: every way a file reaches Aria, on one page. Drag a file anywhere,
// paste one (⌘V), or tap a pad. Nothing here uploads — each input just shows what its own
// onChange received, the way every real site's handler does.
import { useState } from 'react'
import { CatchInput } from '@/components/catch'

function Row({ title, children, got }: { title: string; children: React.ReactNode; got: string | null }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 16, borderRadius: 18, background: 'rgba(127,184,151,0.06)' }}>
      <b style={{ fontSize: 14 }}>{title}</b>
      {children}
      <span style={{ fontSize: 12, opacity: 0.7 }}>{got ? 'onChange received: ' + got : 'Nothing yet'}</span>
    </section>
  )
}

export default function CatchDemoPage() {
  const [photo, setPhoto] = useState<string | null>(null)
  const [csv, setCsv] = useState<string | null>(null)
  const [doc, setDoc] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const names = (l: FileList | null) => Array.from(l ?? []).map(f => f.name + ' (' + f.size + ' B)').join(', ')

  return (
    <main style={{ minHeight: '100vh', padding: '32px 16px', background: '#0e1612', color: '#eaf5ee', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic', fontWeight: 500, fontSize: 30, margin: 0 }}>Aria catches it</h1>
        <p style={{ opacity: 0.7, fontSize: 14, margin: 0 }}>Drag any file onto this page, paste a screenshot, or tap a pad. No dialogs, no Browse… boxes.</p>

        <Row title="A photo (pad — the site used to show a raw input)" got={photo}>
          <CatchInput accept="image/*" label="Product photo" onChange={e => setPhoto(names(e.target.files))} />
        </Row>

        <Row title="A CSV (hidden input, the site's own button)" got={csv}>
          <CsvButton onFiles={setCsv} />
        </Row>

        <Row title="An invoice that uploads slowly, then fails (busy + error drive the card)" got={doc}>
          <CatchInput accept="image/*,.pdf" label="Invoice" busy={busy} error={err} onChange={e => {
            setDoc(names(e.target.files)); setErr(null); setBusy(true)
            setTimeout(() => { setBusy(false); setErr('Failed to fetch') }, 1600)
          }} />
        </Row>
      </div>
    </main>
  )
}

function CsvButton({ onFiles }: { onFiles: (s: string) => void }) {
  const [el, setEl] = useState<HTMLInputElement | null>(null)
  return (
    <div>
      <CatchInput ref={setEl} accept=".csv,text/csv" label="Customer CSV" style={{ display: 'none' }} onChange={e => onFiles(Array.from(e.target.files ?? []).map(f => f.name).join(', '))} />
      <button type="button" onClick={() => el?.click()} style={{ minHeight: 44, padding: '0 16px', borderRadius: 12, border: 0, background: '#2D5240', color: '#eaf5ee', fontWeight: 600 }}>↑ Import CSV</button>
    </div>
  )
}
