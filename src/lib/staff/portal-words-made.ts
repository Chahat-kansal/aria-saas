/** TEAM-8 — what the language files hold, worked out from portal-words.ts. Used by scripts/staff-words.ts, which writes them, and by the test that they are up to date. Never by a page. */
import { createHash } from 'node:crypto'
import { LANGS, tableOf, type Lang } from './portal-words'

export function filesOf(): { files: Map<string, string>; list: string } {
  const files = new Map<string, string>(), lines: string[] = []
  for (const code of LANGS.map(l => l.code).filter((c): c is Exclude<Lang, 'en'> => c !== 'en')) {
    const text = JSON.stringify(tableOf(code)); files.set(`public/staff-words/${code}.json`, text)
    lines.push(`  ${code}: '/staff-words/${code}.json?v=${createHash('sha256').update(text).digest('hex').slice(0, 10)}',\n`)
  }
  return { files, list: `/** Made by scripts/staff-words.ts from portal-words.ts. Do not edit. The address changes when the words do, so a kept copy is never an old one. */\nimport type { Lang } from './portal-lang'\n\nexport const WORD_FILES: Readonly<Record<Exclude<Lang, 'en'>, string>> = {\n${lines.join('')}}\n` }
}
