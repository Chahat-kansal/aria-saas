// BRIEF-FIX-1 (BUG 2) — the one shared format contract between briefing generation and every
// briefing surface that shows plain single-line text (card titles, recommendation titles/
// descriptions, anywhere a label or short string is rendered, not a formatted paragraph).
//
// Full-prose surfaces (AriaBriefingCard's briefing body) render markdown-lite properly instead —
// that's an existing feature (bold spans, "Heading:" blocks), now extended to also handle literal
// "#"/"##"/"###" headings (see parseBriefing() in AriaBriefingCard.tsx). This function is for every
// OTHER surface: those must never show raw markdown syntax at all, so it strips markdown down to
// plain text rather than trying to render it.
//
// Safe to import from both server routes and 'use client' components — no server-only imports.
export function stripMarkdownToPlainText(text: string): string {
  if (!text) return text
  return text
    // ASK-SETUP-FIX — a markdown link keeps its words, never its syntax: "[Add products](/pos)"
    // printed raw in a plain-text block is what the owner saw. Images likewise keep their alt text.
    .replace(/!?\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')                     // heading markers
    .replace(/\*\*(.+?)\*\*/g, '$1')                  // bold (**text**)
    .replace(/__(.+?)__/g, '$1')                      // bold (__text__)
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1$2')  // italic (*text*), not part of **
    // italic (_text_), not part of __ — and only at word edges, so snake_case (pos_sales_total) survives
    .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')                      // inline code
    // FIX-ROUND-5 P5 (audit U1) — UNPAIRED markers: a reply cut mid-bold left "**Do that now…" on the
    // card. Paired spans are already gone above, so any ** / __ left is syntax with no partner; a lone *
    // hugging a word, and any backtick, likewise. "2 * 3" (spaced) and snake_case survive.
    .replace(/\*\*|__/g, '')
    .replace(/(^|\s)\*(?=\S)|(?<=\S)\*(?=\s|$|[.,;:!?])/g, '$1')
    .replace(/`+/g, '')
    .replace(/\n+/g, ' ')                             // single-line context — collapse all breaks
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * ASK-SETUP-FIX — the same contract for a plain-text BLOCK that keeps its line breaks (the `text`
 * and `lead` blocks render one paragraph per line). Each line goes through
 * `stripMarkdownToPlainText`, so there is one definition of "plain", not two; list markers at the
 * start of a line are dropped too, because the block draws its own paragraphs.
 */
export function markdownToPlainLines(text: string): string {
  if (!text) return text
  return text
    .split('\n')
    // FIX-HONESTY-1 — a horizontal rule ("---", "***", "___") is pure syntax with no words: the BAS
    // accountant summary printed a literal "---" line to the owner. Dropped, not rendered.
    .filter(line => !/^\s*([-*_])(\s*\1){2,}\s*$/.test(line))
    // …and a blockquote marker ("> ") keeps its words, never its ">".
    .map(line => stripMarkdownToPlainText(line.replace(/^\s*>+\s?/, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')))
    .join('\n')
}
