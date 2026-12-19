/**
 * PARITY-15A PHASE 2 — THE KEYBOARD SHORTCUT SHEET, AND THE ONE LIST BEHIND IT.
 *
 * A shortcut sheet that lists keys nothing handles is the "exists, looks correct, does nothing"
 * failure in its purest form. So there is ONE registry, below, and it has two kinds of entry:
 *
 *   · `action`  — handled by `KeyboardShortcuts` through `matchShortcut()` in this file. The test
 *                 proves every one of these is matched AND that the component has a handler for it.
 *   · `owner`   — handled by a component that already existed before this sprint (⌘K in
 *                 AriaCommandBar, `[` in Sidebar, Enter in the Ask composer, ⌘↵ in ProposalCard).
 *                 The test proves each named owner file still contains its key check, so the sheet
 *                 cannot keep advertising a key that someone later removes.
 *
 * Nothing here knows about React or the DOM beyond a key-event-shaped object, so it is testable in
 * the node test environment this repo uses.
 */

export type ShortcutAction =
  | 'open-sheet'
  | 'new-chat'
  | 'focus-composer'
  | 'go-dashboard'
  | 'go-ask'
  | 'go-usage'

export interface ShortcutEntry {
  /** what the sheet shows, one <kbd> per element; a space-separated string is a sequence */
  keys: string[]
  label: string
  scope: 'Everywhere' | 'Ask Aria'
  /** handled by KeyboardShortcuts */
  action?: ShortcutAction
  /** handled elsewhere: the repo path that owns it, and the source text that proves it still does */
  owner?: { file: string; proof: string }
}

export const SHORTCUTS: ShortcutEntry[] = [
  { keys: ['⌘/Ctrl', 'K'], label: 'Search pages and past threads, or ask Aria', scope: 'Everywhere',
    owner: { file: 'src/components/aria/AriaCommandBar.tsx', proof: "(e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')" } },
  { keys: ['?'], label: 'Show this list of shortcuts', scope: 'Everywhere', action: 'open-sheet' },
  { keys: ['⌘/Ctrl', '/'], label: 'Start a new Ask Aria chat', scope: 'Everywhere', action: 'new-chat' },
  { keys: ['g', 'd'], label: 'Go to the dashboard', scope: 'Everywhere', action: 'go-dashboard' },
  { keys: ['g', 'a'], label: 'Go to Ask Aria', scope: 'Everywhere', action: 'go-ask' },
  { keys: ['g', 'u'], label: 'Go to AI usage & spend', scope: 'Everywhere', action: 'go-usage' },
  { keys: ['['], label: 'Collapse or expand the sidebar', scope: 'Everywhere',
    owner: { file: 'src/components/dashboard/Sidebar.tsx', proof: "if (e.key === '[') setCollapsed(c => !c);" } },
  { keys: ['Esc'], label: 'Close the open panel or search', scope: 'Everywhere',
    owner: { file: 'src/components/aria/AriaCommandBar.tsx', proof: "if (e.key === 'Escape') setOpen(false);" } },
  { keys: ['/'], label: 'Jump to the message box', scope: 'Ask Aria', action: 'focus-composer' },
  { keys: ['Enter'], label: 'Send your message', scope: 'Ask Aria',
    owner: { file: 'src/components/ask-aria-ax/AskAriaTransition.tsx', proof: "if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(input) }" } },
  { keys: ['Shift', 'Enter'], label: 'New line in your message', scope: 'Ask Aria',
    owner: { file: 'src/components/ask-aria-ax/AskAriaTransition.tsx', proof: "e.key === 'Enter' && !e.shiftKey" } },
  { keys: ['⌘/Ctrl', 'Enter'], label: 'Approve the proposal on screen', scope: 'Ask Aria',
    owner: { file: 'src/components/ask-aria-ax/ProposalCard.tsx', proof: "(e.metaKey || e.ctrlKey) && e.key === 'Enter'" } },
]

/** Where the `g …` jumps go. */
export const SHORTCUT_ROUTES: Record<'go-dashboard' | 'go-ask' | 'go-usage', string> = {
  'go-dashboard': '/dashboard',
  'go-ask': '/dashboard/ask-aria',
  'go-usage': '/dashboard/settings/ai-usage',
}

/** DOM hooks on the Ask surface (data attributes only — that file's logic is not ours). */
export const SHORTCUT_TARGETS = {
  composer: '[data-shortcut="composer"]',
  newChat: '[data-shortcut="new-chat"]',
} as const

export interface KeyLike {
  key: string
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  /** true when the event came from an input, textarea, select or contenteditable */
  typing: boolean
}

export interface MatchState {
  /** a `g` was pressed and the next key completes a sequence */
  pendingG: boolean
}

export interface MatchResult {
  action: ShortcutAction | null
  /** the new pending-g state */
  pendingG: boolean
}

/**
 * Which action, if any, a key press triggers. Plain keys never fire while the owner is typing —
 * pressing `?` in a question must type a question mark. ⌘/Ctrl+/ fires even in a text box, the way
 * "new chat" does in every chat product.
 */
export function matchShortcut(e: KeyLike, state: MatchState): MatchResult {
  const mod = Boolean(e.metaKey || e.ctrlKey)
  if (mod && !e.altKey && e.key === '/') return { action: 'new-chat', pendingG: false }
  if (mod || e.altKey || e.typing) return { action: null, pendingG: false }

  if (state.pendingG) {
    const k = e.key.toLowerCase()
    if (k === 'd') return { action: 'go-dashboard', pendingG: false }
    if (k === 'a') return { action: 'go-ask', pendingG: false }
    if (k === 'u') return { action: 'go-usage', pendingG: false }
    return { action: null, pendingG: false }
  }
  if (e.key === '?') return { action: 'open-sheet', pendingG: false }
  if (e.key === '/') return { action: 'focus-composer', pendingG: false }
  if (e.key === 'g' || e.key === 'G') return { action: null, pendingG: true }
  return { action: null, pendingG: false }
}
