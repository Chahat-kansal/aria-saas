// PARITY-9 — the one state an outsider sees for a link that is unknown, revoked or expired (HTTP 404).
// It never says which, so a revoked link reveals nothing about the item it used to show.
export default function SharedNotFound() {
  return (
    <main style={{ minHeight: '100vh', color: '#1a1a1a', background: '#F7F5EF', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Inter, system-ui, sans-serif', padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 360 }}>
        <h1 style={{ color: '#2D5240', fontSize: 20, margin: '0 0 8px', fontFamily: 'var(--font-fraunces, Fraunces), Georgia, serif', fontStyle: 'italic' }}>This link isn&apos;t available</h1>
        <p style={{ color: '#475467', fontSize: 14, margin: 0 }}>It may have expired or been turned off by the person who shared it.</p>
      </div>
    </main>
  )
}
