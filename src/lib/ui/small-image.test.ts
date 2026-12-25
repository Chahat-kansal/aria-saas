import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { smallImage } from './small-image'
const ours = 'https://nxfzippunqvqsvkmwtjv.supabase.co/storage/v1/object/public/pos-images/cafe-transparent/acai-bowl.png'
describe('FAST-1 pictures at the size they are shown', () => {
  it('asks for twice the width on screen, at a width Next serves', () => {
    expect(smallImage(ours, 128)).toBe(`/_next/image?url=${encodeURIComponent(ours)}&w=256&q=75`)
    expect(smallImage(ours, 5000)).toContain('&w=1920&')
  })
  it('leaves everything else alone: other hosts, private links, drawings', () => {
    for (const u of ['https://example.com/a.png', '/cx/sip-logo.png', 'data:image/png;base64,AA', ours.replace('/public/', '/sign/') + '?token=x', ours.replace('.png', '.svg'), ours + '?v=2', ours.replace('nxfzippunqvqsvkmwtjv', 'someoneelse')]) expect(smallImage(u, 100)).toBe(u)
  })
  it('the server is told to accept exactly that place', () => {
    const c = readFileSync('next.config.mjs', 'utf8')
    expect(c).toMatch(/hostname: 'nxfzippunqvqsvkmwtjv\.supabase\.co', pathname: '\/storage\/v1\/object\/public\/\*\*'/)
  })
})
