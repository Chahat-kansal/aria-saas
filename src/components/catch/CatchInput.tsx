'use client'

/**
 * CATCH-1 — <CatchInput>: the drop-in for every `<input type="file">` in Aria.
 *
 * Swap `<input type="file" … />` for `<CatchInput … />` and nothing about the site changes:
 *  - the REAL native input is still rendered (keyboard + screen readers + `required` + forms work),
 *    the ref still points at it, `ref.current.files` still holds the files, and the site's own
 *    `onChange` — with its own upload endpoint and validation — runs exactly as before (RULE 0).
 *  - what changes is how a file ARRIVES: any click that would have opened the grey system picker
 *    (the site's own button calling `ref.current.click()`, a wrapping <label>, a `htmlFor` label)
 *    opens Aria's tray instead; a file dragged anywhere on the page, or pasted, is caught by Aria
 *    and handed to this input; every catch becomes a card with progress, a plain-words error with
 *    retry, and one smart next step.
 *  - a site that showed the raw input on screen (the "Browse…" box) gets Aria's catch pad instead.
 */
import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState, useSyncExternalStore, type InputHTMLAttributes } from 'react'
import { catchStore, register, update, openTray, latestCardFor, patchCard, deliver, takeHandoff, leaderId } from './catch-store'
import { describeAccept, plainError } from './catch-core'
import CatchStage from './CatchStage'

export interface CatchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** What this input is for, in the owner's words ("Product photo", "Customer CSV"). */
  label?: string
  /** On a page with several inputs, a drop with no clear home goes here first. */
  primary?: boolean
  /** The site's own "uploading…" flag: the card's ring fills while it is true. */
  busy?: boolean
  /** The site's own upload error: shown on the card in plain words, with Retry. */
  error?: string | null
  /** Ask's composer: a next step fills this box instead of moving to Ask. */
  onSuggest?: (text: string) => void
  /** Words on the catch pad, when the site showed the raw input. */
  padText?: string
}

const SR_STYLE = { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0, opacity: 0 } as const

function wantsHidden(p: CatchInputProps): boolean {
  if (p.hidden) return true
  const cls = String(p.className ?? '')
  if (/(^|\s)(hidden|sr-only)(\s|$)/.test(cls)) return true
  const st = p.style as { display?: string } | undefined
  return st?.display === 'none'
}

const CatchInput = forwardRef<HTMLInputElement, CatchInputProps>(function CatchInput(props, ref) {
  const { label, primary, busy, error, onSuggest, padText, className, style, hidden, onChange, onClick, ...rest } = props
  void className; void style; void hidden
  const id = 'ci' + useId().replace(/[^a-z0-9]/gi, '')
  const inputRef = useRef<HTMLInputElement | null>(null)
  const bypass = useRef(false)
  const [picked, setPicked] = useState<string | null>(null)
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement)
  const accept = String(rest.accept ?? '')
  const name = label || (rest['aria-label'] as string | undefined) || ('Add ' + describeAccept(accept))
  const isHidden = wantsHidden(props)
  const disabledRef = useRef(!!rest.disabled)
  disabledRef.current = !!rest.disabled

  // Register with the page so a drop or paste anywhere can find this input.
  useEffect(() => register({
    id, accept, multiple: !!rest.multiple, label: name, primary: !!primary,
    input: () => inputRef.current, disabled: () => disabledRef.current, onSuggest,
  }), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { update(id, { accept, multiple: !!rest.multiple, label: name, primary: !!primary, onSuggest }) }, [id, accept, rest.multiple, name, primary, onSuggest])

  // A file another page handed over ("Log it as a bill?") lands here when this page opens.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const files = takeHandoff({ accept }, window.location.pathname)
    if (!files) return
    const t = setTimeout(() => deliver(id, files, null, { hasBusy: busy !== undefined }), 60)
    return () => clearTimeout(t)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  // The site's own progress / error drive the card's ring and its words.
  const wasBusy = useRef(false)
  useEffect(() => {
    const c = latestCardFor(id)
    if (busy) { wasBusy.current = true; if (c && c.state !== 'error') patchCard(c.id, { state: 'catching' }); return }
    if (wasBusy.current && c && c.state === 'catching' && !error) patchCard(c.id, { state: 'caught' })
    wasBusy.current = false
  }, [busy, id, error])
  useEffect(() => {
    if (!error) return
    const c = latestCardFor(id)
    if (c && Date.now() - c.at < 5 * 60_000) patchCard(c.id, { state: 'error', error: plainError(error) })
  }, [error, id])

  const leader = useSyncExternalStore(catchStore.subscribe, () => leaderId() === id, () => false)

  const handleClick = useCallback((e: React.MouseEvent<HTMLInputElement>) => {
    onClick?.(e)
    if (e.defaultPrevented || bypass.current) return
    // Whatever asked for the grey system dialog, Aria's tray answers instead.
    e.preventDefault()
    openTray(id)
  }, [id, onClick])

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const fs = Array.from(e.target.files ?? [])
    setPicked(fs.length === 0 ? null : fs.length === 1 ? fs[0].name : fs.length + ' files')
    onChange?.(e)
  }, [onChange])

  /** Open the real system picker (the tray's "Files" tile). */
  const openNative = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    bypass.current = true
    try { el.click() } finally { bypass.current = false }
  }, [])

  useEffect(() => {
    const el = inputRef.current as (HTMLInputElement & { __catchOpenNative?: () => void }) | null
    if (el) el.__catchOpenNative = openNative
  }, [openNative])

  return (
    <>
      <input
        {...rest}
        ref={inputRef}
        id={rest.id}
        type="file"
        tabIndex={-1}
        aria-label={name}
        data-catch={id}
        style={SR_STYLE}
        onClick={handleClick}
        onChange={handleChange}
      />
      {!isHidden && (
        <button
          type="button"
          className="ac-pad"
          aria-label={name + (picked ? ' — ' + picked + ' added' : '')}
          aria-disabled={rest.disabled ? true : undefined}
          onClick={() => { if (!rest.disabled) openTray(id) }}
        >
          <span className="ac-pad-orb" aria-hidden="true" />
          <span className="ac-pad-t">
            <b>{picked ?? (padText || name)}</b>
            <span>{picked ? 'Caught — tap to change' : 'Drop it anywhere, paste it, or tap'}</span>
          </span>
        </button>
      )}
      {leader && <CatchStage />}
    </>
  )
})

export default CatchInput
