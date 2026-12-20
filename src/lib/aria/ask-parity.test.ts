import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * ASK-PARITY-1 — the default Ask Aria surface must USE what the route returns.
 *
 * Vitest here cannot render .tsx, so the logic lives in tested .ts modules and these assertions
 * pin the WIRING: that the surface reads each field and hands it to the shared renderer. Each one
 * names the regression it would catch.
 */
const root = join(__dirname, '..', '..', '..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const SURFACE = 'src/components/ask-aria-ax/AskAriaTransition.tsx'

describe('ASK-PARITY-1 P1 — deliverables and downloads reach the default surface', () => {
  const s = read(SURFACE)

  it('a live turn keeps the route’s downloads and deliverable', () => {
    expect(s).toMatch(/downloads:\s*normaliseDownloads\(result\?\.downloads\)/)
    expect(s).toMatch(/deliverable:\s*normaliseDeliverable\(result\?\.deliverable\)/)
  })

  it('both are rendered through the shared components, not a second copy', () => {
    expect(s).toMatch(/<DeliverableToolbar[^>]*deliverable=\{t\.deliverable\}/)
    expect(s).toMatch(/<TurnDownloads[^>]*downloads=\{t\.downloads\}/)
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).toMatch(/<TurnDownloads downloads=\{m\.downloads\}/)
    // the toolbar was MOVED out of classic: exactly one definition exists
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).not.toMatch(/function DeliverableToolbar\(/)
  })

  it('a reopened thread keeps its files and fetches its stored deliverable', () => {
    expect(s).toMatch(/downloads:\s*recoverStoredDownloads\(m\.role/)
    expect(s).toMatch(/deliverableIds:[^\n]*extractDeliverableIds\(m\.content\)/)
    expect(s).toContain("'/api/aria/deliverables?id=' + encodeURIComponent(id)")
    const route = read('src/app/api/aria/deliverables/route.ts')
    // scoped to the caller's business, never another's
    expect(route).toMatch(/\.eq\('business_id', bid\)\s*\n\s*\.eq\('id', id\)/)
  })
})

describe('ASK-PARITY-1 P3 — full attachments, paste and drop on the default surface', () => {
  const s = read(SURFACE)
  const hook = read('src/components/ask-aria-ax/useAriaStream.ts')

  it('the stream hook sends files as multipart and Retry resends them', () => {
    expect(hook).toMatch(/const req = buildAskRequest\(body, files\)/)
    expect(hook).toMatch(/body: req\.body/)
    expect(hook).toMatch(/return send\(body, onDone, lastFilesRef\.current\)/)
  })

  it('a question carries the attached files; regenerate/edit never do', () => {
    expect(s).toMatch(/const files = branch \? \[\] : attachedFiles/)
    expect(s).toMatch(/\}, undefined, files\)/)
  })

  it('attach button, paste and drop all feed the same addFiles', () => {
    expect(s).toMatch(/accept=\{ATTACH_ACCEPT\}[\s\S]{0,120}onChange=\{e => \{ addFiles\(/)
    expect((s.match(/onPaste=\{onPasteFiles\}/g) ?? []).length).toBe(2)
    expect(s).toMatch(/onDrop=\{e => \{[\s\S]{0,240}addFiles\(Array\.from\(e\.dataTransfer\.files/)
  })

  it('the receipt reader is kept (RULE 0), and classic reads the same accept list', () => {
    // PARITY-3 P1 (21 Dec 2026) — CHANGED, not dropped: a docket PHOTO now goes to
    // /api/aria/ask/photo-proposal, which runs the SAME reader (readDocument) and returns the same
    // `document`, so the same summary is shown — plus a propose-only stock-receipt card. Any other
    // file still goes to the original /api/aria/ask/upload route.
    expect(s).toContain("? await fetch('/api/aria/ask/photo-proposal'")
    expect(s).toContain(": await fetch('/api/aria/ask/upload'")
    expect(read('src/app/api/aria/ask/photo-proposal/route.ts')).toContain('document = await readDocument(base64, file.type)')
    expect(s).toContain("'Document read: ' + doc.type")
    expect(s).toContain('aria-label="Read a receipt or invoice"')
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).toContain('accept={ATTACH_ACCEPT}')
  })
})

describe('ASK-PARITY-1 P5 — read-aloud mute', () => {
  const s = read(SURFACE)
  it('the avatar is handed the mute-filtered text, never the raw settled reply', () => {
    expect(s).toContain('<AriaAvatarMount replyText={avatarText} speaking={isBusy} />')
    // VOICE-1 P3 (20 Dec 2026) — changed: while hands-busy voice mode is on, HandsBusyVoice owns
    // speech and the avatar is handed '' so a reply is never spoken twice. Off (the default, and
    // always when no voice provider is connected) the line is exactly the mute filter it was.
    expect(s).toMatch(/const avatarText = (handsBusy \? '' : )?avatarSpeechText\(settledReply, muted, silenced\)/)
  })
  it('the toggle persists and stops speech already playing', () => {
    expect(s).toMatch(/writeAvatarMuted\(next\)/)
    expect(s).toMatch(/m\.stopAriaSpeech\(\)/)
    expect(s).toMatch(/onClick=\{toggleMute\}/)
  })
})

describe('ASK-PARITY-1 P6 — export a conversation', () => {
  const s = read(SURFACE)
  it('three real exports, built from the rendered turns', () => {
    expect(s).toMatch(/onClick=\{\(\) => exportThread\('md'\)\}/)
    expect(s).toMatch(/onClick=\{\(\) => exportThread\('html'\)\}/)
    expect(s).toMatch(/onClick=\{\(\) => exportThread\('print'\)\}/)
    expect(s).toMatch(/saveTextFile\(exportFilename\(title, 'md'\), 'text\/markdown;charset=utf-8', threadToMarkdown\(input\)\)/)
    expect(s).toMatch(/turns: turns\.filter\(t => !t\.streaming && !t\.plan\)/)
  })
  it('a blocked print window is said, not swallowed', () => {
    expect(s).toMatch(/printHtmlDocument\(html\)\s*\n?\s*\?/)
    expect(s).toContain('Your browser blocked the print window')
  })
})
