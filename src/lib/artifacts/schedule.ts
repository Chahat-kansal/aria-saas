// BRAIN-8 — a scheduled artifact: refresh it (same design, today's figures → a new version) and hand
// back that version's PDF for the existing 6 pm scheduled-delivery email. Returns null when there is
// no PDF to send (not found / not ready / refresh failed) — the caller then falls back to the legacy
// deliverable path rather than sending nothing or a stale file silently.

import { refreshArtifact } from './engine'
import { downloadArtifactFile } from './store'

export async function readArtifactPdfForSchedule(businessId: string, artifactId: string): Promise<{ pdf: Buffer; title: string } | null> {
  const r = await refreshArtifact({ businessId, userId: null, artifactId })
  if (!r.ok) { console.error('[artifacts/schedule] refresh refused:', r.error); return null }
  const o = r.outcome
  if (!o.versionNo || (o.status !== 'ready' && o.status !== 'partial') || !o.formats.includes('pdf')) {
    console.error('[artifacts/schedule] refresh produced no PDF:', o.status, o.statusNote)
    return null
  }
  const pdf = await downloadArtifactFile(businessId, artifactId, o.versionNo, 'artifact.pdf')
  return pdf ? { pdf, title: o.title } : null
}
