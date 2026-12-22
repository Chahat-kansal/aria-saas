/**
 * BROKEN-WRITES-1 (B2) — the link between a reorder decision and the draft order saved beside it.
 *
 * `purchase_order_drafts.draft_type` allows ai_generated | manual | hybrid. The agent wrote
 * 'agent_reorder', so every draft was rejected, and approving a decision looked for the same
 * impossible value. The draft's own id now travels in decision_data.draft_id, so approving one
 * supplier's order can only ever touch that one draft.
 */

/** The agent's label for products with no supplier. Not a uuid — it must never reach a uuid column. */
export const UNASSIGNED_SUPPLIER = '__unassigned__'

export function supplierIdForDb(id: string | null | undefined): string | null {
  return !id || id === UNASSIGNED_SUPPLIER ? null : id
}

/** Marks the draft behind an approved decision as approved. Returns the error text, or null. */
export async function approveLinkedDraft(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: { from: (table: string) => any },
  businessId: string,
  draftId: string | null | undefined,
): Promise<string | null> {
  if (!draftId) return null // decisions made before drafts were linked have nothing to update
  const { error } = await db.from('purchase_order_drafts')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('business_id', businessId)
    .eq('id', draftId)
    .eq('status', 'pending_approval')
  if (error) console.error('[reorder-draft] approve failed:', error.message)
  return (error?.message as string | undefined) ?? null
}
