'use client'
import { useEffect, useRef, useState } from 'react'
import { ensureMotionStyles } from './motion-css'

/**
 * MICRO-10 · 08 SEARCH EXPAND — a 44px search icon that opens into a full input and puts the cursor
 * in it. Escape (or the icon again) closes it when empty and returns focus to the icon; with text in
 * it, it stays open. 16px input text so iOS does not zoom. Reduced motion: opens instantly.
 */
export interface SearchExpandProps {
  value: string
  onChange: (v: string) => void
  onSubmit?: (v: string) => void
  label?: string
  placeholder?: string
  /** Open width in px (clamped to the viewport on phones). */
  width?: number
  defaultOpen?: boolean
}

export function SearchExpand({ value, onChange, onSubmit, label = 'Search', placeholder = 'Search…', width = 220, defaultOpen = false }: SearchExpandProps) {
  const [open, setOpen] = useState(defaultOpen || value.length > 0)
  const input = useRef<HTMLInputElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => { ensureMotionStyles() }, [])
  const openIt = () => { setOpen(true); setTimeout(() => input.current?.focus(), 0) }
  const closeIt = () => { if (value) return; setOpen(false); btn.current?.focus() }
  return (
    <span className="mx-search" data-open={open ? 'true' : 'false'} style={{ ['--mx-w' as string]: width + 'px' }} role="search">
      <button ref={btn} type="button" className="mx-search-btn mx-focus" aria-label={open ? 'Close ' + label.toLowerCase() : label} aria-expanded={open}
        onClick={() => (open ? closeIt() : openIt())}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Z" /></svg>
      </button>
      <input ref={input} className="mx-search-input" type="search" aria-label={label} placeholder={placeholder} value={value}
        tabIndex={open ? 0 : -1} aria-hidden={!open || undefined}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); if (value) onChange(''); else closeIt() }
          if (e.key === 'Enter' && onSubmit) { e.preventDefault(); onSubmit(value) }
        }} />
    </span>
  )
}
export default SearchExpand
