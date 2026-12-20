'use client'
import type { CSSProperties, InputHTMLAttributes } from 'react'
import { formatAuDate } from '@/lib/date-au'

/**
 * FIX-ROUND-3B Phase 6 — a date picker that always READS dd/mm/yyyy (phone audit row 66).
 *
 * The real native <input type="date"> sits on top, fully transparent, so a tap still opens the
 * phone's own calendar and the value stays ISO `yyyy-mm-dd` (nothing that reads it changes). Only
 * what the owner sees is drawn underneath in Australian order. Keyboard focus shows on the wrapper.
 */
type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'style' | 'value'> & {
  value: string
  /** Applied to the visible box (padding, border, background, colour, font size). */
  style?: CSSProperties
  placeholder?: string
}

export function AuDateInput({ value, style, className, placeholder = 'dd/mm/yyyy', onClick, ...rest }: Props) {
  const shown = formatAuDate(value)
  return (
    <span
      className={'au-date' + (className ? ' ' + className : '')}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', ...style }}
    >
      <span aria-hidden style={{ pointerEvents: 'none', whiteSpace: 'nowrap', opacity: shown ? 1 : 0.55, fontStyle: shown ? 'normal' : 'italic' }}>
        {shown || placeholder}
      </span>
      <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ pointerEvents: 'none', opacity: 0.6, flexShrink: 0 }}>
        <rect x="3" y="5" width="18" height="16" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="8" y1="3" x2="8" y2="7" /><line x1="16" y1="3" x2="16" y2="7" />
      </svg>
      <input
        {...rest}
        type="date"
        value={value}
        onClick={e => {
          // Desktop Chrome only opens the calendar from its own icon; open it from anywhere on the box.
          try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.() } catch { /* not allowed here — the native tap still works */ }
          onClick?.(e)
        }}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 0, padding: 0, margin: 0 }}
      />
    </span>
  )
}
