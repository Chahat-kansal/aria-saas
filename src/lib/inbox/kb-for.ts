import { searchKb } from './kb'

/** INBOX-1 P5 — the owner's knowledge-base snippets for a question (KB + Website chat FAQs). A failed read → none, logged. */
export async function kbFor(businessId: string, question: string): Promise<string[]> {
  if (!question.trim()) return []
  try { return (await searchKb(businessId, question, 4)).map(h => h.title + ': ' + h.body) }
  catch (e) { console.error('[inbox] kb lookup failed:', (e as Error).message); return [] }
}
