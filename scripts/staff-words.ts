// TEAM-8 — writes each language of the staff app to a file of its own, from src/lib/staff/portal-words.ts:  npx tsx scripts/staff-words.ts
// Run it after changing a word. src/lib/staff/portal-words-files.test.ts goes red until it has been.
import { mkdirSync, writeFileSync } from 'node:fs'
import { filesOf } from '../src/lib/staff/portal-words-made'

const { files, list } = filesOf()
mkdirSync('public/staff-words', { recursive: true })
for (const [path, text] of files) writeFileSync(path, text)
writeFileSync('src/lib/staff/portal-words-files.ts', list)
console.log([...files].map(([p, t]) => `${p} ${Math.round(Buffer.byteLength(t) / 1024)} kB`).join('\n'))
