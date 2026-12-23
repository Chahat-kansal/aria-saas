'use client'
/** TEAM-3 — the plain light look of the pages people without a login open: jobs and an applicant's own page. */
export const T = { ink: '#1F2A24', muted: '#4F5E55', bg: '#F4F7F5', card: '#FFFFFF', line: '#D5DED8', green: '#2D5240', red: '#A32020' }
export const pField: React.CSSProperties = { width: '100%', minHeight: 48, borderRadius: 10, border: '1px solid #9fb0a6', background: '#fff', color: T.ink, padding: '8px 12px', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', marginTop: 5, display: 'block' }
export const pLab: React.CSSProperties = { display: 'block', fontSize: 15, fontWeight: 600, marginTop: 14 }
export const pText: React.CSSProperties = { fontSize: 15.5, lineHeight: 1.55, margin: '10px 0' }
export const pCard: React.CSSProperties = { background: T.card, border: '1px solid ' + T.line, borderRadius: 16, padding: 16, marginTop: 12 }
export const Go = ({ children, quiet, ...r }: React.ButtonHTMLAttributes<HTMLButtonElement> & { quiet?: boolean }) => <button type="button" {...r} style={{ width: '100%', minHeight: 50, marginTop: 12, borderRadius: 12, border: quiet ? '1.5px solid #9fb0a6' : 'none', background: quiet ? 'transparent' : T.green, color: quiet ? T.ink : '#fff', fontSize: 16.5, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', opacity: r.disabled ? 0.5 : 1 }}>{children}</button>
export const Shell = ({ children }: { children: React.ReactNode }) => <main style={{ minHeight: '100vh', background: T.bg, color: T.ink, fontFamily: 'Inter, system-ui, sans-serif' }}><div style={{ maxWidth: 560, margin: '0 auto', padding: '22px 16px 80px' }}>{children}</div></main>
export const Pick = ({ on, name, onPick, children }: { on: boolean; name: string; onPick: () => void; children: React.ReactNode }) => (
  <label style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '11px 14px', minHeight: 48, boxSizing: 'border-box', border: `1.5px solid ${on ? T.green : T.line}`, borderRadius: 12, marginTop: 8, cursor: 'pointer', fontSize: 15.5, lineHeight: 1.45, background: on ? '#EEF5F0' : '#fff' }}>
    <input type="radio" name={name} checked={on} onChange={onPick} style={{ width: 22, height: 22, accentColor: T.green, flexShrink: 0, margin: 0 }} /><span>{children}</span>
  </label>
)
