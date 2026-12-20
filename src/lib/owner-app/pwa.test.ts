import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { ownerManifest, acceptableShare, askLandingUrl, sharedText, shortName, shareActionPath } from './pwa'

describe('PARITY-14+15 P1 — owner app manifest', () => {
  const m = ownerManifest({ slug: 'sip-ff5055', name: 'Sip Café' })

  it('installs as the owner app of THIS venue, standalone, with a stable per-venue id', () => {
    expect(m.id).toBe('/owner/sip-ff5055')
    expect(m.start_url.startsWith('/owner/sip-ff5055')).toBe(true)
    expect(m.display).toBe('standalone')
    expect(m.short_name).toBe('Sip Café')
  })

  it('has the three home-screen shortcuts, the first being the Today tile', () => {
    expect(m.shortcuts.map(s => s.url)).toEqual(['/owner/sip-ff5055/tile', '/dashboard/ask-aria', '/owner/sip-ff5055/decisions'])
  })

  it('share target posts multipart files to the path the service worker and the fallback route both handle', () => {
    expect(m.share_target.action).toBe(shareActionPath('sip-ff5055'))
    expect(m.share_target.method).toBe('POST')
    expect(m.share_target.enctype).toBe('multipart/form-data')
    expect(m.share_target.params.files[0].name).toBe('files')
    const sw = readFileSync('public/owner-sw.js', 'utf8')
    expect(sw).toMatch(/\\\/owner\\\/\(\[\^\/\]\+\)\\\/share-in/)
    expect(sw).toContain("'/owner/' + slug + '/share'")
  })

  it('scope covers the Ask page a share lands on', () => {
    expect('/dashboard/ask-aria'.startsWith(m.scope)).toBe(true)
  })

  it('shortName trims long names and never returns empty', () => {
    expect(shortName('The Very Long Name Bottle Shop')).toHaveLength(12)
    expect(shortName('')).toBe('Aria')
  })
})

describe('share sheet intake', () => {
  it('keeps photos and PDFs, refuses empty, oversize and other kinds', () => {
    expect(acceptableShare({ name: 'invoice.pdf', type: 'application/pdf', size: 1000 })).toBe(true)
    expect(acceptableShare({ name: 'IMG_1.HEIC', type: '', size: 1000 })).toBe(true)
    expect(acceptableShare({ name: 'x.exe', type: 'application/x-msdownload', size: 1000 })).toBe(false)
    expect(acceptableShare({ name: 'a.jpg', type: 'image/jpeg', size: 0 })).toBe(false)
    expect(acceptableShare({ name: 'a.jpg', type: 'image/jpeg', size: 21 * 1024 * 1024 })).toBe(false)
  })

  it('lands in Ask with files attached and words in the composer — never auto-sent (no ?q=)', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    const u = askLandingUrl([id, 'not-an-id'], 'what is this invoice?')
    expect(u).toBe('/dashboard/ask-aria?attach=' + encodeURIComponent(id) + '&draft=what+is+this+invoice%3F')
    expect(u).not.toContain('q=')
    expect(askLandingUrl([], '')).toBe('/dashboard/ask-aria')
  })

  it('joins title/text/url without repeating the same words', () => {
    expect(sharedText({ title: 'Invoice', text: 'Invoice', url: 'https://x.com/a' })).toBe('Invoice — https://x.com/a')
  })
})
