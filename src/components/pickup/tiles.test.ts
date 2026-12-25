import { describe, expect, it } from 'vitest'
import { MAX_TILES, nameOn, sizeFor, tilesFor, widthFor } from './tiles'
describe('the flip board', () => {
  it('puts one letter on a tile and fills the row', () => {
    expect(tilesFor(' Aashi ', 7).join('')).toBe('AASHI  ')
    expect(tilesFor('Chloé', 7).join('')).toBe('CHLOÉ  ')
  })
  it('cuts a very long name with a dot', () => { expect(tilesFor('Konstantinos-Dimitri', MAX_TILES).join('')).toBe('KONSTANTIN.') })
  it('makes every row fit the longest name', () => { expect([widthFor([]), widthFor(['Ben', 'Alexandria']), widthFor(['Konstantinos-Dimitri'])]).toEqual([7, 10, 11]) })
  it('shows the number when there is no name', () => { expect([nameOn({ customer_name: ' ', order_number: 'ONL-EKXYXJ' }), nameOn({ customer_name: 'Ben', order_number: 'ONL-1' })]).toEqual(['EKXYXJ', 'Ben']) })
  it('shrinks the tiles as the board fills', () => { expect([1, 4, 5, 8, 9, 30].map(sizeFor)).toEqual(['l', 'l', 'm', 'm', 's', 's']) })
})
