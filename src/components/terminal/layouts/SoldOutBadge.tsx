/** TILL-FIX-1 P1 — the same two words on every till layout. */
export function SoldOutBadge({ corner = true }: { corner?: boolean }) {
  return (
    <span style={{
      ...(corner ? { position: 'absolute' as const, top: 6, right: 6, zIndex: 2 } : {}),
      fontSize: 10, padding: '2px 7px', borderRadius: 99, background: '#3A1F1F', color: '#F0A9A9', fontWeight: 700, whiteSpace: 'nowrap',
    }}>Sold out</span>
  )
}
