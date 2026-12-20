import { describe, it, expect, vi } from 'vitest'
import type { ArtifactCheckIssue, ArtifactLedger, ArtifactSpec } from '../types'
import { renderArtifactHtml } from '../render/html'
import { checkRenderedText, htmlToText } from '../guards'
import { detectArtifactRequest } from '../kinds'
import { ffmpegArgs, renderReelVideo, REEL_FPS } from './reel-video'
import { REEL_SECONDS } from '../design/sizes'

/**
 * PARITY-7 P2 (C9, D9) — the reel: a fixed template whose motion is pure CSS on --t, every figure a
 * ledger value, rendered to MP4/GIF frame by frame with page JavaScript off. Nothing posts.
 */

const LEDGER: ArtifactLedger = {
  business_id: 'ff5055a0-c351-4ada-817a-1804961035f3', business_name: 'Sip Café', tz: 'Australia/Melbourne', generated_at: '2026-12-20T03:00:00Z', unknown: ['Labour cost — last 7 days'],
  figures: {
    takings_last_7d: { key: 'takings_last_7d', label: 'Takings — last 7 days', value: 4446.9, unit: 'AUD', source_id: 'snapshot', as_of: null },
    labour_cost_7d: { key: 'labour_cost_7d', label: 'Labour cost — last 7 days', value: null, unit: 'AUD', source_id: 'snapshot', as_of: null },
  },
  tables: {},
}
const REEL: ArtifactSpec = {
  version: 1, kind: 'image', layout: 'reel', title: 'This week at Sip', theme: { palette: 'aria', density: 'balanced', headline_scale: 'normal' }, gaps: [], blocked: null,
  blocks: [{ type: 'kpis', figures: ['takings_last_7d', 'labour_cost_7d'] }, { type: 'paragraph', text: 'We grew 25% and made $12,000 profit.' }],
}

describe('the reel template', () => {
  it('one scene per block plus a title and an end card, on a story canvas, animated by CSS alone', () => {
    const issues: ArtifactCheckIssue[] = []
    const html = renderArtifactHtml(REEL, LEDGER, issues).html
    expect(html.match(/<section class="scene s\d+">/g)).toHaveLength(4)
    expect(html).toContain('@property --t'); expect(html).toContain('@page{size:1080px 1920px;margin:0}')
    expect(html).not.toMatch(/<script/i)
  })
  it('figures are ledger values; unknown stays "unknown"; typed money/% are replaced', () => {
    const issues: ArtifactCheckIssue[] = []
    const text = htmlToText(renderArtifactHtml(REEL, LEDGER, issues).html)
    expect(text).toContain('A$4,446.90'); expect(text).toContain('unknown')
    expect(text).not.toContain('25%'); expect(text).not.toContain('12,000')
    expect(checkRenderedText(text, LEDGER).filter(i => i.code === 'unverified_figure')).toEqual([])
  })
})

describe('MP4 + GIF', () => {
  it('ffmpeg encodes H.264 yuv420p with faststart, and a palette GIF', () => {
    const a = ffmpegArgs('/tmp/x', 12)
    expect(a.mp4).toEqual(expect.arrayContaining(['libx264', 'yuv420p', '+faststart']))
    expect(a.gif.join(' ')).toContain('palettegen')
  })
  it('captures one frame per 1/fps second for 15 s and refuses honestly when ffmpeg is missing', async () => {
    const capture = vi.fn(async (_h: string, _v: unknown, times: number[]) => times.map(() => Buffer.from([0xff, 0xd8])))
    const none = await renderReelVideo('<html></html>', { width: 1080, height: 1920 }, { ffmpegPath: async () => null, captureFrames: capture })
    expect(none).toEqual({ ok: false, error: expect.stringMatching(/ffmpeg/) })
    expect(capture).not.toHaveBeenCalled()
    const short = await renderReelVideo('<html></html>', { width: 1080, height: 1920 }, { ffmpegPath: async () => '/bin/false', captureFrames: async () => [Buffer.from([1])] })
    expect(short).toMatchObject({ ok: false, error: expect.stringMatching(/1 of 180 frames/) })
    expect(REEL_FPS * REEL_SECONDS).toBe(180)
  })
})

describe('"make me a reel"', () => {
  it('claims animated promos and numbers reels; leaves generated-footage reels to Studio', () => {
    expect(detectArtifactRequest('make me a reel of this week in numbers')).toMatchObject({ kind: 'image', layout: 'reel' })
    expect(detectArtifactRequest('can you make an animated promo for our coffee specials menu')).toMatchObject({ layout: 'reel' })
    expect(detectArtifactRequest('make me a reel with my AI influencer')).toBeNull()
    expect(detectArtifactRequest('how do I make a reel?')).toBeNull()
  })
})
