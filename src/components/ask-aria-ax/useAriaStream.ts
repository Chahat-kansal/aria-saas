'use client'
import { useCallback, useRef, useState } from 'react'
import { readAriaSse, isEventStream } from '@/lib/aria/ask-sse'
import {
  classifyChatError, stalledError, STREAM_STALL_MS, type ChatError,
} from '@/lib/aria/chat-errors'
import { runWithStallWatchdog, StreamStalled } from '@/lib/aria/stream-watchdog'
import { buildAskRequest } from '@/lib/aria/attach-accept'

/**
 * MS16 PHASE 4 — the client half of streaming.
 *
 * Sends `Accept: text/event-stream` and renders tokens AS THEY ARRIVE. The route answers with the
 * same three event types for every lane, so a fast lane (action planner, inventory agent) simply
 * emits `done` with no tokens and the UI behaves exactly as it did before.
 *
 * FALLS BACK RATHER THAN FAILING: if the response is not an event stream — an older deploy, a
 * proxy that strips the content type, a 4xx — the hook reads it as JSON and returns the same
 * shape. Streaming is an improvement to how an answer arrives, never a new way for it to fail.
 */

export interface AriaStreamResult {
  response?: string
  conversation_id?: string
  intent?: string
  blocks?: unknown[] | null
  followups?: string[]
  action?: Record<string, unknown> | null
  downloads?: Array<{ filename: string; download_url: string; rows: number; format: string }> | null
  tool_calls?: Array<{ name: string; ms: number }>
  used_council?: boolean
  degraded_provider?: boolean
  figures?: unknown
  /**
   * S3 PHASE 1 — the anchors this turn was grounded against. Null/absent on paths that computed
   * none, in which case every figure renders `plain` and claims nothing.
   */
  provenance?: { anchors: number[]; anchorLabels?: Record<string, string> } | null
  [k: string]: unknown
}

export type AriaStage = 'idle' | 'thinking' | 'streaming' | 'done' | 'error' | 'stopped'

export function useAriaStream() {
  const [text, setText] = useState('')
  const [stage, setStage] = useState<AriaStage>('idle')
  const [error, setError] = useState<ChatError | null>(null)
  const [stageLabel, setStageLabel] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // Mirrors `text` for the abort path: state is not readable synchronously inside the catch.
  const textRef = useRef('')
  // Set by the watchdog just before it aborts, so the catch can tell a stall from a user Stop.
  const stalledRef = useRef(false)
  // The last request body, so Retry can resend it verbatim.
  const lastBodyRef = useRef<Record<string, unknown> | null>(null)
  // ASK-PARITY-1 P3 — the last turn's attachments, so Retry resends the files too.
  const lastFilesRef = useRef<File[] | null>(null)

  /**
   * S1 PHASE 1 — STOP GENERATING.
   *
   * Aborting the fetch cancels the request, which the route now propagates into the provider call,
   * so the model actually stops rather than generating on into a closed connection. `send()` below
   * returns the partial instead of throwing, because a stop is not an error.
   */
  const cancel = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setStage('stopped')
  }, [])

  const send = useCallback(async (
    body: Record<string, unknown>,
    onDone?: (r: AriaStreamResult) => void,
    /** ASK-PARITY-1 P3 — chat attachments. Present → multipart, the classic page's request shape. */
    files?: File[] | null,
  ): Promise<AriaStreamResult | null> => {
    const controller = new AbortController()
    abortRef.current = controller
    lastBodyRef.current = body
    lastFilesRef.current = files && files.length > 0 ? files : null
    setText('')
    textRef.current = ''
    setError(null)
    setStage('thinking')
    setStageLabel(null)

    try {
      const req = buildAskRequest(body, files)
      const post = () => fetch('/api/aria/ask', {
        method: 'POST',
        headers: req.headers,
        body: req.body,
        signal: controller.signal,
      })
      // ASK-LOOK-1 — a phone that drops signal as the question is sent fails within moments with a TypeError and
      // nothing reaches Aria (23 Dec: no request in the server log). Try once more after a short pause. A failure
      // after a long wait is not repeated: that question may already be being answered.
      const sentAt = Date.now()
      const res = await post().catch(async (e: unknown) => {
        if (!(e instanceof TypeError) || controller.signal.aborted || Date.now() - sentAt > 5_000) throw e
        await new Promise(r => setTimeout(r, 1_500))
        if (controller.signal.aborted) throw new DOMException('Stopped', 'AbortError')
        return post()
      })

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({})) as { error?: string; message?: string }
        throw new Error(errBody.message ?? errBody.error ?? `Request failed (${res.status})`)
      }

      // ── non-streaming fallback: same shape, no tokens ─────────────────────────────────────
      if (!isEventStream(res)) {
        const payload = await res.json() as AriaStreamResult
        setText(String(payload.response ?? ''))
        setStage('done')
        onDone?.(payload)
        return payload
      }

      // ── the stream ────────────────────────────────────────────────────────────────────────
      // Frame parsing lives in lib/aria/ask-sse.ts, shared with the live Ask Aria page, so the two
      // clients of this stream cannot drift apart (failure pattern #4).
      //
      // S1 PHASE 7 — THE WATCHDOG. A stream that sits in "streaming" forever is the worst failure
      // of the set: no error to read, no button to press, so the owner waits and then reloads and
      // loses the thread. Every frame resets the timer; silence past STREAM_STALL_MS aborts the
      // request and resolves to an ordinary retryable error.
      // S5 PHASE 3 — the SHARED watchdog. This is where it was first built (S1 phase 7); S4 had
      // to write a second copy inline in the old page, so it now lives in one place and both
      // surfaces call it. `stalledRef` still records that a stall (not a user Stop) happened, so
      // the catch below classifies it correctly.
      let result: AriaStreamResult
      try {
        result = await runWithStallWatchdog(controller, kick => readAriaSse<AriaStreamResult>(res, {
          onText: (full) => { kick(); setStage('streaming'); setText(full); textRef.current = full },
          onStage: (_s, label) => { kick(); setStage('thinking'); if (label) setStageLabel(label) },
        }))
      } catch (e) {
        if (e instanceof StreamStalled) stalledRef.current = true
        throw e
      }
      if (typeof result.response === 'string' && result.response.length > 0) setText(result.response)
      setStage('done')
      onDone?.(result)
      return result
    } catch (e) {
      // A stop is a deliberate act, not a failure. Return what streamed so the caller can keep it.
      // But an abort raised BY THE WATCHDOG is a stall, and must surface as a retryable error
      // rather than be mistaken for the owner pressing Stop.
      if ((e as Error).name === 'AbortError' && !stalledRef.current) {
        setStage('stopped')
        return { response: textRef.current, stopped: true, incomplete: true } as AriaStreamResult
      }
      const classified = stalledRef.current ? stalledError() : classifyChatError(e)
      stalledRef.current = false
      setError(classified)
      setStage('error')
      return null
    } finally {
      abortRef.current = null
    }
  }, [])

  /**
   * S1 PHASE 7 — RETRY. Resends the exact last request, so the owner never retypes a question that
   * failed for reasons that were nothing to do with them.
   */
  const retry = useCallback(async (onDone?: (r: AriaStreamResult) => void) => {
    const body = lastBodyRef.current
    if (!body) return null
    return send(body, onDone, lastFilesRef.current)
  }, [send])

  return {
    send, cancel, retry, text, stage, error,
    // ASK-LATENCY-1 — the server's progress words for the council lane ("Looking at your sales…").
    stageLabel,
    isBusy: stage === 'thinking' || stage === 'streaming',
  }
}
