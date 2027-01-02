#!/usr/bin/env node
// BUILD-MEM-2 — size the Next.js build heap to the machine it runs on.
//
// The build used to pin --max-old-space-size=6144. On 21 Dec 2026 the Vercel build died at
// ~6.1 GB heap ("Ineffective mark-compacts near heap limit") during type-checking, after the
// codebase grew. Vercel's Elastic build machines move a project that ran out of memory onto a
// bigger machine (up to 60 GB), but a pinned 6 GB heap would still crash there. So the heap is
// now 62% of the machine's memory, never below the old 6144 MB. It was 75% until 1 Jan 2027: the webpack
// worker holds about 4 GB OUTSIDE the heap (source maps for Sentry), which this limit does not count, so on a
// 16 GB machine 12.5 + 4 was more than there is and the worker was killed. A smaller heap only cleans up more often. An explicit ARIA_BUILD_HEAP_MB overrides it.
// 2 Jan 2027: 52% became 62%. With the native threads held to two (below) the part outside the heap is about 2.5 GB, and at 52% GitHub's 16 GB machine
// ran out of heap (8.2 GB) with 7 GB still free.
import { spawn } from 'node:child_process'
import os from 'node:os'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const totalMb = Math.floor(os.totalmem() / 1024 / 1024)
const override = Number(process.env.ARIA_BUILD_HEAP_MB)
const heapMb = Number.isFinite(override) && override > 0 ? override : Math.max(6144, Math.floor(totalMb * 0.62))
const existing = (process.env.NODE_OPTIONS ?? '').replace(/--max-old-space-size=\d+/g, '').trim()
const nodeOptions = `${existing} --max-old-space-size=${heapMb}`.trim()

console.log(`[next-build] machine memory ${totalMb} MB → build heap ${heapMb} MB`)
// The fonts come from scripts/fonts, not from Google (see refresh.cjs there). Next has one door for this, a file of ready answers; the files in them
// are given as full paths, which it reads from disk. Where full paths do not start with / (Windows) Google is asked as before.
const fontDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fonts')
let fonts = {}
if (fontDir.startsWith('/') && !process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES) {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'aria-fonts-')), 'css.json')
  writeFileSync(file, readFileSync(path.join(fontDir, 'css.json'), 'utf8').replaceAll('FONTS/', fontDir + '/'))
  fonts = { NEXT_FONT_GOOGLE_MOCKED_RESPONSES: file }
}
const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next')
const child = spawn(process.execPath, [nextBin, 'build', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: {
    // BUILD-MEM-3 — the compiler's native threads each keep a pool of memory the heap limit does not count. The same compile peaks at 9 GB on
    // 2 cores and was killed at 16 GB on Vercel's 8. Two threads and two malloc pools; a value already set wins.
    RAYON_NUM_THREADS: '2', MALLOC_ARENA_MAX: '2', UV_THREADPOOL_SIZE: '4',
    ...fonts,
    ...process.env,
    NODE_OPTIONS: nodeOptions,
  },
})

// What the build's processes really hold, so a build that is killed says how big it was. Linux only; anywhere else it prints nothing.
let peak = 0, said = 0
const timer = setInterval(() => {
  try {
    let kb = 0
    for (const pid of readdirSync('/proc')) {
      if (!/^\d+$/.test(pid)) continue
      try {
        if (!readFileSync(`/proc/${pid}/cmdline`, 'utf8').startsWith(process.execPath)) continue
        kb += Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1] ?? 0)
      } catch { /* it ended while we looked */ }
    }
    const mb = Math.round(kb / 1024)
    if (mb > peak) peak = mb
    if (peak - said >= 1500) { said = peak; console.log(`[next-build] memory in use ${mb} MB of ${totalMb}`) }
  } catch { clearInterval(timer) }
}, 2000)
timer.unref()
child.on('exit', (code, signal) => { console.log(`[next-build] most memory in use ${peak} MB`); process.exit(code ?? (signal ? 1 : 0)) })
