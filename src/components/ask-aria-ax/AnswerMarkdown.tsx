'use client'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { segmentFigures, answerSurfaceInput, type ProvenanceInput, type FigureSegment } from '@/lib/aria/figure-provenance'
import { formatComputedAt } from '@/lib/aria/figure-receipt'
import { stabiliseStreamingMarkdown } from '@/lib/aria/markdown-stream'
import { toClipboardMarkdown } from '@/lib/aria/copy-markdown'
import { linkifyAppPaths, isAppPath } from '@/lib/aria/answer-app-links'
// PARITY-RESEARCH P2 — web citations drawn as source chips.
import { webSourceLabel, webSourceHost } from '@/lib/aria/search/web-chip'
import { AriaArtifact } from '@/components/aria/AriaArtifact'
import {
  parseAriaResponse, reportArtifactParseFailures, hasArtifact,
} from '@/lib/aria/artifact-segments'

/**
 * S1 PHASE 8 — RENDERING AN ANSWER.
 *
 * Aria answers with numbers and lists constantly, and pipes-and-dashes made the whole product read
 * broken. This renders real markdown: tables as tables, code with a copy button, headings, lists.
 *
 * ── THE LIBRARY, AND WHY ───────────────────────────────────────────────────────────────────────
 * react-markdown 9 + remark-gfm 4, both ALREADY dependencies of this repo — no new supply chain.
 *
 * SANITISATION: react-markdown does not render raw HTML unless `rehype-raw` is added. It is not
 * added, and a test asserts it never is. So a `<script>` in model output is not "sanitised away" —
 * it is never HTML in the first place; it arrives as text and React escapes it. That is a stronger
 * guarantee than a filter, because there is no allowlist to get wrong.
 *
 * ── PROVENANCE OUTRANKS RENDERING ──────────────────────────────────────────────────────────────
 * The sprint is explicit: if rendering breaks provenance, provenance wins. So figures are not
 * segmented over the raw string and then handed to a parser — they are wrapped INSIDE every
 * text-bearing element the parser produces, table cells included. A number in a table keeps its
 * truth tier and its click-to-source exactly as one in a paragraph does.
 */

export interface AnswerMarkdownProps {
  text: string
  streaming?: boolean
  provenance?: ProvenanceInput
  /** Stable prefix so each figure's open/closed state is unique across messages. */
  idPrefix: string
  openSrc: string | null
  onToggleSrc: (id: string | null) => void
}

/** Replace the plain strings inside a rendered element with provenance-aware figure spans. */
function useFigureWrapper(
  provenance: ProvenanceInput,
  idPrefix: string,
  openSrc: string | null,
  onToggleSrc: (id: string | null) => void,
) {
  /**
   * TRUST-1 — figure ids are keyed by the element's SOURCE OFFSET, not a counter that restarted at 0
   * inside every element. Before this, the first figure in a <strong> and the first in its parent
   * <p> were both `prefix:0`, so tapping one opened both panels (found by rendering the component,
   * see RUN-TRUST-1.md). The offset comes from react-markdown's own AST and is stable across renders.
   */
  return useCallback((children: ReactNode, node?: { position?: { start?: { offset?: number } } }): ReactNode => {
    const at = node?.position?.start?.offset ?? 'n'
    let counter = 0
    const walk = (node: ReactNode): ReactNode => {
      if (typeof node === 'string') {
        const segs = segmentFigures(node, provenance)
        // no figures worth marking — return the string untouched so React can keep it as text
        if (!segs.some(s => s.kind === 'figure' && s.tier !== 'plain')) return node
        return segs.map((s, i) => {
          if (s.kind === 'text' || s.tier === 'plain') return <span key={i}>{s.text}</span>
          const id = idPrefix + ':' + at + ':' + (counter++)
          const open = openSrc === id
          return (
            <span key={i} className="ax-fig">
              <span
                className={FIG_CLASS[s.tier ?? 'verified']}
                role="button"
                tabIndex={0}
                aria-expanded={open}
                aria-label={s.tier === 'untraced' ? s.text + ', not traced to your records' : s.text + ', show where this came from'}
                onClick={() => onToggleSrc(open ? null : id)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggleSrc(open ? null : id) }
                }}
              >{s.text}</span>
              {open && (s.source || s.reason) && <FigurePanel seg={s} />}
            </span>
          )
        })
      }
      if (Array.isArray(node)) return node.map((n, i) => <span key={i}>{walk(n)}</span>)
      return node
    }
    return walk(children)
  }, [provenance, idPrefix, openSrc, onToggleSrc])
}

/**
 * TRUST-1 — FACT-STAMPED NUMBERS. Four treatments, each with its own look:
 *   verified  — blue underline (unchanged)        estimated — amber underline (unchanged)
 *   untraced  — dotted grey underline, muted ink. Tapping says WHY it could not be traced.
 * `untraced` is only produced because this renderer opts in (`markUntraced`), and never while the
 * answer is still streaming — the provenance arrives with the finished answer, so flagging early
 * would flash every number grey and then blue.
 */
const FIG_CLASS: Record<string, string> = {
  verified: 'n2', estimated: 'n2 est', untraced: 'n2 unk', plain: 'n2',
}

function FigurePanel({ seg }: { seg: FigureSegment }) {
  if (seg.tier === 'untraced') {
    return (
      <span className="src on unk" role="note">
        <b>Not traced</b> · {seg.reason}
      </span>
    )
  }
  const r = seg.receipt
  return (
    <span className={seg.tier === 'estimated' ? 'src on est' : 'src on'} role="note">
      <b>Where this came from</b> · {seg.source}
      {r && (
        <span className="ax-rcpt">
          <span className="ax-rcpt-row"><i>Source</i><span>{r.source}</span></span>
          <span className="ax-rcpt-row"><i>Window</i><span>{r.window ?? 'as at the time below'}</span></span>
          <span className="ax-rcpt-row"><i>Computed</i><span>{formatComputedAt(r.computedAt)}</span></span>
        </span>
      )}
      {seg.evidence && <LedgerRows evidence={seg.evidence} />}
    </span>
  )
}

type LedgerRow = { source_id: string; tool_name: string; row_count: number | null; computed_at: string; result_preview: string; result_truncated: boolean; query_text: string | null }

/**
 * BRAIN-3 P2 — the rows behind a figure, read from the evidence ledger for THIS turn on request
 * (GET /api/aria/evidence, owner-scoped). Three honest states: loading · the rows · "not recorded".
 * The ledger is written off the answer path, so a tap in the first second can find nothing yet —
 * that is said, and the owner can try again; it is never shown as an empty proof.
 */
function LedgerRows({ evidence }: { evidence: NonNullable<FigureSegment['evidence']> }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'none' | 'error'>('idle')
  const [rows, setRows] = useState<LedgerRow[]>([])
  const load = useCallback(async (e: { stopPropagation(): void }) => {
    e.stopPropagation()
    setState('loading')
    try {
      const qs = new URLSearchParams({ turn_id: evidence.turnId })
      for (const id of evidence.sourceIds) qs.append('source_id', id)
      const res = await fetch('/api/aria/evidence?' + qs.toString())
      if (!res.ok) { setState('error'); return }
      const body = await res.json() as { rows?: LedgerRow[] }
      const got = Array.isArray(body.rows) ? body.rows : []
      setRows(got)
      setState(got.length ? 'done' : 'none')
    } catch { setState('error') }
  }, [evidence])

  if (state === 'idle' || state === 'error' || state === 'none') {
    return (
      <span className="ax-rcpt">
        {state === 'none' && <span className="ax-rcpt-row"><i>Rows</i><span>Not recorded yet for this answer. Try again in a moment.</span></span>}
        {state === 'error' && <span className="ax-rcpt-row"><i>Rows</i><span>Could not load the rows just now.</span></span>}
        <span className="ax-rcpt-row" role="button" tabIndex={0} onClick={load}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void load(e) } }}>
          <i>Rows</i><span><u>{state === 'idle' ? 'Show the rows behind this' : 'Try again'}</u></span>
        </span>
      </span>
    )
  }
  if (state === 'loading') return <span className="ax-rcpt"><span className="ax-rcpt-row"><i>Rows</i><span>Loading…</span></span></span>
  return (
    <span className="ax-rcpt">
      {rows.map(r => (
        <span key={r.source_id} className="ax-rcpt-row">
          <i>{r.tool_name}</i>
          <span>
            {r.row_count != null ? `${r.row_count} row${r.row_count === 1 ? '' : 's'} · ` : ''}{formatComputedAt(r.computed_at)}
            <code style={{ display: 'block', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 160, overflow: 'auto', fontSize: 11 }}>
              {r.result_preview.slice(0, 1200)}{r.result_preview.length > 1200 || r.result_truncated ? ' …' : ''}
            </code>
          </span>
        </span>
      ))}
    </span>
  )
}

function CodeBlock({ children }: { children: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const source = useMemo(() => extractText(children), [children])
  const copy = useCallback(async () => {
    try { await navigator.clipboard.writeText(source); setCopied(true) } catch { setCopied(false) }
  }, [source])

  return (
    <div className="ax-code">
      <button className="ax-code-copy" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      {/* react-markdown already hands <pre> a <code> child. Wrapping it in a second <code>
          produced nested elements — caught by rendering it, not by reading it. */}
      <pre>{children}</pre>
    </div>
  )
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node
  if (typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    return extractText((node as { props: { children?: ReactNode } }).props.children)
  }
  return ''
}

export default function AnswerMarkdown({
  text, streaming, provenance, idPrefix, openSrc, onToggleSrc,
}: AnswerMarkdownProps) {
  // TRUST-1 — this surface opts into the honest flag and count matching; Works keeps the old contract.
  const effective = useMemo<ProvenanceInput>(
    () => answerSurfaceInput(provenance, Boolean(streaming)),
    [provenance, streaming],
  )
  const wrap = useFigureWrapper(effective, idPrefix, openSrc, onToggleSrc)

  /**
   * S9 PHASE 3 — ARTIFACTS RENDER HERE NOW, NOT ONLY ON `/classic`.
   *
   * Before this, an answer containing `<aria_artifact …>` printed its raw tag and JSON on the
   * default surface — the one every navigation entry point has sent owners to since S5. The
   * capability existed; it was just on the page nobody is routed to.
   *
   * WHILE STREAMING, ARTIFACTS ARE NOT SPLIT OUT. A half-arrived `<aria_artifact>` tag has no
   * closing tag yet, so the regex would not match it and the partial JSON would flash as prose
   * before becoming a chart. Streaming text renders as markdown (its existing behaviour, entirely
   * unchanged) and the artifacts appear when the answer settles. That is the same reasoning
   * stabiliseStreamingMarkdown already applies to half-written tables.
   */
  const parsed = useMemo(
    () => (streaming || !hasArtifact(text) ? null : parseAriaResponse(text)),
    [text, streaming],
  )

  // Telemetry, never during render: an effect fires once per distinct malformed payload.
  useEffect(() => {
    if (parsed?.failures.length) reportArtifactParseFailures(parsed.failures)
  }, [parsed])

  const source = useMemo(
    // ASK-MOBILE-3 (B) — "(/pos/products)" becomes a tappable "open Products" link, not raw prose.
    () => stabiliseStreamingMarkdown(linkifyAppPaths(toClipboardMarkdown(text)), Boolean(streaming)),
    [text, streaming],
  )

  if (parsed) {
    return (
      <div className="ax-md">
        {parsed.segments.map((seg, i) => seg.kind === 'artifact'
          ? <AriaArtifact key={i} type={seg.type} title={seg.title} data={seg.data} />
          : (
            <AnswerMarkdown
              key={i}
              text={seg.content}
              provenance={provenance}
              idPrefix={idPrefix + ':s' + i}
              openSrc={openSrc}
              onToggleSrc={onToggleSrc}
            />
          ))}
      </div>
    )
  }

  return (
    <div className="ax-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // NO rehype-raw. Model output is never treated as HTML, so there is nothing to sanitise.
        components={{
          p: ({ children, node }) => <p>{wrap(children, node)}</p>,
          li: ({ children, node }) => <li>{wrap(children, node)}</li>,
          td: ({ children, node }) => <td>{wrap(children, node)}</td>,
          th: ({ children, node }) => <th>{wrap(children, node)}</th>,
          strong: ({ children, node }) => <strong>{wrap(children, node)}</strong>,
          em: ({ children, node }) => <em>{wrap(children, node)}</em>,
          h1: ({ children, node }) => <h4>{wrap(children, node)}</h4>,
          h2: ({ children, node }) => <h4>{wrap(children, node)}</h4>,
          h3: ({ children, node }) => <h5>{wrap(children, node)}</h5>,
          table: ({ children }) => <div className="ax-tablewrap"><table>{children}</table></div>,
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          a: ({ children, href }) => isAppPath(href)
            // ASK-MOBILE-3 (B) — a link to one of the app's own pages (allowlisted roots only, see
            // answer-app-links.ts) navigates in place, like any other link inside the app.
            ? <a href={href} className="ax-applink">{children}</a>
            : webSourceLabel(children, href) !== null
            // PARITY-RESEARCH P2 — a web citation ([Source: Title](https://…)) is a source chip: it says
            // "web" and the site, carries the page title on hover, and opens the page in a new tab.
            ? (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="ax-webchip" title={webSourceLabel(children, href) ?? undefined}>
                <span className="ax-webchip-k">web</span>{webSourceHost(href)}
              </a>
            )
            : (
              // Model-supplied links open in a new tab and cannot reach back into the app.
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
            ),
        }}
      >{source}</ReactMarkdown>
    </div>
  )
}

