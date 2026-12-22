import { toClipboardMarkdown } from './copy-markdown'
import { exportStamp, keepTurn, type ThreadExportInput } from './thread-export'

/**
 * GAPS-1 (A17) — the conversation as a real Word file, built in the browser from what is on screen.
 * `docx` is loaded only when the owner taps Word, so the Ask page does not carry it.
 * Headings, bullets, numbered lines, bold and tables keep their shape; everything else is a paragraph.
 */
type Line =
  | { kind: 'heading'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'table'; rows: string[][] }

const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())

/** Markdown → the few shapes Word needs. Pure, so it is tested without a browser. */
export function markdownLines(md: string): Line[] {
  const out: Line[] = []
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim()
    if (!l || /^```/.test(l) || /^-{3,}$/.test(l)) continue
    if (l.startsWith('|') && /^\|?\s*:?-{2,}/.test((lines[i + 1] ?? '').trim())) {
      const rows = [cells(l)]
      i += 2
      for (; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(cells(lines[i]))
      i--
      out.push({ kind: 'table', rows })
    } else if (/^#{1,6}\s/.test(l)) out.push({ kind: 'heading', text: l.replace(/^#{1,6}\s+/, '') })
    else if (/^[-*•]\s/.test(l)) out.push({ kind: 'bullet', text: l.replace(/^[-*•]\s+/, '') })
    else out.push({ kind: 'para', text: l.replace(/^>\s?/, '') })
  }
  return out
}

/** `**bold**` → runs; links keep their words and show the address. */
export function inlineRuns(s: string): Array<{ text: string; bold: boolean }> {
  const plain = s.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`([^`]+)`/g, '$1')
  return plain.split(/(\*\*[^*]+\*\*)/).filter(Boolean)
    .map(p => (/^\*\*[^*]+\*\*$/.test(p) ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }))
}

export async function threadToDocx(input: ThreadExportInput) {
  const d = await import('docx')
  const kids: Array<InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>> = []
  const runs = (s: string, bold = false) => inlineRuns(s).map(r => new d.TextRun({ text: r.text, bold: bold || r.bold }))
  kids.push(new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [new d.TextRun({ text: input.title.trim() || 'Ask Aria conversation' })] }))
  kids.push(new d.Paragraph({ spacing: { after: 240 }, children: [new d.TextRun({ text: 'Exported from Ask Aria' + (input.businessName ? ' · ' + input.businessName : '') + ' · ' + exportStamp(input.exportedAt), size: 18, color: '5A6B7F' })] }))
  for (const t of input.turns.filter(keepTurn)) {
    kids.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_2, children: [new d.TextRun({ text: t.role === 'user' ? 'You' : 'Aria' })] }))
    for (const l of markdownLines(t.role === 'aria' ? toClipboardMarkdown(t.text) : t.text)) {
      if (l.kind === 'table') {
        const width = Math.max(...l.rows.map(r => r.length))
        kids.push(new d.Table({
          width: { size: 100, type: d.WidthType.PERCENTAGE },
          rows: l.rows.map((r, i) => new d.TableRow({ tableHeader: i === 0, children: Array.from({ length: width }, (_, k) => new d.TableCell({ children: [new d.Paragraph({ children: runs(r[k] ?? '', i === 0) })] })) })),
        }))
        kids.push(new d.Paragraph({ children: [] }))
      } else if (l.kind === 'heading') kids.push(new d.Paragraph({ heading: d.HeadingLevel.HEADING_3, children: runs(l.text) }))
      else if (l.kind === 'bullet') kids.push(new d.Paragraph({ bullet: { level: 0 }, children: runs(l.text) }))
      else kids.push(new d.Paragraph({ spacing: { after: 120 }, children: runs(l.text) }))
    }
    if (t.deliverableTitle) kids.push(new d.Paragraph({ children: [new d.TextRun({ text: 'Report: ' + t.deliverableTitle, bold: true })] }))
    for (const f of t.downloads ?? []) kids.push(new d.Paragraph({ bullet: { level: 0 }, children: [new d.TextRun({ text: f.filename })] }))
    if (t.incomplete) kids.push(new d.Paragraph({ children: [new d.TextRun({ text: 'This answer was stopped before it finished.', italics: true })] }))
  }
  return { doc: new d.Document({ creator: 'Aria', title: input.title.slice(0, 120), sections: [{ children: kids }] }), Packer: d.Packer }
}
