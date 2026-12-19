'use client'
import { isImageDownload, type TurnDownload } from '@/lib/aria/turn-outputs'

/**
 * ASK-PARITY-1 PHASE 1 — MOVED from the classic page's inline downloads list, so both Ask Aria
 * surfaces render a turn's files (Excel/CSV/PDF/HTML reports) and generated images (posters) the
 * same way. `tone="dark"` is the classic page's exact palette; `tone="light"` is for `.ax-surface`.
 */
const PALETTE = {
  dark: { borderMd: 'rgba(127,184,151,0.22)', sage: '#7FB897', bg: 'rgba(127,184,151,0.06)', chip: 'rgba(127,184,151,0.12)' },
  light: { borderMd: 'rgba(45,82,64,0.25)', sage: '#2D5240', bg: '#FFFFFF', chip: 'rgba(45,82,64,0.08)' },
} as const

export function TurnDownloads({ downloads, tone = 'dark' }: { downloads: TurnDownload[]; tone?: 'dark' | 'light' }) {
  if (!downloads || downloads.length === 0) return null
  const T = PALETTE[tone]
  return (
    <div className="mt-2 space-y-2 w-full">
      {downloads.map((dl, di) => (
        isImageDownload(dl) ? (
          <div key={di} className="rounded-xl overflow-hidden" style={{ border: '1px solid ' + T.borderMd }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={dl.download_url} alt={dl.filename} className="w-full max-w-md" />
            <a href={dl.download_url} download={dl.filename}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: T.bg, color: T.sage, textDecoration: 'none', fontSize: 12 }}>
              <span>🖼 {dl.filename}</span>
              <span style={{ padding: '2px 8px', borderRadius: 5, background: T.chip, fontSize: 11 }}>↓ Download</span>
            </a>
          </div>
        ) : (
          <a key={di} href={dl.download_url} download={dl.filename} target="_blank" rel="noopener"
            style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderRadius: 12, border: '1px solid ' + T.borderMd, background: T.bg, color: T.sage, textDecoration: 'none', fontSize: 13 }}>
            <span style={{ fontSize: 18 }}>{dl.format === 'csv' ? '📄' : dl.format === 'html' || dl.format === 'pdf' ? '📑' : '📊'}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 500 }}>{dl.filename}</div>
              <div style={{ fontSize: 11, opacity: 0.6, marginTop: 1 }}>{dl.rows > 0 ? `${dl.rows} rows · ` : ''}{dl.format === 'html' ? 'open' : 'download'}</div>
            </div>
            <span style={{ fontSize: 12, padding: '3px 8px', borderRadius: 5, background: T.chip }}>↓</span>
          </a>
        )
      ))}
    </div>
  )
}
