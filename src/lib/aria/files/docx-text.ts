/**
 * GAPS-1 (E1) — THE WORDS IN A .docx. A Word file is a zip of XML; the `xlsx` package this app already
 * ships carries a zip reader (CFB), so nothing new is installed. Paragraphs, headings, bullets, tabs and
 * tables keep their shape; deleted tracked changes are left out. Pictures are not read, and that is said.
 */
const MAX_XML = 20 * 1024 * 1024

const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&')

/** WordprocessingML → text. Pure. */
export function wordXmlToText(xml: string): string {
  const body = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '').replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
  const para = (p: string) => {
    const text = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)].map(m => (m[2] ? (m[2] === 'tab' ? '\t' : '\n') : decode(m[1] ?? ''))).join('')
    if (!text.trim()) return ''
    const h = p.match(/<w:pStyle w:val="Heading(\d)"/i)
    return (h ? '#'.repeat(Math.min(6, Number(h[1]))) + ' ' : /<w:numPr>/.test(p) ? '- ' : '') + text
  }
  const paras = (s: string) => [...s.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)].map(m => para(m[0])).filter(Boolean)
  // Tables first, each row on one line, so a price list stays readable.
  const parts = body.split(/(<w:tbl>[\s\S]*?<\/w:tbl>)/)
  return parts.map(x => x.startsWith('<w:tbl>')
    ? [...x.matchAll(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g)].map(r => '| ' + [...r[0].matchAll(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g)].map(c => paras(c[0]).join(' ')).join(' | ') + ' |').join('\n')
    : paras(x).join('\n')).filter(Boolean).join('\n').trim()
}

export async function docxText(buf: Buffer): Promise<string> {
  const XLSX = await import('xlsx')
  const zip = XLSX.CFB.read(buf, { type: 'buffer' })
  const read = (name: string) => {
    const f = XLSX.CFB.find(zip, name)
    if (!f?.content) return ''
    const b = Buffer.from(f.content as Uint8Array)
    if (b.byteLength > MAX_XML) throw new Error('the document is too large to read')
    return b.toString('utf8')
  }
  const main = read('/word/document.xml')
  if (!main) throw new Error('this is not a Word (.docx) file')
  return wordXmlToText(main)
}
