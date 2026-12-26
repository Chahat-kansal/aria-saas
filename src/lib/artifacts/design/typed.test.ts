import { describe, expect, it } from 'vitest'
import { plainSwap, reapplyTyped, typeOver, whereInPage } from './typed'

// The page the founder had open: the row number is "#1" in the banner, 1 in the ranking and 1 in a sales column.
const PAGE = '<!DOCTYPE html><html><head><style>b{}</style></head><body><div class="num">#<span data-index="">1</span></div><div class="ix" data-index="">1</div><div class="ix" data-index="">2</div><table><tbody><tr><td class="n">1</td></tr></tbody></table><h1>Best sellers</h1></body></html>'

describe('typing over a finished page', () => {
  it('changes the place tapped and no other', () => {
    expect(typeOver(PAGE, '1', '3', 0)!.html).toContain('#<span data-index="" data-owner="1">3</span></div><div class="ix" data-index="">1</div>')
    const r = typeOver(PAGE, '1', '3', 1)!
    expect(r.html).toContain('#<span data-index="">1</span>'); expect(r.html).toContain('<div class="ix" data-index="" data-owner="1">3</div>'); expect(r.html).toContain('<td class="n">1</td>')
    expect(r.typed).toEqual({ was: '1', nth: 1, of: 3, text: '3' })
  })
  it('what is typed is text, never page code; words that are not there change nothing', () => {
    expect(typeOver(PAGE, 'Best sellers', '<img src=x>')!.html).toContain('&lt;img src=x&gt;'); expect(typeOver(PAGE, 'nope', 'x')).toBeNull(); expect(typeOver(PAGE, '1', '  ')).toBeNull()
  })
  it('is put back after a rebuild, and is said to be lost when the words under it moved', () => {
    const typed = [{ was: '1', nth: 1, of: 3, text: '3' }]
    expect(reapplyTyped(PAGE, typed).kept).toHaveLength(1)
    expect(reapplyTyped(PAGE.replace('<td class="n">1</td>', '<td class="n">4</td>'), typed)).toMatchObject({ kept: [], lost: typed })
  })
  it('says where the words are, and reads a plain swap', () => {
    expect(whereInPage(PAGE, '1', 0)).toBe('<div class="num"> <span data-index="">')
    expect(plainSwap('change Best sellers to Top picks', PAGE)).toEqual({ find: 'Best sellers', text: 'Top picks' })
    for (const s of ['change Best sellers to bold', 'change 1 to 3', 'change the headline to Red', 'bigger prices']) expect(plainSwap(s, PAGE), s).toBeNull()
  })
})
