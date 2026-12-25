/** The letters on a row of the flip board: capitals, one to a tile, blanks to the end. A longer name is cut with a dot. */
export const MIN_TILES = 7, MAX_TILES = 11
const letters = (name: string) => Array.from(name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('en-AU'))
export function tilesFor(name: string, width: number): string[] {
  const l = letters(name), cut = l.length > width ? [...l.slice(0, width - 1), '.'] : l
  return [...cut, ...Array<string>(width - cut.length).fill(' ')]
}
/** Every row on the board is the same length: long enough for the longest name, within reason. */
export const widthFor = (names: string[]) => Math.min(MAX_TILES, Math.max(MIN_TILES, ...names.map(n => letters(n).length)))
/** An order with no name goes up by its number, without the letters every number starts with. */
export const nameOn = (o: { customer_name: string; order_number: string }) => o.customer_name.trim() || o.order_number.replace(/^[A-Z]+-/, '')
/** Fewer orders, bigger tiles: the board is read from across the shop. */
export const sizeFor = (rows: number) => rows <= 4 ? 'l' : rows <= 8 ? 'm' : 's'
