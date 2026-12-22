/**
 * FILES-1 — ONE JOB IN THE PROVIDER'S SEALED COMPUTER (Anthropic code execution + Files API).
 *
 * The model writes real code and runs it in Anthropic's container (Python, no internet, 5 GB), so a file is
 * MADE by the right library instead of being typed. Same key Aria already uses. Lives in a gateway home
 * because it is the transport for a server tool, exactly like server-tools.ts.
 *
 * Read 23 Dec 2026 (platform.claude.com/docs — code-execution-tool, files):
 *   · tool `code_execution_20250825`, no beta header; a run may stop with `pause_turn` → send it back with the
 *     container id. Files put in $OUTPUT_DIR come back as file ids inside `bash_code_execution_result.content`.
 *   · Files API: POST /v1/files (multipart, `expires_in_seconds` ≥ 3600), GET …/{id}, GET …/{id}/content, DELETE.
 *     Uploaded inputs are read with a `container_upload` block. Upload and download are free.
 *   · Run time: 1,550 free hours a month per organisation, then US$0.05/hour (5-minute minimum).
 * Everything uploaded or produced is deleted from the provider when the job ends; inputs also expire in an hour.
 */
import { ANTHROPIC_VERSION, callServerToolRequest, type ServerToolUsage } from './server-tools'
import { shapeRequestForModel, textOfContent } from './model-rules'

const FILES_URL = 'https://api.anthropic.com/v1/files'
export const MAX_OUT_FILES = 12
export const MAX_OUT_BYTES = 40 * 1024 * 1024

export interface RunnerFile { name: string; bytes: Buffer; mime: string }
export interface RunnerResult {
  ok: boolean
  text: string
  files: RunnerFile[]
  /** The commands and file writes the model ran, newest last: the source of the file. */
  code: string
  usage: { input: number; output: number; cacheRead: number; cacheWrite: number }
  model: string
  error: string | null
  latencyMs: number
}
export interface RunnerJob {
  models: readonly string[]
  system: string
  prompt: string
  inputs?: readonly RunnerFile[]
  /** Look at what was made; a string sends it back once for a fix, in the same container. */
  review?: (r: { text: string; files: RunnerFile[] }) => Promise<string | null> | string | null
  maxTokens?: number
  budgetMs?: number
  apiKey?: string
  fetchImpl?: typeof fetch
  now?: () => number
}

type Block = Record<string, unknown> & { type?: string }

/** The file ids in a response, in the order they were written. Pure. */
export function outputFileIds(content: readonly Block[]): string[] {
  const ids: string[] = []
  for (const b of content) {
    if (b.type !== 'bash_code_execution_tool_result' && b.type !== 'code_execution_tool_result') continue
    const inner = b.content as { content?: Array<{ file_id?: unknown }> } | undefined
    for (const o of Array.isArray(inner?.content) ? inner.content : []) if (typeof o?.file_id === 'string') ids.push(o.file_id)
  }
  return ids
}

/** What the model ran. Pure. */
export function codeOf(content: readonly Block[]): string {
  return content.filter(b => b.type === 'server_tool_use').map(b => {
    const i = (b.input ?? {}) as Record<string, unknown>
    return typeof i.command === 'string' && typeof i.path === 'string' ? '# ' + i.command + ' ' + i.path + '\n' + String(i.file_text ?? i.new_str ?? '') : String(i.command ?? i.code ?? '')
  }).filter(Boolean).join('\n\n')
}

export async function runInCodeSandbox(job: RunnerJob): Promise<RunnerResult> {
  const f = job.fetchImpl ?? fetch, key = job.apiKey ?? process.env.ANTHROPIC_API_KEY
  const now = job.now ?? Date.now, started = now(), end = started + (job.budgetMs ?? 240_000)
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  const out: RunnerResult = { ok: false, text: '', files: [], code: '', usage, model: job.models[0], error: null, latencyMs: 0 }
  const done = (error: string | null) => ({ ...out, ok: !error, error, latencyMs: now() - started })
  if (!key) return done('ANTHROPIC_API_KEY is not set')
  const headers = { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION }
  const api = (path: string, init: RequestInit = {}) => f(FILES_URL + path, { ...init, headers, signal: AbortSignal.timeout(60_000) })
  const cleanup: string[] = []
  try {
    const content: Block[] = [{ type: 'text', text: job.prompt }]
    for (const i of job.inputs ?? []) {
      const fd = new FormData()
      fd.append('file', new Blob([new Uint8Array(i.bytes)], { type: i.mime || 'application/octet-stream' }), i.name)
      fd.append('expires_in_seconds', '3600')
      const r = await api('', { method: 'POST', body: fd })
      if (!r.ok) return done('The file "' + i.name + '" could not be opened (HTTP ' + r.status + ')')
      const id = ((await r.json()) as { id?: string }).id
      if (!id) return done('The file "' + i.name + '" could not be opened')
      cleanup.push(id)
      content.push({ type: 'container_upload', file_id: id })
    }

    const messages: Array<{ role: 'user' | 'assistant'; content: Block[] }> = [{ role: 'user', content }]
    let container: string | null = null, model = 0, reviewed = false
    for (let turn = 0; turn < 10; turn++) {
      const left = end - now()
      if (left < 15_000) return done(out.files.length ? null : 'it took too long')
      const body = shapeRequestForModel(job.models[model], {
        model: job.models[model], max_tokens: job.maxTokens ?? 20_000, system: job.system, messages, cache_control: { type: 'ephemeral' },
        tools: [{ type: 'code_execution_20250825', name: 'code_execution' }], ...(container ? { container } : {}),
      })
      const r = await callServerToolRequest(body, { apiKey: key, fetchImpl: f, timeoutMs: left })
      if (!r.ok) {
        // A model this account cannot use, or one that refuses the tool: the next one, once, from the start.
        if ((r.status === 404 || r.status === 400) && turn === 0 && model < job.models.length - 1) { model++; turn = -1; continue }
        return done(out.files.length ? null : r.error)
      }
      out.model = job.models[model]
      const u: ServerToolUsage = r.response.usage ?? {}
      usage.input += u.input_tokens ?? 0; usage.output += u.output_tokens ?? 0
      usage.cacheRead += u.cache_read_input_tokens ?? 0; usage.cacheWrite += u.cache_creation_input_tokens ?? 0
      const blocks = r.response.content as Block[]
      container = (r.response as { container?: { id?: string } }).container?.id ?? container
      out.code = [out.code, codeOf(blocks)].filter(Boolean).join('\n\n')
      const said = textOfContent(blocks).trim()
      if (said) out.text = said
      for (const id of outputFileIds(blocks)) {
        cleanup.push(id)
        const meta = await api('/' + id)
        if (!meta.ok) continue
        const m = await meta.json() as { filename?: string; size_bytes?: number; mime_type?: string }
        if ((m.size_bytes ?? 0) > MAX_OUT_BYTES) continue
        const dl = await api('/' + id + '/content')
        if (!dl.ok) { console.error('[code-runner] output not downloaded: HTTP ' + dl.status); continue }
        const file = { name: String(m.filename ?? 'file').split('/').pop()!, bytes: Buffer.from(await dl.arrayBuffer()), mime: m.mime_type ?? 'application/octet-stream' }
        // The same name written again is the corrected copy.
        out.files = [...out.files.filter(x => x.name !== file.name), file].slice(-MAX_OUT_FILES)
      }
      messages.push({ role: 'assistant', content: blocks })
      if (r.response.stop_reason === 'pause_turn') continue
      if (r.response.stop_reason === 'max_tokens') { messages.push({ role: 'user', content: [{ type: 'text', text: 'Carry on from where you stopped and finish the job.' }] }); continue }
      const fix = !reviewed && job.review ? await job.review({ text: out.text, files: out.files }) : null
      if (!fix) return done(null)
      reviewed = true
      messages.push({ role: 'user', content: [{ type: 'text', text: fix }] })
    }
    return done(out.files.length ? null : 'it did not finish')
  } catch (e) {
    return done(out.files.length ? null : (e as Error).message)
  } finally {
    await Promise.all([...new Set(cleanup)].map(id => api('/' + id, { method: 'DELETE' }).catch(e => console.error('[code-runner] cleanup failed:', (e as Error).message))))
  }
}
