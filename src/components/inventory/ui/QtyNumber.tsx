'use client'
/**
 * EXTERNAL-LINKS — the big number between − and + can be typed. Counting 240 cans meant 240 taps.
 * Empty while typing is allowed; leaving it empty puts the last number back.
 */
import { useEffect, useState } from 'react'

export function QtyNumber({ value, min = 0, max = 99999, size = 44, label, onChange }: { value: number; min?: number; max?: number; size?: number; label: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => { setText(t => (Number(t) === value && t !== '' ? t : String(value))) }, [value])
  return (
    <input
      aria-label={label} inputMode="numeric" pattern="[0-9]*" value={text}
      onFocus={e => e.target.select()}
      onChange={e => {
        const t = e.target.value.replace(/\D/g, '').slice(0, 5)
        setText(t)
        if (t !== '') onChange(Math.min(max, Math.max(min, Number(t))))
      }}
      onBlur={() => setText(String(value))}
      style={{ font: 'inherit', fontSize: size, fontWeight: 700, width: Math.max(2, text.length) + 1 + 'ch', minWidth: 72, height: size + 18, textAlign: 'center', lineHeight: 1, padding: 0, border: 'none', borderBottom: '2px solid rgba(10,10,10,.25)', background: 'transparent', color: 'inherit', outlineOffset: 4 }}
    />
  )
}
