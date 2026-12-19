import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * FIX-SAFETY-1 PHASE 3 — private storage for owner documents that used to be PUBLIC Vercel Blobs.
 *
 * Same pattern as deliverable PDFs (OUTPUT-URGENT-1, src/lib/aria/deliverable-pdf.ts): the bytes go to
 * the existing PRIVATE Supabase Storage bucket `reports`, and the URL the app stores is an APP route
 * (/api/files/private/...) that checks the signed-in owner and only then redirects to a 60-second
 * signed URL. Vercel Blob private access needs a separate private store and @vercel/blob >= 2.3 (this
 * repo pins ^0.23.4) — infra/dependency changes outside this phase, as deliverable-pdf.ts records.
 *
 * WHO MAY READ — encoded in the path, checked by the route, never taken from the request alone:
 *   <area>/b/<business_id>/<file>  → the signed-in user must OWN that business (businesses.user_id)
 *   <area>/u/<user_id>/<file>      → the signed-in user must BE that user (visa documents are per agent)
 *
 * MIME — the bucket's allowed types, read live from storage.buckets on 20 Dec 2026. A file of any
 * other type cannot be stored privately until the bucket config changes (PARKED — that is bucket
 * config, not code); `storePrivateFile` reports `mime_not_allowed` so the caller can keep its
 * existing behaviour for that file rather than lose the upload (RULE 0).
 *
 * LEGACY — rows written before this change keep their public blob URLs. Nothing is moved or deleted.
 */

export const PRIVATE_FILES_BUCKET = 'reports'
export const PRIVATE_FILE_SIGNED_TTL_SECONDS = 60
export const PRIVATE_FILES_ROUTE = '/api/files/private/'

/** storage.buckets.allowed_mime_types for `reports`, read live 20 Dec 2026. */
export const PRIVATE_FILES_ALLOWED_MIME: ReadonlySet<string> = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/html',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
])

export type PrivateArea = 'compliance' | 'visa-docs' | 'weekly-reports'
const AREAS: ReadonlySet<string> = new Set<PrivateArea>(['compliance', 'visa-docs', 'weekly-reports'])

export type PrivateScope = { kind: 'business'; id: string } | { kind: 'user'; id: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isPrivateMimeAllowed(contentType: string | null | undefined): boolean {
  return PRIVATE_FILES_ALLOWED_MIME.has(String(contentType ?? '').split(';')[0].trim().toLowerCase())
}

/** A file name safe as one path segment: no slashes, no dot-dot, bounded length. */
export function safeFileName(name: string): string {
  const base = String(name ?? '').split(/[\\/]/).pop() ?? ''
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/\.{2,}/g, '.').replace(/^\.+/, '').trim().slice(0, 120)
  return cleaned || 'file'
}

export function privateFilePath(area: PrivateArea, scope: PrivateScope, fileName: string): string {
  if (!UUID_RE.test(scope.id)) throw new Error('private file scope id must be a uuid')
  return area + '/' + (scope.kind === 'business' ? 'b' : 'u') + '/' + scope.id + '/' + safeFileName(fileName)
}

/** The stable, owner-checked link stored in the row and returned to the browser. */
export function privateFileAppPath(storagePath: string): string {
  return PRIVATE_FILES_ROUTE + storagePath.split('/').map(encodeURIComponent).join('/')
}

/** Parse the catch-all segments back into a storage path + its scope. Null = not a valid private path. */
export function parsePrivatePath(segments: string[]): { storagePath: string; scope: PrivateScope } | null {
  const parts = (segments ?? []).map(s => decodeURIComponent(String(s)))
  if (parts.length !== 4) return null
  const [area, kind, id, file] = parts
  if (!AREAS.has(area)) return null
  if (kind !== 'b' && kind !== 'u') return null
  if (!UUID_RE.test(id)) return null
  if (!file || file !== safeFileName(file)) return null
  return { storagePath: [area, kind, id, file].join('/'), scope: { kind: kind === 'b' ? 'business' : 'user', id } }
}

export type StoreResult =
  | { ok: true; storagePath: string; appPath: string }
  | { ok: false; reason: 'mime_not_allowed' | 'upload_failed'; message: string }

export async function storePrivateFile(args: {
  area: PrivateArea
  scope: PrivateScope
  fileName: string
  body: Blob | Buffer | ArrayBuffer
  contentType: string
}): Promise<StoreResult> {
  if (!isPrivateMimeAllowed(args.contentType)) {
    return { ok: false, reason: 'mime_not_allowed', message: `"${args.contentType || 'unknown'}" is not an allowed type for the private bucket` }
  }
  const storagePath = privateFilePath(args.area, args.scope, args.fileName)
  const { error } = await supabaseAdmin.storage
    .from(PRIVATE_FILES_BUCKET)
    .upload(storagePath, args.body, { contentType: args.contentType, upsert: true })
  if (error) return { ok: false, reason: 'upload_failed', message: error.message }
  return { ok: true, storagePath, appPath: privateFileAppPath(storagePath) }
}

/** Short-lived link to the bytes, for a caller that has ALREADY checked who may read. */
export async function signPrivateFile(storagePath: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage
    .from(PRIVATE_FILES_BUCKET)
    .createSignedUrl(storagePath, PRIVATE_FILE_SIGNED_TTL_SECONDS)
  if (error) throw new Error('Could not sign file link: ' + error.message)
  return data?.signedUrl ?? null
}

/** Absolute form of an app path, for links that leave the app (e.g. the weekly-report email). */
export function absoluteAppUrl(appPath: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://ariaos.site').replace(/\/+$/, '')
  return base + appPath
}
