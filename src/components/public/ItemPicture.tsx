/**
 * EXTERNAL-LINKS — an item with no photo. Every page drew a coffee cup, on a shiraz and a chopping board too.
 * The item's own first letter is true in any kind of shop, and looks chosen rather than missing.
 */
export function ItemLetter({ name, dark = false, size = 40, radius = 0 }: { name: string; dark?: boolean; size?: number; radius?: number }) {
  const letter = (name.match(/[\p{L}\p{N}]/u)?.[0] ?? '•').toUpperCase()
  return (
    <span aria-hidden="true" style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', borderRadius: radius,
      background: dark ? 'linear-gradient(145deg, #2a2c24 0%, #1d1f19 100%)' : 'linear-gradient(145deg, #f1f4e6 0%, #dde6da 100%)',
      color: dark ? 'rgba(217,245,78,0.75)' : '#2D5240',
      fontFamily: "'Cormorant', var(--font-display, Georgia), serif", fontStyle: 'italic', fontWeight: 600, fontSize: size, lineHeight: 1, userSelect: 'none',
    }}>
      {letter}
    </span>
  )
}
