'use client'
/** POS-1 — stands where a settings form will be until the saved values are here. */
export default function SettingsWait({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <div role="status" style={{ padding: 24, fontSize: 15, color: 'var(--text-primary)' }}>
      {failed ? <>Your saved settings could not be loaded. <button type="button" onClick={onRetry} style={{ minHeight: 44, padding: '0 16px', marginLeft: 8, borderRadius: 10, border: '1px solid currentColor', background: 'none', color: 'inherit', fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>Try again</button></> : 'Loading your settings…'}
    </div>
  )
}
