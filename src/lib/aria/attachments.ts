// Attachment processing for multimodal chat
// Converts uploads to Claude-compatible message blocks

import type Anthropic from '@anthropic-ai/sdk'

export interface ParsedAttachment {
  kind: 'image' | 'pdf_text' | 'spreadsheet_text' | 'plain_text'
  filename: string
  mediaType?: string
  base64?: string         // for images
  extracted_text?: string // for PDFs, spreadsheets, text
  bytes: number
  page_count?: number     // for PDFs — used to detect long docs
  row_count?: number      // for spreadsheets — used to detect large datasets
  /**
   * PARITY-3 P1 (E2) — set for a short PDF whose bytes are sent to the model as a native `document`
   * block (Messages API PDF support: text AND page images, so charts and tables are read). The
   * extracted text is still kept on the attachment for every other consumer (connectors, library).
   */
  native_pdf?: boolean
  /** PARITY-3 P1 (E3) — the code-computed facts for a spreadsheet (lib/aria/files/sheet-analysis). */
  computed_facts?: string
}

const MAX_IMAGE_MB = 5
const MAX_PDF_PAGES = 30
const MAX_TEXT_CHARS = 50_000
/**
 * PARITY-3 P1 (E2) — native PDF reading is used up to the same 10-page line the map-reduce path
 * already draws (longer documents keep map-reduce), and up to 10 MB. Anthropic's PDF page (read
 * 21 Dec 2026): ~1,500–3,000 text tokens per page plus ≤1,568 image tokens per page, 100 pages max
 * under a 1M context — so 10 pages is ≤ ~46k input tokens, priced in scripts/ai-cost-model.json.
 */
export const NATIVE_PDF_MAX_PAGES = 10
export const NATIVE_PDF_MAX_BYTES = 10 * 1024 * 1024

export async function parseAttachment(
  file: { name: string; type: string; arrayBuffer: () => Promise<ArrayBuffer> }
): Promise<ParsedAttachment | { error: string }> {
  const buffer = Buffer.from(await file.arrayBuffer())
  const bytes = buffer.byteLength

  // Images
  if (file.type.startsWith('image/')) {
    if (bytes > MAX_IMAGE_MB * 1024 * 1024) return { error: `Image over ${MAX_IMAGE_MB}MB limit` }
    const supported = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
    if (!supported.includes(file.type)) return { error: `Image type not supported. Use JPEG, PNG, WebP, GIF.` }
    return {
      kind: 'image',
      filename: file.name,
      mediaType: file.type,
      base64: buffer.toString('base64'),
      bytes,
    }
  }

  // PDFs
  if (file.type === 'application/pdf') {
    try {
      // pdf-parse v2 ESM
      const pdfModule = await import('pdf-parse')
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfParse = ((pdfModule as any).default ?? pdfModule) as (buf: Buffer, opts?: { max?: number }) => Promise<{ text: string; numpages: number; pages?: string[] }>
      // First pass: count pages (no limit) to decide routing
      const full = await pdfParse(buffer, { max: 0 })
      const pageCount = full.numpages ?? 0

      if (pageCount > 10) {
        // Long doc — extract per-page text for map-reduce processing
        const pages: string[] = []
        for (let p = 1; p <= pageCount; p++) {
          try {
            const pg = await pdfParse(buffer, { max: p })
            pages.push(String(pg.text ?? ''))
          } catch { pages.push('') }
        }
        return {
          kind: 'pdf_text',
          filename: file.name,
          extracted_text: pages.join('\n\n--- PAGE BREAK ---\n\n').slice(0, MAX_TEXT_CHARS),
          bytes,
          page_count: pageCount,
        }
      }

      const result = await pdfParse(buffer, { max: MAX_PDF_PAGES })
      const text = String(result.text ?? '').slice(0, MAX_TEXT_CHARS)
      const native = pageCount > 0 && pageCount <= NATIVE_PDF_MAX_PAGES && bytes <= NATIVE_PDF_MAX_BYTES
      return {
        kind: 'pdf_text',
        filename: file.name,
        extracted_text: text,
        bytes,
        page_count: pageCount,
        ...(native ? { native_pdf: true, mediaType: 'application/pdf', base64: buffer.toString('base64') } : {}),
      }
    } catch (e) {
      return { error: `Could not read PDF: ${String(e)}` }
    }
  }

  // Spreadsheets (xlsx/xls/csv)
  if (
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    file.type === 'application/vnd.ms-excel' ||
    file.type === 'text/csv' ||
    file.name.endsWith('.xlsx') ||
    file.name.endsWith('.xls') ||
    file.name.endsWith('.csv')
  ) {
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(buffer, { type: 'buffer' })
      const sheets: string[] = []
      // PARITY-3 P1 (E3) — every row is analysed in code; the CSV text below is still sent (cut at
      // 10,000 chars per sheet as before) so the model can read labels, but the totals come from here.
      const { analyseRows, formatSheetFacts } = await import('@/lib/aria/files/sheet-analysis')
      const analyses = []
      for (const name of wb.SheetNames.slice(0, 5)) {
        const ws = wb.Sheets[name]
        const csv = XLSX.utils.sheet_to_csv(ws)
        sheets.push(`=== Sheet: ${name} ===\n${csv.slice(0, 10_000)}`)
        analyses.push(analyseRows(name, XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) as Array<Array<string | number | boolean | null>>))
      }
      const facts = formatSheetFacts(file.name, analyses)
      return {
        kind: 'spreadsheet_text',
        filename: file.name,
        extracted_text: (facts + '\n\n' + sheets.join('\n\n')).slice(0, MAX_TEXT_CHARS),
        bytes,
        row_count: analyses.reduce((n, a) => n + a.rows, 0),
        computed_facts: facts,
      }
    } catch (e) {
      return { error: `Could not read spreadsheet: ${String(e)}` }
    }
  }

  // GAPS-1 (E1) — Word (.docx). The old .doc format is a different, binary file: say what to do instead.
  if (file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || /\.docx$/i.test(file.name)) {
    try {
      const { docxText } = await import('@/lib/aria/files/docx-text')
      const text = await docxText(buffer)
      if (!text) return { error: 'That Word file has no text in it (it may only hold pictures).' }
      return { kind: 'plain_text', filename: file.name, extracted_text: text.slice(0, MAX_TEXT_CHARS), bytes }
    } catch (e) {
      console.error('[attachments] docx unreadable:', (e as Error).message)
      return { error: 'Could not read that Word file. Save it again as .docx or PDF and attach it.' }
    }
  }
  if (/\.doc$/i.test(file.name)) return { error: 'That is the old Word format. Save it as .docx or PDF and attach it.' }

  // Plain text / markdown / json
  if (file.type.startsWith('text/') || file.type === 'application/json' || file.name.match(/\.(txt|md|json|log)$/i)) {
    const text = buffer.toString('utf-8').slice(0, MAX_TEXT_CHARS)
    return {
      kind: 'plain_text',
      filename: file.name,
      extracted_text: text,
      bytes,
    }
  }

  return { error: `Unsupported file type: ${file.type || file.name}` }
}

export function buildImageAnalysisPrompt(userMessage: string, imageCount: number): string {
  return `Analyse ${imageCount > 1 ? `all ${imageCount} images` : 'this image'} in full detail.

If it's a RECEIPT or INVOICE: extract every line item, quantity, price, tax, total, vendor, date, invoice number. Return structured data.
If it's a PRODUCT PHOTO: identify the product, brand, condition, any visible pricing or labels.
If it's a SCREENSHOT: read all visible text, identify the app/page, describe any errors or data shown.
If it's a CHART/GRAPH: extract the data points, axes, trends, and what it shows.
If it's HANDWRITTEN: transcribe the text accurately.
If it's a DOCUMENT: extract all text and structure.

Owner's question: "${userMessage}"

Be exhaustive. Extract every number, name, date, and detail visible.`
}

// Convert parsed attachments to Anthropic message content blocks
export function attachmentsToContentBlocks(
  text: string,
  attachments: ParsedAttachment[]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Array<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blocks: Array<any> = []

  // Images first
  for (const att of attachments) {
    if (att.kind === 'image' && att.base64 && att.mediaType) {
      blocks.push({
        type: 'image',
        source: { type: 'base64', media_type: att.mediaType, data: att.base64 },
      })
    }
  }

  // PARITY-3 P1 (E2) — short PDFs go in natively (text + page images: charts and tables are read).
  for (const att of attachments) {
    if (att.kind === 'pdf_text' && att.native_pdf && att.base64) {
      blocks.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: att.base64 },
      })
    }
  }

  // Then text — combining the message + text from extracted documents. A natively-read PDF is NOT
  // pasted a second time as text (it would be paid for twice); it is named so the answer can cite it.
  const docTexts = attachments
    .filter(a => a.kind !== 'image' && (a.extracted_text || (a.native_pdf && a.base64)))
    .map(a => (a.native_pdf && a.base64)
      ? `--- Attached file: ${a.filename} (PDF, ${a.page_count ?? '?'} page${a.page_count === 1 ? '' : 's'}, attached above as a document — read it directly, including its tables and charts) ---`
      : `--- Attached file: ${a.filename} (${a.kind}) ---\n${a.extracted_text}\n--- End of ${a.filename} ---`)
    .join('\n\n')

  const combinedText = docTexts ? `${text}\n\n${docTexts}` : text
  blocks.push({ type: 'text', text: combinedText })

  return blocks
}
