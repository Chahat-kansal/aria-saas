// BRAIN-8 — persistence: the head row (aria_task_outputs), its versions (aria_artifact_versions) and
// the files in the PRIVATE bucket `aria-artifacts`. Every object lives under <business_id>/… — the
// table's own CHECK (aria_artifact_versions_paths_tenant) enforces the same prefix. Files are only
// ever handed out as 60-second signed URLs, after the caller has resolved the signed-in owner's
// business server-side. RULE 7: every write's error is checked; nothing failed is reported as saved.

import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isUuid } from '@/lib/sandbox/config'
import {
  ARTIFACT_BUCKET, ARTIFACT_FORMATS, ARTIFACT_SIGNED_TTL_SECONDS, FORMAT_MIME, STATUSES_NEEDING_NOTE,
  type ArtifactFormat, type ArtifactKind, type ArtifactStatus, type SourceKind,
} from './types'

type Db = typeof supabaseAdmin

export function artifactFilePath(businessId: string, artifactId: string, versionNo: number, name: string): string {
  if (!isUuid(businessId) || !isUuid(artifactId)) throw new Error('artifact path: ids must be uuids')
  if (!Number.isInteger(versionNo) || versionNo < 1) throw new Error('artifact path: bad version number')
  if (!/^[a-z][a-z0-9_.-]{0,60}$/.test(name) || name.includes('..')) throw new Error('artifact path: unsafe file name')
  return businessId + '/' + artifactId + '/v' + versionNo + '/' + name
}

export function isArtifactFormat(v: unknown): v is ArtifactFormat {
  return typeof v === 'string' && (ARTIFACT_FORMATS as readonly string[]).includes(v)
}

/** The honest-status rule the DB enforces, enforced first here so an insert is never rejected for it. */
export function honestNote(status: ArtifactStatus, note: string | null | undefined): string | null {
  const n = (note ?? '').trim()
  if (STATUSES_NEEDING_NOTE.includes(status) && !n) throw new Error('status ' + status + ' requires a plain note saying what is missing')
  return n ? n.slice(0, 2000) : null
}

export async function createHead(p: {
  businessId: string; userId: string | null; conversationId: string | null; title: string; request: string; kind: ArtifactKind
}, db: Db = supabaseAdmin): Promise<string> {
  // conversation_id is only kept when it is this business's thread (same rule as the evidence ledger).
  let conv: string | null = null
  if (p.conversationId && isUuid(p.conversationId)) {
    const { data, error } = await db.from('aria_conversations').select('id').eq('id', p.conversationId).eq('business_id', p.businessId).limit(1).maybeSingle()
    if (error) console.error('[artifacts/store] conversation check failed; saving without it:', error.message)
    else if (data) conv = p.conversationId
  }
  const { data, error } = await db.from('aria_task_outputs').insert({
    business_id: p.businessId, user_id: p.userId, conversation_id: conv,
    title: p.title.slice(0, 200) || 'Untitled', task_prompt: p.request.slice(0, 4000),
    output_kind: p.kind, status: 'generating', is_public: false,
  }).select('id').single()
  if (error || !data) throw new Error('Could not create the artifact: ' + (error?.message ?? 'no id returned'))
  return (data as { id: string }).id
}

export interface HeadRow {
  id: string; business_id: string; title: string; task_prompt: string; output_kind: string; status: ArtifactStatus
  status_note: string | null; kind_detail: string | null; current_version_id: string | null; render_html: string | null
  data_snapshot: Record<string, unknown> | null; error_message: string | null; created_at: string; conversation_id: string | null
}

export async function readHead(businessId: string, artifactId: string, db: Db = supabaseAdmin): Promise<HeadRow | null> {
  if (!isUuid(artifactId)) return null
  const { data, error } = await db.from('aria_task_outputs')
    .select('id, business_id, title, task_prompt, output_kind, status, status_note, kind_detail, current_version_id, render_html, data_snapshot, error_message, created_at, conversation_id')
    .eq('id', artifactId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('Could not read the artifact: ' + error.message)
  return (data as HeadRow | null) ?? null
}

export interface VersionRow {
  id: string; artifact_id: string; version_no: number; parent_version_id: string | null; status: ArtifactStatus
  status_note: string | null; source_kind: SourceKind; source_text: string | null; source_storage_path: string | null
  render_path: string | null; render_mime: string | null; render_bytes: number | null; evidence_turn_id: string | null
  edit_instruction: string | null; created_by: 'aria' | 'owner'; created_at: string
}

const VERSION_COLS = 'id, artifact_id, version_no, parent_version_id, status, status_note, source_kind, source_text, source_storage_path, render_path, render_mime, render_bytes, evidence_turn_id, edit_instruction, created_by, created_at'

export async function listVersions(businessId: string, artifactId: string, db: Db = supabaseAdmin, withSource = false): Promise<VersionRow[]> {
  const cols = withSource ? VERSION_COLS : VERSION_COLS.replace('source_text, ', '')
  const { data, error } = await db.from('aria_artifact_versions').select(cols)
    .eq('business_id', businessId).eq('artifact_id', artifactId).order('version_no', { ascending: false }).limit(100)
  if (error) throw new Error('Could not read versions: ' + error.message)
  return (data ?? []) as unknown as VersionRow[]
}

export async function readVersion(businessId: string, artifactId: string, ref: { id?: string; no?: number }, db: Db = supabaseAdmin): Promise<VersionRow | null> {
  let q = db.from('aria_artifact_versions').select(VERSION_COLS).eq('business_id', businessId).eq('artifact_id', artifactId)
  if (ref.id) { if (!isUuid(ref.id)) return null; q = q.eq('id', ref.id) }
  else if (ref.no) q = q.eq('version_no', ref.no)
  else return null
  const { data, error } = await q.limit(1).maybeSingle()
  if (error) throw new Error('Could not read the version: ' + error.message)
  return (data as unknown as VersionRow | null) ?? null
}

export async function nextVersionNo(businessId: string, artifactId: string, db: Db = supabaseAdmin): Promise<number> {
  const { data, error } = await db.from('aria_artifact_versions').select('version_no')
    .eq('business_id', businessId).eq('artifact_id', artifactId).order('version_no', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error('Could not number the version: ' + error.message)
  return ((data as { version_no?: number } | null)?.version_no ?? 0) + 1
}

export interface VersionFile { name: string; bytes: Buffer; mime: string }

export interface UploadDeps { upload: (path: string, body: Buffer, contentType: string) => Promise<{ error: { message: string } | null }> }

function defaultUpload(): UploadDeps {
  return { upload: (path, body, contentType) => supabaseAdmin.storage.from(ARTIFACT_BUCKET).upload(path, body, { contentType, upsert: false }) as unknown as Promise<{ error: { message: string } | null }> }
}

/** Upload every file; throws on the first refusal, naming what was already stored. */
export async function uploadVersionFiles(businessId: string, artifactId: string, versionNo: number, files: VersionFile[], deps: UploadDeps = defaultUpload()): Promise<{ name: string; path: string; bytes: number; sha256: string; mime: string }[]> {
  const out: { name: string; path: string; bytes: number; sha256: string; mime: string }[] = []
  for (const f of files) {
    if (!f.bytes || f.bytes.length === 0) continue
    const path = artifactFilePath(businessId, artifactId, versionNo, f.name)
    const { error } = await deps.upload(path, f.bytes, f.mime)
    if (error) throw new Error('Could not store ' + f.name + ': ' + error.message + (out.length ? ' (already stored: ' + out.map(o => o.name).join(', ') + ')' : ''))
    out.push({ name: f.name, path, bytes: f.bytes.length, sha256: createHash('sha256').update(f.bytes).digest('hex'), mime: f.mime })
  }
  return out
}

export async function insertVersion(row: {
  business_id: string; artifact_id: string; version_no: number; parent_version_id: string | null; status: ArtifactStatus
  status_note: string | null; source_kind: SourceKind; source_text: string | null; source_storage_path: string | null
  render_path: string | null; render_mime: string | null; render_bytes: number | null; render_sha256: string | null
  evidence_turn_id: string | null; edit_instruction: string | null; created_by: 'aria' | 'owner'; created_by_user: string | null
}, db: Db = supabaseAdmin): Promise<string> {
  const note = honestNote(row.status, row.status_note)
  const { data, error } = await db.from('aria_artifact_versions').insert({
    ...row, status_note: note,
    render_bucket: row.render_path ? ARTIFACT_BUCKET : null,
    edit_instruction: row.edit_instruction ? row.edit_instruction.slice(0, 4000) : null,
  }).select('id').single()
  if (error || !data) throw new Error('Could not save the version: ' + (error?.message ?? 'no id returned'))
  return (data as { id: string }).id
}

export async function updateHead(businessId: string, artifactId: string, patch: {
  status: ArtifactStatus; status_note?: string | null; title?: string; output_kind?: ArtifactKind; kind_detail?: string | null
  current_version_id?: string | null; render_html?: string | null; data_snapshot?: Record<string, unknown> | null; error_message?: string | null
}, db: Db = supabaseAdmin): Promise<void> {
  const note = honestNote(patch.status, patch.status_note)
  const { error } = await db.from('aria_task_outputs').update({ ...patch, status_note: note }).eq('id', artifactId).eq('business_id', businessId)
  if (error) throw new Error('Could not update the artifact: ' + error.message)
}

/** FREE-DESIGN-1 — what this business's last few files looked like, newest first, so the next one goes elsewhere. */
export async function recentLooks(businessId: string, db: Db = supabaseAdmin): Promise<string[]> {
  const { data, error } = await db.from('aria_task_outputs').select('data_snapshot').eq('business_id', businessId).not('data_snapshot->>design', 'is', null).order('created_at', { ascending: false }).limit(6)
  if (error) throw new Error('Could not read earlier designs: ' + error.message)
  return ((data ?? []) as { data_snapshot: { design?: string } | null }[]).map(r => r.data_snapshot?.design ?? '').filter(Boolean)
}

/**
 * A 60-second signed URL for one file of one version. The caller has ALREADY resolved the signed-in
 * owner's business; the version is re-read under that business, so another business's ids are a 404.
 */
export async function signArtifactFile(businessId: string, artifactId: string, versionNo: number, format: ArtifactFormat, downloadName?: string | null, db: Db = supabaseAdmin, save = false): Promise<string | null> {
  if (!isUuid(businessId) || !isUuid(artifactId) || !isArtifactFormat(format)) return null
  const v = await readVersion(businessId, artifactId, { no: versionNo }, db)
  if (!v) return null
  const { data, error } = await db.storage.from(ARTIFACT_BUCKET).createSignedUrl(
    artifactFilePath(businessId, artifactId, versionNo, 'artifact.' + format), ARTIFACT_SIGNED_TTL_SECONDS,
    { download: !save && (format === 'html' || format === 'png') ? false : (safeFileStem(downloadName) + '.' + format) },
  )
  if (error) { if (/not.?found|does not exist/i.test(error.message)) return null; throw new Error('Could not sign the file link: ' + error.message) }
  return data?.signedUrl ?? null
}

/** A download name from a title: letters, digits and dashes only. */
export function safeFileStem(title: string | null | undefined): string {
  const s = String(title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return s || 'artifact'
}

export async function downloadArtifactFile(businessId: string, artifactId: string, versionNo: number, name: string, db: Db = supabaseAdmin): Promise<Buffer | null> {
  const { data, error } = await db.storage.from(ARTIFACT_BUCKET).download(artifactFilePath(businessId, artifactId, versionNo, name))
  if (error) { if (/not.?found|does not exist|object not found/i.test(error.message)) return null; throw new Error('Could not read ' + name + ': ' + error.message) }
  return data ? Buffer.from(await data.arrayBuffer()) : null
}

export { FORMAT_MIME }

/** The downloadable formats a version actually has in storage (what was saved, not what was meant to be). */
export async function listVersionFormats(businessId: string, artifactId: string, versionNo: number, db: Db = supabaseAdmin): Promise<ArtifactFormat[]> {
  const dir = artifactFilePath(businessId, artifactId, versionNo, 'x').replace(/\/x$/, '')
  const { data, error } = await db.storage.from(ARTIFACT_BUCKET).list(dir, { limit: 50 })
  if (error) throw new Error('Could not list the files: ' + error.message)
  return (data ?? []).map(o => o.name.replace(/^artifact\./, '')).filter(isArtifactFormat)
}

/* ── FILES-1 — files of any type from the workshop, stored as `w-<name>` beside the fixed formats ── */

const WORKSHOP_FILE = /^[a-z0-9][a-z0-9-]{0,48}\.[a-z0-9]{1,10}$/

export async function listWorkshopFiles(businessId: string, artifactId: string, versionNo: number, db: Db = supabaseAdmin): Promise<string[]> {
  const dir = artifactFilePath(businessId, artifactId, versionNo, 'x').replace(/\/x$/, '')
  const { data, error } = await db.storage.from(ARTIFACT_BUCKET).list(dir, { limit: 50 })
  if (error) throw new Error('Could not list the files: ' + error.message)
  return (data ?? []).map(o => o.name).filter(n => n.startsWith('w-')).map(n => n.slice(2)).filter(n => WORKSHOP_FILE.test(n))
}

/** Always a download, never opened in place: these can be any type. Ownership is checked as for signArtifactFile. */
export async function signWorkshopFile(businessId: string, artifactId: string, versionNo: number, name: string, db: Db = supabaseAdmin): Promise<string | null> {
  if (!isUuid(businessId) || !isUuid(artifactId) || !WORKSHOP_FILE.test(name)) return null
  if (!(await readVersion(businessId, artifactId, { no: versionNo }, db))) return null
  const { data, error } = await db.storage.from(ARTIFACT_BUCKET).createSignedUrl(artifactFilePath(businessId, artifactId, versionNo, 'w-' + name), ARTIFACT_SIGNED_TTL_SECONDS, { download: name })
  if (error) { if (/not.?found|does not exist/i.test(error.message)) return null; throw new Error('Could not sign the file link: ' + error.message) }
  return data?.signedUrl ?? null
}
