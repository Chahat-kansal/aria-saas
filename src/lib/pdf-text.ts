/**
 * MIND-1 — the words in a PDF, one way for the whole app.
 *
 * Both readers called pdf-parse the way version 1 worked. Version 2 is a class, and on Vercel it also stopped at
 * "DOMMatrix is not defined" (its canvas package is not in the bundle), so no PDF text was read there: not a file
 * the owner attached, not the ones Aria made and wanted to check. Reading text never draws, so a plain stand-in
 * for the drawing type is enough.
 */
class NoDraw { a = 1; b = 0; c = 0; d = 1; e = 0; f = 0 }

export async function pdfText(bytes: Buffer | Uint8Array, opts: { maxPages?: number } = {}): Promise<{ text: string; pages: string[]; total: number }> {
  const g = globalThis as unknown as Record<string, unknown>
  g.DOMMatrix ??= NoDraw; g.Path2D ??= NoDraw; g.ImageData ??= NoDraw
  // The reading half, imported by name so the bundle holds it (the library looks for it as a loose file otherwise).
  // @ts-expect-error — shipped without types
  g.pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
  const { PDFParse } = await import('pdf-parse')
  const p = new PDFParse({ data: new Uint8Array(bytes) })
  try {
    const r = await p.getText({ pageJoiner: '', ...(opts.maxPages ? { first: opts.maxPages } : {}) })
    const pages = r.pages.map(x => x.text)
    return { text: pages.join('\n\n'), pages, total: r.total }
  } finally { await p.destroy() }
}
