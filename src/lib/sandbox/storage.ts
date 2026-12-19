// BRAIN-7 PHASE 3 — copy-out: sandbox output bytes → the PRIVATE `reports` bucket.
//
// Reuses the existing private-deliverable pattern (src/lib/aria/deliverable-pdf.ts): same bucket
// (`reports`, public=false — read live 20 Dec 2026), same 60-second signed-URL TTL, same
// owner-resolution helper. The browser only ever sees an APP path
// (/api/aria/sandbox-output/<runId>/<name>); that route resolves the signed-in owner's business
// server-side and signs a URL only under that business's own prefix.
//
// Allowed types are the bucket's live `allowed_mime_types` (20 Dec 2026): pdf, png, jpeg, webp,
// html, csv, xlsx. pptx/docx are REFUSED here rather than uploaded-and-rejected — widening the
// bucket is a founder storage-config change (BRAIN-8).

import { DELIVERABLE_PDF_BUCKET, DELIVERABLE_PDF_SIGNED_TTL_SECONDS } from '@/lib/aria/deliverable-pdf'
import { isSafeFileName, isUuid } from './config'
import type { SandboxOutputFile } from './runner'

export const SANDBOX_OUTPUT_BUCKET = DELIVERABLE_PDF_BUCKET
export const SANDBOX_OUTPUT_SIGNED_TTL_SECONDS = DELIVERABLE_PDF_SIGNED_TTL_SECONDS

export const SANDBOX_OUTPUT_CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  html: 'text/html',
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

export function sandboxOutputContentType(name: string): string | null {
  const ext = (name.split('.').pop() ?? '').toLowerCase()
  return Object.prototype.hasOwnProperty.call(SANDBOX_OUTPUT_CONTENT_TYPES, ext) ? SANDBOX_OUTPUT_CONTENT_TYPES[ext] : null
}

export function isServableOutputName(name: unknown): name is string {
  return isSafeFileName(name) && sandboxOutputContentType(name) !== null
}

/** Every object lives under its business's own prefix — the prefix IS the ownership boundary. */
export function sandboxOutputStoragePath(businessId: string, runId: string, name: string): string {
  if (!isUuid(businessId)) throw new Error('businessId must be a uuid')
  if (!isUuid(runId)) throw new Error('runId must be a uuid')
  if (!isServableOutputName(name)) throw new Error('unsafe or unsupported output name: ' + name)
  return 'sandbox/' + businessId + '/' + runId + '/' + name
}

export function sandboxOutputAppPath(runId: string, name: string): string {
  return '/api/aria/sandbox-output/' + encodeURIComponent(runId) + '/' + encodeURIComponent(name)
}

/** Minimal slice of supabase-js storage, so tests can fake it. */
export interface StorageBucketLike {
  upload(path: string, body: Buffer, opts: { contentType: string; upsert: boolean }): Promise<{ error: { message: string } | null }>
  createSignedUrl(path: string, ttl: number): Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }>
}
export type StorageFromFn = (bucket: string) => StorageBucketLike

async function defaultStorage(): Promise<StorageFromFn> {
  const { supabaseAdmin } = await import('@/lib/supabase-admin')
  return (bucket: string) => supabaseAdmin.storage.from(bucket) as unknown as StorageBucketLike
}

export interface SavedSandboxOutput {
  name: string
  storagePath: string
  appPath: string
  contentType: string
  bytes: number
}

/**
 * Upload every output. Never overwrites (upsert:false — a run id is unique, so a collision is a
 * bug, not an update). Throws on the first refusal, naming what was already saved (RULE 7: an
 * upload error is never reported as success).
 */
export async function saveSandboxOutputs(
  businessId: string, runId: string, outputs: SandboxOutputFile[], deps: { storage?: StorageFromFn } = {},
): Promise<SavedSandboxOutput[]> {
  const from = deps.storage ?? (await defaultStorage())
  const bucket = from(SANDBOX_OUTPUT_BUCKET)
  const saved: SavedSandboxOutput[] = []
  for (const o of outputs) {
    const contentType = sandboxOutputContentType(o.name)
    if (!contentType || !isSafeFileName(o.name)) {
      throw new Error('Output type not allowed in the private reports bucket: ' + o.name + (saved.length ? ' (already saved: ' + saved.map((s) => s.name).join(', ') + ')' : ''))
    }
    const storagePath = sandboxOutputStoragePath(businessId, runId, o.name)
    const { error } = await bucket.upload(storagePath, o.bytes, { contentType, upsert: false })
    if (error) {
      throw new Error('Sandbox output storage failed for ' + o.name + ': ' + error.message + (saved.length ? ' (already saved: ' + saved.map((s) => s.name).join(', ') + ')' : ''))
    }
    saved.push({ name: o.name, storagePath, appPath: sandboxOutputAppPath(runId, o.name), contentType, bytes: o.bytes.length })
  }
  return saved
}

/**
 * 60-second signed URL for a caller that has ALREADY resolved the signed-in owner's business.
 * `null` = no such object under that business (the route answers 404, so ids cannot be probed).
 */
export async function signSandboxOutputUrl(
  businessId: string, runId: string, name: string, deps: { storage?: StorageFromFn } = {},
): Promise<string | null> {
  if (!isUuid(businessId) || !isUuid(runId) || !isServableOutputName(name)) return null
  const from = deps.storage ?? (await defaultStorage())
  const { data, error } = await from(SANDBOX_OUTPUT_BUCKET).createSignedUrl(
    sandboxOutputStoragePath(businessId, runId, name), SANDBOX_OUTPUT_SIGNED_TTL_SECONDS,
  )
  if (error) {
    if (/not.?found/i.test(error.message)) return null
    throw new Error('Could not sign sandbox output link: ' + error.message)
  }
  return data?.signedUrl ?? null
}
