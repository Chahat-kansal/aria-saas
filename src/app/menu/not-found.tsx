// EXTERNAL-1 — a customer with an old menu or order link was told to go "Back to dashboard".
export default function MenuNotFound() {
  return (
    <main style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fafafa', color: '#0a0a0a', fontFamily: "'Outfit', 'Inter', system-ui, sans-serif", padding: 24, textAlign: 'center' }}>
      <div style={{ maxWidth: 340 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 8px' }}>We could not find that</h1>
        <p style={{ fontSize: 15, lineHeight: 1.5, color: '#4b5563', margin: 0 }}>This menu or order link may be old or mistyped. Please scan the code again, or ask the staff.</p>
      </div>
    </main>
  )
}
