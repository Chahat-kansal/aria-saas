/**
 * FEAT-186 (#38) — "you vs shops like yours", from figures the Australian Taxation Office publishes for free.
 *
 * Small business benchmarks, 2023-24 income year (from tax returns), read from ato.gov.au on 24 Dec 2026. Each is a
 * share of annual turnover without GST. No other Aria customer's figures are used, so nothing about one venue can
 * reach another, and it works for the first café as well as the five hundredth.
 *
 * How the ATO works them out (its "How we calculate benchmark ratios" page): turnover excludes GST; cost of sales
 * excludes wages; labour is wages plus contractors, without super and without payments to associated people; rent is
 * rent. The ATO marks labour and rent as a guide, to use only where they apply.
 *
 * WHEN A NEW YEAR IS PUBLISHED: change the figures and YEAR together. similar.test.ts checks the shape.
 */
export const YEAR = '2023–24'
export const READ_ON = '24 December 2026'
const PAGE = 'https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/small-business-benchmarks/in-detail/'

export type Range = readonly [number, number]
export interface Band { from: number; to: number | null; goods: Range; goodsAverage: number; labour: Range | null; rent: Range | null; total: Range }
export interface Group { label: string; plural: string; page: string; bands: readonly Band[] }
const b = (from: number, to: number | null, goods: Range, goodsAverage: number, labour: Range | null, rent: Range, total: Range): Band => ({ from, to, goods, goodsAverage, labour, rent, total })

export const GROUPS = {
  coffee: { label: 'Coffee shop', plural: 'coffee shops', page: PAGE + 'coffee-shops', bands: [
    b(65_000, 250_000, [34, 42], 38, [21, 32], [10, 17], [73, 86]), b(250_000, 600_000, [35, 41], 38, [21, 32], [8, 14], [81, 90]), b(600_000, null, [33, 38], 36, [27, 35], [6, 10], [86, 93])] },
  restaurant: { label: 'Restaurant', plural: 'restaurants', page: PAGE + 'restaurants', bands: [
    b(65_000, 500_000, [32, 39], 35, [18, 30], [11, 17], [79, 89]), b(500_000, 2_000_000, [32, 38], 35, [23, 32], [8, 12], [84, 93]), b(2_000_000, null, [31, 36], 34, [27, 34], [6, 9], [88, 94])] },
  takeaway: { label: 'Takeaway', plural: 'takeaway shops', page: PAGE + 'takeaway-food-services', bands: [
    b(65_000, 200_000, [34, 42], 38, [16, 26], [10, 17], [69, 82]), b(200_000, 600_000, [36, 43], 39, [15, 24], [10, 15], [76, 87]), b(600_000, null, [35, 41], 38, [19, 27], [7, 12], [84, 93])] },
  bakery: { label: 'Bakery', plural: 'bakeries', page: PAGE + 'bakeries-and-hot-bread-shops', bands: [
    b(65_000, 400_000, [31, 38], 34, [14, 25], [10, 17], [69, 81]), b(400_000, 750_000, [34, 39], 36, [15, 28], [8, 12], [75, 86]), b(750_000, null, [29, 36], 33, [25, 34], [5, 8], [82, 90])] },
  bar: { label: 'Pub or bar', plural: 'pubs and bars', page: PAGE + 'pubs-taverns-and-bars', bands: [
    b(100_000, 750_000, [34, 46], 40, [18, 28], [9, 14], [78, 90]), b(750_000, 2_500_000, [33, 41], 37, [23, 32], [6, 10], [86, 93]), b(2_500_000, null, [31, 42], 37, [20, 27], [6, 9], [87, 94])] },
  liquor: { label: 'Bottle shop', plural: 'bottle shops', page: PAGE + 'bottle-shops-and-liquor-retailing', bands: [
    b(65_000, 500_000, [63, 74], 68, [12, 18], [6, 11], [78, 89]), b(500_000, 2_000_000, [69, 77], 73, [8, 13], [4, 7], [90, 95]), b(2_000_000, null, [74, 79], 76, [7, 10], [3, 4], [92, 95])] },
  grocery: { label: 'Grocery or convenience', plural: 'grocery and convenience stores', page: PAGE + 'grocery-retailing-and-convenience-stores', bands: [
    b(65_000, 300_000, [59, 71], 65, null, [10, 15], [82, 90]), b(300_000, 950_000, [64, 73], 69, null, [7, 11], [88, 94]), b(950_000, null, [71, 77], 74, null, [3, 6], [92, 96])] },
  deli: { label: 'Delicatessen', plural: 'delicatessens', page: PAGE + 'delicatessen', bands: [
    b(65_000, 250_000, [40, 57], 49, null, [9, 18], [76, 87]), b(250_000, 500_000, [46, 56], 51, null, [9, 14], [80, 89]), b(500_000, null, [52, 63], 58, null, [5, 9], [86, 93])] },
  clothing: { label: 'Clothing shop', plural: 'clothing shops', page: PAGE + 'clothing-retailing', bands: [
    b(65_000, 250_000, [39, 55], 47, [14, 22], [11, 19], [72, 85]), b(250_000, 500_000, [46, 58], 52, [11, 19], [8, 14], [78, 88]), b(500_000, null, [48, 57], 53, [12, 18], [5, 10], [83, 91])] },
} as const satisfies Record<string, Group>
export type GroupKey = keyof typeof GROUPS
export const isGroup = (v: unknown): v is GroupKey => typeof v === 'string' && Object.prototype.hasOwnProperty.call(GROUPS, v)

/** The group the business type points to. Null = the ATO group is not in this list, so the owner picks or sees nothing. */
export const GROUP_FOR_TYPE: Record<string, GroupKey | null> = {
  cafe: 'coffee', restaurant: 'restaurant', bakery: 'bakery', liquor: 'liquor', convenience: 'grocery', grocery: 'grocery', clothing: 'clothing',
  gift: null, pharmacy: null, electronics: null, beauty: null, retail: null,
}
export function bandFor(group: GroupKey, turnover: number): Band | null {
  const bands: readonly Band[] = GROUPS[group].bands
  return turnover < bands[0].from ? null : bands.find(x => x.to === null || turnover <= x.to) ?? null
}
