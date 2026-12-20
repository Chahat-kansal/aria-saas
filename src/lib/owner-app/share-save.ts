import { saveAttachment } from '@/lib/aria/files/library'
import { acceptableShare, SHARE_MAX_FILES } from './pwa'

/**
 * PARITY-14+15 P1 — save what the phone's share sheet handed us into the business's private file
 * library (the same saveAttachment the Ask composer uses: private bucket, business-prefixed path,
 * deduped by fingerprint). Only images and PDFs, at most 5, each ≤ 20 MB; the rest are counted as
 * skipped and reported, never silently dropped.
 */
export async function saveSharedFiles(
  businessId: string,
  userId: string,
  entries: Array<File | string>,
): Promise<{ fileIds: string[]; skipped: number; failed: number }> {
  const files = entries.filter((e): e is File => typeof e !== 'string')
  const ok = files.filter(f => acceptableShare({ name: f.name, type: f.type, size: f.size })).slice(0, SHARE_MAX_FILES)
  const skipped = files.length - ok.length
  const fileIds: string[] = []
  let failed = 0
  for (const f of ok) {
    const id = await saveAttachment(businessId, f, { userId, conversationId: null, purgeAfter: null })
      .catch(e => { console.error('[owner/share] save threw:', (e as Error).message); return null })
    if (id) fileIds.push(id); else failed++
  }
  return { fileIds, skipped, failed }
}
