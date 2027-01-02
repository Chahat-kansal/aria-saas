// The whole type check in parts, for a machine with too little memory to hold it at once. Every file `npx tsc --noEmit` would check is in exactly one part,
// with the same options and the same declaration files; what it imports is read as usual. The first error in any part fails it.
//   node scripts/tsc-in-parts.mjs [parts=3]
import ts from 'typescript'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
const n = Math.max(1, Number(process.argv[2]) || 3), raw = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
if (raw.error) { console.error(ts.flattenDiagnosticMessageText(raw.error.messageText, '\n')); process.exit(1) }
const all = ts.parseJsonConfigFileContent(raw.config, ts.sys, process.cwd()).fileNames, shared = all.filter(f => f.endsWith('.d.ts')), own = all.filter(f => !f.endsWith('.d.ts')).sort(), size = Math.ceil(own.length / n)
let seen = 0, bad = 0
for (let i = 0; i < n; i++) {
  const part = own.slice(i * size, (i + 1) * size), cfg = `.tsconfig.part-${i + 1}.json`; seen += part.length
  writeFileSync(cfg, JSON.stringify({ extends: './tsconfig.json', compilerOptions: { incremental: false, tsBuildInfoFile: null }, include: [], files: [...shared, ...part] }))
  const r = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', cfg], { stdio: 'inherit' }); rmSync(cfg, { force: true })
  console.log(`[tsc-in-parts] part ${i + 1} of ${n}: ${part.length} files, ${r.status === 0 ? 'no errors' : 'FAILED (' + (r.signal ?? r.status) + ')'}`)
  if (r.status !== 0) bad++
}
if (seen !== own.length) { console.error(`[tsc-in-parts] only ${seen} of ${own.length} files were checked`); bad++ }
console.log(bad ? '[tsc-in-parts] FAILED' : `[tsc-in-parts] all ${own.length} files, 0 errors`); process.exit(bad ? 1 : 0)
