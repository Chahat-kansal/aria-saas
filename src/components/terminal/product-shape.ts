/** Which drawing stands in for an item with no photo. Moved out of ProductImage.tsx (POS-1) so it can be tested; the rules above the POS-1 note are unchanged. */
import { BUSINESS_TYPE_INFO, type BusinessType } from '@/lib/industry/business-type'

export function pickTemplate(product: { name: string; category?: string | null; container_type?: string | null }, kind: BusinessType = 'liquor'): string {
  const cat = (product.category ?? '').toLowerCase()
  const ct  = (product.container_type ?? '').toLowerCase()
  const name = product.name.toLowerCase()
  if (ct === 'can')    return name.match(/440|500|big/) ? 'can-440' : 'can-355'
  if (ct === 'bottle' || ct === 'longneck') {
    if (cat.includes('wine')) return cat.includes('white') ? 'wine-burgundy' : 'wine-bordeaux'
    if (cat.match(/whisky|spirit|vodka|gin/)) return 'spirit-wide'
    return 'beer-longneck'
  }
  if (ct === 'stubby') return 'beer-stubby'
  // POS-1 — below this line the shape is guessed from words. In a café that drew a flat white as white wine and
  // an Americano as a can, so a venue that makes food to order only draws a bottle the owner asked for.
  if (BUSINESS_TYPE_INFO[kind].food) return 'generic'
  if (kind !== 'liquor') {
    // Whole words only: "Americano" holds "can", "ginger" holds "gin", "cabbage" holds "cab", "whitegoods" holds "white".
    const words = cat + ' | ' + name
    if (/\b(cans?|energy drinks?|soft drinks?|red bull|rtd)\b/.test(words)) return 'can-355'
    if (/\b(wines?|sauvignon|sauv|chardonnay|shiraz|cabernet|merlot|pinot)\b/.test(words)) return /\b(white|sauvignon blanc|sauv|chardonnay|pinot gr)/.test(words) ? 'wine-burgundy' : 'wine-bordeaux'
    if (/\b(whisky|whiskey|bourbon|scotch|vodka|gin|spirits?)\b/.test(words)) return 'spirit-wide'
    if (/\bbeers?\b/.test(cat)) return 'beer-longneck'
    return 'generic'
  }
  if (cat.match(/energy|soft drink|rtd/)) return 'can-355'
  if (cat.includes('white')) return 'wine-burgundy'
  if (cat.match(/wine-red|wine/)) return 'wine-bordeaux'
  if (cat.match(/whisky|spirit|vodka|gin/)) return 'spirit-wide'
  if (cat.includes('beer')) return 'beer-longneck'
  if (cat === 'snacks') return 'generic'
  if (name.match(/can|red bull|monster|energy/)) return 'can-355'
  if (name.match(/wine|sauv|chard|shiraz|cab/)) return 'wine-bordeaux'
  if (name.match(/whisky|whiskey|bourbon|scotch/)) return 'spirit-wide'
  // POS-1 — an item with no photo was drawn as a beer bottle in every kind of business: a café's banana bread, a
  // grocer's almonds. Only a bottle shop keeps the bottle; everyone else gets the item's own letter tile.
  return 'beer-longneck'
}
