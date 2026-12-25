// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { runInCodeSandbox, type RunnerJob, type RunnerResult } from '@/lib/ai/code-runner'
import { detectArtifactRequest, detectArtifactSize } from '../kinds'
import { detectWorkshop, workshopTitle } from './intent'
import { opensAs, readableText, safeOutputName } from './files'
import { changeWorkshop, checkFiles, openAnyFile, previewPage, runWorkshop, type WorkshopDeps } from './run'
import { planJob } from '@/lib/aria/jobs/run-job'

const ask = (m: string, files: string[] = []) => detectWorkshop(m, !!detectArtifactRequest(m), files)
const BID = 'ff5055a0-c351-4ada-817a-1804961035f3', AID = '11111111-1111-4111-8111-111111111111', VID = '22222222-2222-4222-8222-222222222222'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1])
const f = (name: string, bytes: Buffer | string) => ({ name, bytes: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), mime: 'application/octet-stream' })

describe('which asks go to the any-file maker', () => {
  it.each([
    ['Make me a DXF of a 900mm counter shelf', 'dxf'], ['create an .ics of our public holiday hours', 'ics'], ['build an stl cookie cutter shaped like a koala', 'stl'],
    ['can you make a vcard for my cafe', 'vcard'], ['write a python script that renames my photos', 'python'], ['make an epub of our recipes', 'epub'],
    ['generate a .geojson of my delivery zone', 'geojson'], ['give me a wav jingle for the phone', 'wav'], ['make a .xyz file of this', 'xyz'],
  ])('%s', (m, ext) => expect(ask(m)?.ext).toBe(ext))
  it.each(['design a logo for my coffee cart', 'design jar labels for our chilli oil', 'build me a landing page for catering', 'draw a floor plan with 12 tables', 'make a die-cut menu with crop marks', 'create a flyer mockup'])('design: %s', m => expect(ask(m)).not.toBeNull())
  // DESIGN-ROUTER-1 — printed paper goods moved to the page designer (a fraction of the cost), at their own size.
  it.each([['make business cards for me and Amit', 'card'], ['create a gift voucher', 'voucher'], ['design a loyalty card', 'card'], ['make a chalkboard style menu', undefined], ['make a certificate for my barista', 'a4_wide']])('%s goes to the page designer', (m, size) => {
    expect(ask(m)).toBeNull()
    const r = detectArtifactRequest(m)
    expect(r).not.toBeNull()
    if (size) expect(detectArtifactSize(m)).toBe(size)
  })
  it('converts and edits what is attached', () => {
    expect(ask('convert this to svg', ['a.png'])).toMatchObject({ convert: true, ext: 'svg' })
    expect(ask('turn this into a word doc', ['scan.pdf'])).toMatchObject({ convert: true })
    expect(ask('can you merge these', ['a.pdf', 'b.pdf'])).toMatchObject({ convert: true })
  })
  it.each(['how do I make a logo?', 'what is a dxf file', 'make me a menu', 'write a letter to my landlord', 'export my sales to excel', 'who is my best customer', 'how much did I make today?', 'draft next week\'s roster', 'should I make a website?', 'do I need a business card'])('left alone: %s', m => expect(ask(m)).toBeNull())
  it('a background job for a file goes to the workshop; the roster-and-order job goes to its own makers', () => {
    expect(planJob('Design a logo for the shop').maker).toBe('workshop')
    expect(planJob("Draft next week's roster and order")).toEqual({ maker: 'skills', slugs: ['order', 'roster'] })
  })
  it('names it in the owner’s words', () => {
    expect(workshopTitle('Can you please make me a gift voucher for Christmas?', null)).toBe('Gift voucher for Christmas')
    expect(workshopTitle('make', 'dxf')).toBeTruthy()
  })
})

describe('what code checks in the files', () => {
  it('names are safe and nothing that runs on tap is handed over', () => {
    expect(safeOutputName('../../My Logo (final).SVG')).toBe('my-logo-final.svg')
    for (const n of ['x.exe', 'x.apk', '.bashrc', 'x.lnk']) expect(safeOutputName(n)).toBeNull()
  })
  it('a file must be what its name says', () => {
    expect(opensAs('a.pdf', Buffer.from('hello'))).toBe(false)
    expect(opensAs('a.pdf', Buffer.from('%PDF-1.7'))).toBe(true)
    expect(opensAs('a.json', Buffer.from('{bad'))).toBe(false)
    expect(opensAs('a.weird', Buffer.from('x'))).toBe(true)
  })
  it('a figure from nowhere is named; one from the records, the ask or the given file is not', async () => {
    const c = await checkFiles([f('card.txt', 'Flat white $5.50. Voucher $50. Was $77.10. Lease $900.')], [5.5, 50], 'Lease $900')
    expect(c.strayFigures).toEqual(['$77.10'])
  })
  it('allergy wording is caught, unless it was in the file the owner gave', async () => {
    expect((await checkFiles([f('m.txt', 'Our brownie is gluten free.')], [], '')).dietary).toHaveLength(1)
    expect((await checkFiles([f('m.txt', 'Our brownie is gluten free.')], [], 'Our brownie is gluten free.')).dietary).toHaveLength(0)
  })
  it('reads the words in a spreadsheet', async () => {
    const X = await import('xlsx'); const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Rent', '$900']]), 'A')
    expect(await readableText('a.xlsx', X.write(wb, { type: 'buffer', bookType: 'xlsx' }))).toContain('$900')
  })
  it('the preview shows the picture, and a page with script is marked interactive', () => {
    expect(previewPage('T', [f('a.dxf', 'x')], f('preview.png', PNG)).html).toContain('data:image/png;base64,')
    expect(previewPage('T', [f('a.html', '<html><script>1</script></html>')], null).interactive).toBe(true)
  })
})

function deps(result: Partial<RunnerResult>, seen: { job?: RunnerJob } = {}) {
  const store = { nextVersionNo: vi.fn(async () => 1), uploadVersionFiles: vi.fn(async (_b, _a, _v, fs: Array<{ name: string; bytes: Buffer; mime: string }>) => fs.map(x => ({ name: x.name, path: BID + '/' + AID + '/v1/' + x.name, bytes: x.bytes.length, sha256: 'h', mime: x.mime }))), insertVersion: vi.fn(async (_row: Record<string, unknown>) => VID), updateHead: vi.fn(async (_b: string, _a: string, _p: Record<string, unknown>) => undefined) }
  const log = vi.fn(async (_r: Record<string, unknown>) => true)
  const d = {
    run: async (j: RunnerJob) => { seen.job = j; return { ok: true, text: 'Here is your card.', files: [], code: 'print(1)', usage: { input: 1000, output: 5000, cacheRead: 0, cacheWrite: 0 }, model: 'claude-sonnet-5-5', error: null, latencyMs: 9, ...result } },
    ledger: async () => ({ ledger: { business_id: BID, business_name: 'Sip', generated_at: 'now', figures: { a: { key: 'a', label: 'Takings', value: 120, unit: 'AUD', source_id: 's', as_of: null } }, tables: {}, unknown: [] }, turnId: 't', turn: {} }),
    persist: async () => 'stored', brand: async () => null, log, allow: async () => true, store,
  } as unknown as WorkshopDeps
  return { d, store, log }
}
const input = { businessId: BID, userId: null, conversationId: null, request: 'Design a $50 gift voucher', title: 'Gift voucher' }

describe('a made file', () => {
  it('is saved with its files and picture, ready, and the cost is recorded', async () => {
    const seen: { job?: RunnerJob } = {}
    const { d, store, log } = deps({ files: [f('voucher.pdf', '%PDF-1.7 x'), f('voucher.svg', '<svg><text>$50</text></svg>'), f('preview.png', PNG)] }, seen)
    const o = await runWorkshop(AID, input, d)
    expect(o.status).toBe('ready')
    expect(store.uploadVersionFiles.mock.calls[0][3].map(x => x.name)).toEqual(['w-voucher.pdf', 'w-voucher.svg', 'artifact.png'])
    expect(store.insertVersion.mock.calls[0][0]).toMatchObject({ source_kind: 'python', status: 'ready' })
    expect(log.mock.calls[0][0]).toMatchObject({ cost_usd_cents: 5, success: true })
    expect(seen.job!.inputs![0].name).toBe('records.json')
  })
  it('a page is stored so the storage host can never run it', async () => {
    const { d, store } = deps({ files: [f('site.html', '<html>hi</html>'), f('preview.png', PNG)] })
    await runWorkshop(AID, input, d)
    expect(store.uploadVersionFiles.mock.calls[0][3][0].mime).toBe('application/octet-stream')
  })
  it('a figure from nowhere makes it partly done, and says which', async () => {
    const { d } = deps({ files: [f('a.txt', 'Save $33.33'), f('preview.png', PNG)] })
    const o = await runWorkshop(AID, input, d)
    expect(o.status).toBe('partial'); expect(o.statusNote).toContain('$33.33')
  })
  it('nothing made, or allergy wording kept, is a plain failure and never a file', async () => {
    const a = deps({ files: [], text: 'I need the logo first.' }); expect(await runWorkshop(AID, input, a.d)).toMatchObject({ status: 'failed', statusNote: 'I need the logo first.' })
    const b = deps({ files: [f('m.txt', 'This cake is gluten free.')] }); expect((await runWorkshop(AID, input, b.d)).status).toBe('failed')
    expect(b.store.uploadVersionFiles).not.toHaveBeenCalled()
  })
  it('a failed change leaves the last good version in place', async () => {
    const { d, store } = deps({ ok: false, error: 'HTTP 529', files: [] })
    const o = await runWorkshop(AID, { ...input, instruction: 'make it blue' }, d)
    expect(o.statusNote).toMatch(/too busy/); expect(store.updateHead).not.toHaveBeenCalled()
  })
  it('a change gets the current files; an ordinary document is not claimed', async () => {
    const seen: { job?: RunnerJob } = {}
    const { d } = deps({ files: [f('a.txt', 'x'), f('preview.png', PNG)] }, seen)
    Object.assign(d.store!, { readHead: async () => ({ data_snapshot: { engine: 'workshop' }, current_version_id: VID, task_prompt: 'r', title: 'T', conversation_id: null }), readVersion: async () => ({ id: VID, version_no: 1 }), listWorkshopFiles: async () => ['a.txt'], downloadArtifactFile: async () => Buffer.from('old') })
    expect(await changeWorkshop({ businessId: BID, userId: null, artifactId: AID, instruction: 'make it blue' }, d)).toMatchObject({ status: 'ready' })
    expect(seen.job!.inputs!.map(i => i.name)).toEqual(['records.json', 'a.txt'])
    Object.assign(d.store!, { readHead: async () => ({ data_snapshot: { engine: 'brain-8' } }) })
    expect(await changeWorkshop({ businessId: BID, userId: null, artifactId: AID, instruction: 'make it blue' }, d)).toBeNull()
  })
  it('opens a strange file and answers; a file it cannot open is said plainly', async () => {
    expect((await openAnyFile({ businessId: BID, question: 'what is this', files: [f('a.dwg', 'x')] }, deps({ text: 'A floor plan with 12 tables.' }).d)).text).toContain('12 tables')
    expect((await openAnyFile({ businessId: BID, question: 'what is this', files: [f('a.dwg', 'x')] }, deps({ ok: false, text: '', error: 'HTTP 500' }).d)).text).toMatch(/couldn’t open a\.dwg/)
  })
})

describe('the sealed computer', () => {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status })
  const result = (id: string) => ({ type: 'bash_code_execution_tool_result', content: { type: 'bash_code_execution_result', content: [{ type: 'bash_code_execution_output', file_id: id }] } })
  it('uploads, carries on after a pause in the same container, asks once for a fix, then deletes everything', async () => {
    const calls: Array<{ m: string; u: string; b?: Record<string, unknown> }> = []
    const turns = [
      { content: [{ type: 'server_tool_use', name: 'bash_code_execution', input: { command: 'make' } }], stop_reason: 'pause_turn', container: { id: 'c1' }, usage: { input_tokens: 10, output_tokens: 5 } },
      { content: [result('f1'), { type: 'text', text: 'one' }], stop_reason: 'end_turn', container: { id: 'c1' }, usage: { output_tokens: 5 } },
      { content: [result('f2'), { type: 'text', text: 'two' }], stop_reason: 'end_turn', container: { id: 'c1' } },
    ]
    const fetchImpl = (async (u: string, i: RequestInit = {}) => {
      calls.push({ m: i.method ?? 'GET', u, b: typeof i.body === 'string' ? JSON.parse(i.body) : undefined })
      if (u.endsWith('/messages')) return json(turns.shift())
      if (i.method === 'POST') return json({ id: 'in1' })
      if (u.endsWith('/content')) return new Response(u.includes('f2') ? 'new' : 'old')
      return json({ filename: 'a.txt', size_bytes: 3 })
    }) as unknown as typeof fetch
    const review = vi.fn(async () => 'fix it')
    const r = await runInCodeSandbox({ models: ['claude-sonnet-5-5'], system: 's', prompt: 'p', inputs: [f('in.bin', 'x')], review, apiKey: 'k', fetchImpl })
    expect(r).toMatchObject({ ok: true, text: 'two', code: 'make', usage: { input: 10, output: 10 } })
    expect(r.files.map(x => x.bytes.toString())).toEqual(['new'])
    expect(review).toHaveBeenCalledTimes(1)
    const msgs = calls.filter(c => c.u.endsWith('/messages'))
    expect(msgs[1].b!.container).toBe('c1')
    expect(calls.filter(c => c.m === 'DELETE').map(c => c.u.split('/').pop()).sort()).toEqual(['f1', 'f2', 'in1'])
  })
  it('falls back to the next model when the first is refused', async () => {
    const used: string[] = []
    const fetchImpl = (async (_u: string, i: RequestInit = {}) => { const b = JSON.parse(String(i.body)); used.push(b.model); return used.length === 1 ? json({}, 404) : json({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }) }) as unknown as typeof fetch
    expect((await runInCodeSandbox({ models: ['claude-sonnet-5-5', 'claude-sonnet-4-6'], system: '', prompt: '', apiKey: 'k', fetchImpl })).model).toBe('claude-sonnet-4-6')
    expect(used).toEqual(['claude-sonnet-5-5', 'claude-sonnet-4-6'])
  })
})
