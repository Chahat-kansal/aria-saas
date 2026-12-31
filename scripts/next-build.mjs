#!/usr/bin/env node
// BUILD-MEM-2 — size the Next.js build heap to the machine it runs on.
//
// The build used to pin --max-old-space-size=6144. On 21 Dec 2026 the Vercel build died at
// ~6.1 GB heap ("Ineffective mark-compacts near heap limit") during type-checking, after the
// codebase grew. Vercel's Elastic build machines move a project that ran out of memory onto a
// bigger machine (up to 60 GB), but a pinned 6 GB heap would still crash there. So the heap is
// now 60% of the machine's memory, never below the old 6144 MB, leaving room for the build
// worker, the workflow compiler and the OS (M24: at 75% of 16 GB the worker was killed, 27 Dec 2026). An explicit ARIA_BUILD_HEAP_MB overrides it.
import { spawn } from 'node:child_process'
import os from 'node:os'
import { createRequire } from 'node:module'

const totalMb = Math.floor(os.totalmem() / 1024 / 1024)
const override = Number(process.env.ARIA_BUILD_HEAP_MB)
const heapMb = Number.isFinite(override) && override > 0 ? override : Math.max(6144, Math.floor(totalMb * 0.6))
const existing = (process.env.NODE_OPTIONS ?? '').replace(/--max-old-space-size=\d+/g, '').trim()
const nodeOptions = `${existing} --max-old-space-size=${heapMb}`.trim()

console.log(`[next-build] machine memory ${totalMb} MB → build heap ${heapMb} MB`)
const nextBin = createRequire(import.meta.url).resolve('next/dist/bin/next')
const child = spawn(process.execPath, [nextBin, 'build', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, NODE_OPTIONS: nodeOptions },
})
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
