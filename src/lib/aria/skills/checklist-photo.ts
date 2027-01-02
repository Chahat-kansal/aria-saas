/** S2-2 — reads a photo of a checklist with the same photo reader the docket and the shelf use. It copies the words; the split into steps is code. Only on the owner's press. */
const SYSTEM = 'You copy the text of a checklist in a photo. Return the lines exactly as written, one job per line, each starting with "- ". If the list has a heading, put it alone on the first line without a dash. Add nothing and explain nothing. Write [unclear] for a word you cannot read. If there is no list in the photo, return NONE.'
export async function readChecklistPhoto(imageBase64: string, mimeType: string, businessId: string): Promise<{ text: string } | { error: string }> {
  const { callGemini } = await import('@/lib/aria/providers/gemini')
  const r = await callGemini({ systemPrompt: SYSTEM, userPrompt: 'Copy this checklist.', maxTokens: 1000, businessId, agentKey: 'document_vision', role: 'analysis', imageBase64, imageMimeType: mimeType, temperature: 0 })
  const text = r.success ? r.raw.replace(/```\w*/g, '').trim() : ''
  if (!r.success) return { error: 'The photo could not be read just now. You can type or paste the list instead.' }
  return !text || /^"?none"?\.?$/i.test(text) ? { error: 'No list could be read in that photo. Try a straighter, closer photo, or paste the words.' } : { text }
}
