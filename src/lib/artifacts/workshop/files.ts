/** FILES-1 — names, kinds and the words inside the files the workshop hands back. No model, no database. */
import type { ArtifactKind } from '../types'
import { htmlToText } from '../guards'

/** Never handed over: something that runs when tapped. */
const RUNS = /\.(exe|msi|scr|com|pif|apk|ipa|dmg|pkg|deb|rpm|jar|app|lnk|hta|cpl|dll|so)$/i

export function safeOutputName(name: string): string | null {
  const raw = String(name ?? '').split(/[\\/]/).pop()!.trim().toLowerCase()
  if (!raw || raw.startsWith('.') || RUNS.test(raw)) return null
  const dot = raw.lastIndexOf('.')
  const stem = (dot > 0 ? raw.slice(0, dot) : raw).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 44) || 'file'
  const ext = dot > 0 ? raw.slice(dot + 1).replace(/[^a-z0-9]/g, '').slice(0, 10) : 'txt'
  return stem + '.' + (ext || 'txt')
}

const KIND: Array<[RegExp, ArtifactKind]> = [
  [/\.(xlsx|xls|csv|tsv|ods|parquet)$/i, 'spreadsheet'], [/\.(pptx|odp)$/i, 'slides'], [/\.pdf$/i, 'pdf'],
  [/\.(docx|odt|rtf|md|txt|epub|tex)$/i, 'document'], [/\.(svg|png|jpe?g|webp|tiff?|ico|bmp|avif|eps|gif)$/i, 'image'],
]
export const kindOf = (name: string): ArtifactKind => KIND.find(([re]) => re.test(name))?.[1] ?? 'other'

const TEXTY = /\.(html?|svg|txt|md|csv|tsv|json|jsonl|xml|yaml|yml|ics|vcf|sql|tex|rtf|srt|vtt|js|ts|py|css|ini|toml)$/i
const ZIPPED: Array<[RegExp, RegExp]> = [[/\.pptx$/i, /ppt\/slides\/slide\d+\.xml$/i], [/\.docx$/i, /word\/document\.xml$/i], [/\.(odt|ods|odp)$/i, /(^|\/)content\.xml$/i], [/\.epub$/i, /\.x?html$/i]]
const xmlText = (x: string) => x.replace(/<\/(a:p|w:p|text:p|p|h\d|li|td)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")

/** The words a person would read in this file; null when it has none we can read (a drawing, a sound, a model). */
export async function readableText(name: string, bytes: Buffer): Promise<string | null> {
  try {
    if (/\.(html?|svg)$/i.test(name)) return htmlToText(bytes.toString('utf8'))
    if (TEXTY.test(name)) return bytes.toString('utf8').slice(0, 400_000)
    if (/\.(xlsx|xls)$/i.test(name)) {
      const X = await import('xlsx')
      const wb = X.read(bytes, { type: 'buffer' })
      return wb.SheetNames.slice(0, 20).map(s => X.utils.sheet_to_csv(wb.Sheets[s])).join('\n').slice(0, 400_000)
    }
    const z = ZIPPED.find(([re]) => re.test(name))
    if (z) {
      const X = await import('xlsx')
      const zip = X.CFB.read(bytes, { type: 'buffer' })
      return zip.FullPaths.map((p: string, i: number) => z[1].test(p) ? xmlText(Buffer.from(zip.FileIndex[i].content as Uint8Array).toString('utf8')) : '').filter(Boolean).join('\n').slice(0, 400_000)
    }
    if (/\.pdf$/i.test(name)) {
      const mod = await import('pdf-parse')
      const parse = ((mod as unknown as { default?: unknown }).default ?? mod) as (b: Buffer) => Promise<{ text: string }>
      return (await parse(bytes)).text.slice(0, 400_000)
    }
  } catch (e) { console.error('[workshop] could not read back ' + name + ':', (e as Error).message) }
  return null
}

const MAGIC: Array<[RegExp, (b: Buffer) => boolean]> = [
  [/\.(docx|xlsx|pptx|odt|ods|odp|epub|zip|3mf)$/i, b => b.subarray(0, 2).toString('latin1') === 'PK'],
  [/\.pdf$/i, b => b.subarray(0, 5).toString('latin1') === '%PDF-'],
  [/\.png$/i, b => b[0] === 0x89 && b[1] === 0x50],
  [/\.jpe?g$/i, b => b[0] === 0xff && b[1] === 0xd8],
  [/\.gif$/i, b => b.subarray(0, 3).toString('latin1') === 'GIF'],
  [/\.json$/i, b => { try { JSON.parse(b.toString('utf8')); return true } catch { return false } }],
  [/\.svg$/i, b => /<svg[\s>]/i.test(b.subarray(0, 4000).toString('utf8'))],
  [/\.ics$/i, b => /BEGIN:VCALENDAR[\s\S]*END:VCALENDAR/.test(b.toString('utf8'))],
  [/\.vcf$/i, b => /BEGIN:VCARD[\s\S]*END:VCARD/.test(b.toString('utf8'))],
  [/\.dxf$/i, b => /SECTION[\s\S]*EOF\s*$/.test(b.toString('latin1').trimEnd())],
  [/\.wav$/i, b => b.subarray(0, 4).toString('latin1') === 'RIFF'],
]
/** Is it really the format its name says? True when there is no check for that format. Pure. */
export function opensAs(name: string, bytes: Buffer): boolean {
  return bytes.length > 0 && (MAGIC.find(([re]) => re.test(name))?.[1](bytes) ?? true)
}
