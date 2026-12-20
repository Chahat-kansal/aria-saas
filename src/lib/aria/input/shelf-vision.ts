import type { ShelfCount } from './photo-proposal'

/**
 * PARITY-3 P1 (E4) — READ A SHELF PHOTO INTO COUNTS. The same cheap vision path the docket reader
 * uses (`document-vision.ts` → callGemini, gemini-2.5-flash, logged under agentKey document_vision),
 * so there is one vision provider for photos, not two.
 *
 * The model is given the business's own product names so it labels what it sees with a name the
 * matcher can find — it still only COUNTS; matching, the system figure and every difference are
 * computed in code (photo-proposal.ts). Inert without GEMINI_API_KEY: the call returns success:false
 * and the route says the photo could not be read; nothing is invented.
 */
const SHELF_SYSTEM = `You count products visible in a photo of a shop shelf, fridge or display. Return JSON ONLY, no preamble:
{"items":[{"name":"product name","count":number|null,"confidence":"high"|"medium"|"low"}],"note":"one short sentence on anything hiding the view, or empty"}
Rules: count only units you can actually see (front-facing and clearly behind). If you cannot count a product, set count to null. When a visible product matches a name in the KNOWN PRODUCTS list, use that exact name. Do not guess prices.`

export interface ShelfReadResult { ok: boolean; items: ShelfCount[]; note: string | null; cost_cents: number }

export function parseShelfJson(raw: string): { items: ShelfCount[]; note: string | null } | null {
  const text = String(raw ?? '').replace(/```json|```/g, '').trim()
  try {
    const j = JSON.parse(text) as { items?: unknown; note?: unknown }
    const items = Array.isArray(j.items) ? j.items : []
    return {
      items: items
        .filter((i): i is Record<string, unknown> => !!i && typeof i === 'object' && typeof (i as { name?: unknown }).name === 'string')
        .map(i => ({
          name: String(i.name).slice(0, 120),
          count: typeof i.count === 'number' && Number.isFinite(i.count) && i.count >= 0 ? Math.round(i.count) : null,
          confidence: typeof i.confidence === 'string' ? i.confidence : null,
        }))
        .slice(0, 60),
      note: typeof j.note === 'string' && j.note.trim() ? j.note.trim().slice(0, 200) : null,
    }
  } catch { return null }
}

export async function readShelf(imageBase64: string, mimeType: string, knownNames: string[], businessId: string): Promise<ShelfReadResult> {
  const { callGemini } = await import('@/lib/aria/providers/gemini')
  const names = knownNames.slice(0, 150).map(n => n.replace(/\s+/g, ' ').slice(0, 60)).join('; ')
  const r = await callGemini({
    systemPrompt: SHELF_SYSTEM,
    userPrompt: 'Count the products in this photo.' + (names ? '\nKNOWN PRODUCTS: ' + names : ''),
    maxTokens: 1200,
    businessId,
    agentKey: 'document_vision',
    role: 'analysis',
    imageBase64,
    imageMimeType: mimeType,
    temperature: 0,
  })
  if (!r.success) return { ok: false, items: [], note: 'the photo reader is not available', cost_cents: r.cost_cents }
  const parsed = parseShelfJson(r.raw)
  if (!parsed) return { ok: false, items: [], note: 'the photo could not be read', cost_cents: r.cost_cents }
  return { ok: true, items: parsed.items, note: parsed.note, cost_cents: r.cost_cents }
}
