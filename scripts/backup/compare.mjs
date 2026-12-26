// The live shop keeps trading while it is copied, so a table may land anywhere between its count before and its count after. Outside that is a fault.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export const read = text => new Map(text.split('\n').filter(Boolean).map(l => { const i = l.lastIndexOf(' '); return [l.slice(0, i), Number(l.slice(i + 1))] }))
export function compare(before, after, restored) {
  const faults = []
  for (const [t, a] of before) {
    const b = after.get(t) ?? a, got = restored.get(t)
    if (got === undefined) faults.push(`${t}: missing from the copy`)
    else if (!(got >= Math.min(a, b) && got <= Math.max(a, b))) faults.push(`${t}: ${got} in the copy, ${a} live`)
  }
  if (before.size === 0) faults.push('no tables were counted')
  return faults
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [b, a, r] = process.argv.slice(2).map(f => read(fs.readFileSync(f, 'utf8')))
  const faults = compare(b, a, r)
  if (faults.length) { console.error(`The copy does not match:\n${faults.join('\n')}`); process.exit(1) }
  console.log(`Restored and checked: ${b.size} tables match.`)
}
