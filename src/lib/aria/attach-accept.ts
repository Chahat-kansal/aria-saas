/**
 * ASK-PARITY-1 PHASE 3 — WHAT A CHAT ATTACHMENT MAY BE, IN ONE PLACE.
 *
 * The classic page sent images, PDFs, spreadsheets and text files to `/api/aria/ask` as multipart
 * (parsed server-side by lib/aria/attachments.ts, 5 files max — ask/route.ts). The default surface
 * only had a receipt reader. Both surfaces now read the accept list, the cap, the chip icon and the
 * request shape from here, so they cannot drift (failure pattern #4). Client-safe: no server imports.
 */

/** The types Aria reads itself, then everything else: FILES-1 opens any other type in the workshop. */
export const ATTACH_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,application/pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json,*/*'

/** ask/route.ts reads `files.slice(0, 5)`. More would be silently dropped server-side. */
export const ATTACH_MAX = 5

type FileLike = { name: string; type: string; size?: number }
/** One request to the server carries about 4.5 MB. */
export const ATTACH_MAX_BYTES = 4_300_000

const EXT_OK = /\.(docx|xlsx|xls|csv|txt|md|json|pdf|png|jpe?g|webp|gif)$/i
const MIME_OK = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/csv', 'text/plain', 'text/markdown', 'application/json',
])

/** True when the server's parser has a branch for this file (by MIME type or extension). */
export function hasReader(f: FileLike): boolean {
  return MIME_OK.has(f.type) || EXT_OK.test(f.name)
}

/** A program is never sent anywhere. */
const PROGRAM = /\.(exe|msi|scr|com|pif|bat|cmd|apk|ipa|dmg|pkg|deb|rpm|jar|dll)$/i

/** FILES-1 — anything with a name can be attached; one request carries about 4 MB, so a bigger file is refused with the reason. */
export function isAttachable(f: FileLike): boolean {
  return hasReader(f) || (!!f.name && !PROGRAM.test(f.name))
}

/**
 * Add incoming files to what is already attached: unsupported types and anything past the cap are
 * REPORTED, never silently dropped — the owner is told why a file did not attach.
 */
export function mergeAttachments<T extends FileLike>(prev: T[], incoming: T[], max = ATTACH_MAX): { files: T[]; rejected: string[] } {
  const files = [...prev]
  const rejected: string[] = []
  for (const f of incoming) {
    if (!isAttachable(f)) { rejected.push(f.name + ' (that file type can’t be read)'); continue }
    if (!f.type.startsWith('image/') && (f.size ?? 0) > ATTACH_MAX_BYTES) { rejected.push(f.name + ' (over 4 MB: too big to send here)'); continue }
    if (files.length >= max) { rejected.push(f.name + ' (' + max + ' files at most)'); continue }
    files.push(f)
  }
  return { files, rejected }
}

/** The classic page's chip icon rule. */
export function attachmentIcon(f: FileLike): string {
  return f.type.startsWith('image/') ? '🖼' : f.type === 'application/pdf' ? '📄' : /\.(xlsx|xls|csv)$/i.test(f.name) ? '📊' : '📎'
}

/** The user bubble for a turn that carried files — the classic page's wording. */
export function userTextWithAttachments(msg: string, names: string[]): string {
  return names.length > 0 ? `${msg}${msg ? '\n\n' : ''}📎 ${names.join(', ')}` : msg
}

/**
 * The request for one turn. With files: multipart, the fields ask/route.ts's multipart branch reads
 * (`message`, `conversation_id`, `files`). Without: the JSON body exactly as before.
 * The Accept header asks for the stream either way; the route streams multipart turns too.
 */
export function buildAskRequest(body: Record<string, unknown>, files?: Array<Blob & { name?: string }> | null): { headers: Record<string, string>; body: FormData | string } {
  if (!files || files.length === 0) {
    return { headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body) }
  }
  const fd = new FormData()
  const message = typeof body.message === 'string' ? body.message : ''
  fd.append('message', message || 'Please analyse the attached file(s).')
  if (typeof body.conversation_id === 'string' && body.conversation_id) fd.append('conversation_id', body.conversation_id)
  // PARITY-2A — the owner's per-device answer settings ride on a file turn too.
  if (typeof body.talk_style === 'string') fd.append('talk_style', body.talk_style)
  if (typeof body.depth === 'string') fd.append('depth', body.depth)
  // PARITY-FEAT-1 P4 — a new chat started inside a goal.
  if (typeof body.goal_id === 'string' && body.goal_id) fd.append('goal_id', body.goal_id)
  // MS-BRAND — a named record was dropped, without a word, when the question had a file with it. The server already read both.
  if (Array.isArray(body.mentions) && body.mentions.length) fd.append('mentions', JSON.stringify(body.mentions))
  if (body.page_context) fd.append('page_context', JSON.stringify(body.page_context))
  for (const f of files.slice(0, ATTACH_MAX)) fd.append('files', f, f.name)
  // No Content-Type: the browser sets the multipart boundary itself.
  return { headers: { Accept: 'text/event-stream' }, body: fd }
}
