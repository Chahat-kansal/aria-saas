// PARITY-7 P2 (C9, D9) — the reel as MP4 + GIF. No model call and no model-written code: the page is
// the fixed reel template (render/html.ts, layout 'reel'), whose motion is pure CSS driven by one
// custom property, --t (seconds). We freeze --t at each frame time, screenshot it with page
// JavaScript OFF (the value is set over CDP, not by page script), and encode the frames with ffmpeg.
//
// POSTING STAYS WITH THE OWNER: this only makes files in the private artifact bucket. Nothing here
// posts, schedules or shares anything.

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { freezeReelHtml, frameTimes, REEL_SECONDS } from '../design/sizes'

export const REEL_FPS = 12
/** Frames are captured at this fraction of the canvas (1080×1920 → 720×1280), then encoded. */
export const REEL_SCALE = 2 / 3
export const GIF_WIDTH = 360

/** ffmpeg arguments, pure (tested). */
export function ffmpegArgs(dir: string, fps: number): { mp4: string[]; gif: string[] } {
  const input = ['-y', '-framerate', String(fps), '-i', join(dir, 'f%04d.jpg')]
  return {
    mp4: [...input, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-crf', '23', '-preset', 'veryfast', '-movflags', '+faststart', '-t', String(REEL_SECONDS), join(dir, 'reel.mp4')],
    gif: [...input, '-vf', 'fps=10,scale=' + GIF_WIDTH + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer', '-loop', '0', join(dir, 'reel.gif')],
  }
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => execFile(bin, args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (err, _o, stderr) => {
    if (err) reject(new Error('ffmpeg failed: ' + (String(stderr).split('\n').filter(Boolean).slice(-2).join(' ') || err.message).slice(0, 300)))
    else resolve()
  }))
}

export interface ReelVideoDeps {
  ffmpegPath?: () => Promise<string | null>
  /** Capture one JPEG per frame time. Default: in-process Chromium. */
  captureFrames?: (html: string, view: { width: number; height: number }, times: number[]) => Promise<Buffer[]>
}

async function defaultFfmpegPath(): Promise<string | null> {
  try {
    const mod = await import('ffmpeg-static')
    const p = (mod as unknown as { default?: string | null }).default ?? (mod as unknown as string | null)
    return typeof p === 'string' ? p : null
  } catch { return null }
}

async function defaultCapture(html: string, view: { width: number; height: number }, times: number[]): Promise<Buffer[]> {
  const chromium = (await import('@sparticuz/chromium')).default
  const puppeteer = (await import('puppeteer-core')).default
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true, defaultViewport: { width: view.width, height: view.height, deviceScaleFactor: REEL_SCALE } })
  try {
    const page = await browser.newPage()
    await page.setJavaScriptEnabled(false)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await page.setContent(freezeReelHtml(html, 0), { waitUntil: 'networkidle0' as any, timeout: 30_000 })
    const out: Buffer[] = []
    for (const t of times) {
      // CDP evaluation works with page JavaScript off (checked 20 Dec 2026 in deliverable-pdf.ts).
      await page.evaluate((tt: number) => {
        const el = document.getElementById('aria-reel-freeze')
        if (el) el.textContent = ':root{animation:none!important;--t:' + tt.toFixed(3) + '}'
      }, t)
      out.push(Buffer.from(await page.screenshot({ type: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: view.width, height: view.height } })))
    }
    return out
  } finally { await browser.close() }
}

export type ReelVideoResult = { ok: true; mp4: Buffer; gif: Buffer; frames: number } | { ok: false; error: string }

/** html = the saved reel page (animated). view = its canvas in CSS px (e.g. 1080×1920). */
export async function renderReelVideo(html: string, view: { width: number; height: number }, deps: ReelVideoDeps = {}): Promise<ReelVideoResult> {
  const bin = await (deps.ffmpegPath ?? defaultFfmpegPath)()
  if (!bin) return { ok: false, error: 'the video encoder (ffmpeg) is not available on this server' }
  const times = frameTimes(REEL_FPS)
  const dir = await mkdtemp(join(tmpdir(), 'aria-reel-'))
  try {
    const frames = await (deps.captureFrames ?? defaultCapture)(html, view, times)
    if (frames.length !== times.length) return { ok: false, error: 'only ' + frames.length + ' of ' + times.length + ' frames were captured' }
    await Promise.all(frames.map((f, i) => writeFile(join(dir, 'f' + String(i).padStart(4, '0') + '.jpg'), f)))
    const args = ffmpegArgs(dir, REEL_FPS)
    await run(bin, args.mp4)
    await run(bin, args.gif)
    const [mp4, gif] = await Promise.all([readFile(join(dir, 'reel.mp4')), readFile(join(dir, 'reel.gif'))])
    if (!mp4.length || !gif.length) return { ok: false, error: 'the encoder produced an empty file' }
    return { ok: true, mp4, gif, frames: frames.length }
  } catch (e) {
    return { ok: false, error: (e as Error).message.slice(0, 300) }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
  }
}
