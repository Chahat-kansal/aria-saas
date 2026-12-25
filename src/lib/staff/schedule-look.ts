/**
 * TEAM-7 — how the roster looks. "Board" is light paper (the default): a day someone can work is a green cell, a day they can't is grey hatch,
 * leave is amber, and a shift is a solid block on top, so the four are told apart at a glance and never by colour alone (each also has a word).
 * "Dark" keeps the app's own colours with the same steps between them. Every pair of colours that meet is in PAIRS, and a test holds each to its
 * contrast. Pure and client-safe.
 */
export type Look = 'board' | 'dark'
export interface Colours {
  paper: string; up: string; line: string; text: string; muted: string
  free: string; offA: string; offB: string; leave: string; leaveInk: string
  /** A problem: the mark, and words about it. */ warn: string; warnInk: string
  /** Hours over and under what was agreed. */ over: string; under: string
  /** A shift, with white words. */ shift: string; /** The line round a shift. On dark paper the shift itself is too close to free time, so its edge is what sets it apart. */ edge: string; /** The ring round the shift that is open on the panel. */ ring: string
  /** Today, and what is picked. */ accent: string; /** An open shift: outline and words on paper. */ open: string
  /** One stripe per area, by its place in the list. Each is told apart from the shift colour it sits on. */ stripes: readonly string[]
  // The rest of the Team section (TeamLook.tsx).
  /** A card lying on the paper. */ card: string; /** A box to type in. */ field: string; /** Words on an accent button, or on a person's own colour. */ onAccent: string
  /** Done, approved, saved. */ ok: string; /** The ground behind a word about something wrong. */ badSoft: string
  /** The edge of a control, stronger than `line`; also the track of a switch that is off. */ rim: string; /** Under what floats: menus and sheets. */ shade: string
}
export const LOOKS: Record<Look, Colours> = {
  board: { paper: '#FBFAF6', up: '#F1EFE7', line: '#E4E1D8', text: '#1C2620', muted: '#5D6B63', free: '#DDF0E3', offA: '#DAD7CD', offB: '#ECEAE3', leave: '#FAE3B8', leaveInk: '#6B4200', warn: '#BA7517', warnInk: '#7A4A0A', over: '#9C2B1E', under: '#7A4A0A', shift: '#2D5240', edge: '#2D5240', ring: '#1C2620', accent: '#2D5240', open: '#7A4A0A', stripes: ['#F2C14E', '#7FD1E8', '#F49AC1', '#B8E986', '#FFA36C', '#C9B6FF'], card: '#FFFFFF', field: '#FFFFFF', onAccent: '#FFFFFF', ok: '#1F6B45', badSoft: '#F9DFDA', rim: '#BDBFB2', shade: 'rgba(28,38,32,.2)' },
  dark: { paper: '#17231C', up: '#22312A', line: '#33443B', text: '#E8EDE7', muted: '#A8B5A8', free: '#2A4234', offA: '#1C2420', offB: '#0C110E', leave: '#5E3F12', leaveInk: '#FBE3B5', warn: '#E39A3B', warnInk: '#F2C078', over: '#FFA79C', under: '#F2C078', shift: '#3B6B54', edge: '#B7DCC7', ring: '#FFFFFF', accent: '#9AD0B2', open: '#F2C078', stripes: ['#F2C14E', '#7FD1E8', '#F7A8CB', '#B8E986', '#FFA36C', '#C9B6FF'], card: '#131A16', field: '#1A2420', onAccent: '#14201A', ok: '#7FB897', badSoft: '#3A1C19', rim: '#4C6156', shade: 'rgba(0,0,0,.55)' },
}
export const hatchOf = (c: Colours) => `repeating-linear-gradient(45deg, ${c.offA} 0 3px, ${c.offB} 3px 8px)`

/** Words on what, for the test: 4.5 to 1 for words, 3 to 1 for a line, mark or stripe that has to be seen. */
export const PAIRS: Array<{ what: string; words: (c: Colours) => string; on: (c: Colours) => string; least: number }> = [
  ...(['paper', 'up', 'free', 'offA', 'offB'] as const).map(b => ({ what: `words on ${b}`, words: (c: Colours) => c.text, on: (c: Colours) => c[b], least: 4.5 })),
  ...(['paper', 'up', 'free'] as const).map(b => ({ what: `quiet words on ${b}`, words: (c: Colours) => c.muted, on: (c: Colours) => c[b], least: 4.5 })),
  { what: 'leave words on leave', words: c => c.leaveInk, on: c => c.leave, least: 4.5 },
  { what: 'white on a shift', words: () => '#FFFFFF', on: c => c.shift, least: 4.5 },
  ...(['paper', 'up'] as const).flatMap(b => (['over', 'under', 'warnInk', 'open', 'accent'] as const).map(w => ({ what: `${w} on ${b}`, words: (c: Colours) => c[w], on: (c: Colours) => c[b], least: 4.5 }))),
  { what: 'open shift words on free time', words: c => c.open, on: c => c.free, least: 4.5 },
  { what: 'the problem mark on a shift', words: c => c.stripes[0], on: c => c.shift, least: 3 },
  ...[0, 1, 2, 3, 4, 5].map(i => ({ what: `area stripe ${i + 1} on a shift`, words: (c: Colours) => c.stripes[i], on: (c: Colours) => c.shift, least: 3 })),
  { what: 'the picked ring on paper', words: c => c.ring, on: c => c.paper, least: 3 },
  ...(['card', 'field'] as const).flatMap(b => (['text', 'muted', 'accent', 'ok', 'warnInk', 'over'] as const).map(w => ({ what: `${w} on a ${b}`, words: (c: Colours) => c[w], on: (c: Colours) => c[b], least: 4.5 }))),
  ...(['paper', 'up', 'free'] as const).map(b => ({ what: `ok words on ${b}`, words: (c: Colours) => c.ok, on: (c: Colours) => c[b], least: 4.5 })),
  { what: 'words on an accent button', words: c => c.onAccent, on: c => c.accent, least: 4.5 },
  { what: 'accent words on their own soft ground', words: c => c.accent, on: c => c.free, least: 4.5 },
  { what: 'warning words on their own soft ground', words: c => c.warnInk, on: c => c.leave, least: 4.5 },
  { what: 'bad words on their own soft ground', words: c => c.over, on: c => c.badSoft, least: 4.5 },
  { what: 'words on the bad ground', words: c => c.text, on: c => c.badSoft, least: 4.5 },
  { what: 'the edge of a shift against free time', words: c => c.edge, on: c => c.free, least: 3 },
]
export function contrast(a: string, b: string): number {
  const l = (h: string) => { const v = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] }, x = l(a), y = l(b)
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05)
}
/** The same area keeps the same stripe all week: by its place in the shop's list of areas. null = no area, so no stripe. */
export const stripeOf = (areaId: string | null | undefined, list: string[], c: Colours): string | null => { const i = areaId ? list.indexOf(areaId) : -1; return i < 0 ? null : c.stripes[i % c.stripes.length] }
export const readLook = (raw: unknown): Look => (raw === 'dark' ? 'dark' : 'board')

/** Where the owner's choice is kept on this device (the roster page writes it: "Dark roster"). */
export const LOOK_KEY = 'aria.roster.look'
export function keptLook(): Look { try { return readLook((JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as { look?: unknown } | null)?.look) } catch { return 'board' } }

/** The colour names every Team page draws with. The first seven are the app's own, so a page that already uses them needs nothing. */
export const teamVars = (c: Colours): Record<string, string> => ({
  '--bg-base': c.paper, '--bg-surface': c.card, '--bg-elevated': c.up, '--text-primary': c.text, '--text-secondary': c.muted, '--text-tertiary': c.muted, '--divider': c.line,
  '--team-accent': c.accent, '--team-ok': c.ok, '--team-warn': c.warnInk, '--team-bad': c.over, '--team-on-accent': c.onAccent, '--team-field': c.field,
  '--team-ink': c.text, '--team-quiet': c.muted, '--team-card': c.card, '--team-up': c.up, '--team-rule': c.line, '--team-line': c.rim, '--team-track': c.rim,
  '--team-accent-soft': c.free, '--team-warn-soft': c.leave, '--team-bad-soft': c.badSoft, '--team-mark': c.warn, '--team-bar': c.edge, '--team-shade': c.shade,
  '--bg-input': c.field,
  /* The dashboard's Focus look (styles/look-next.css) has a few rules for every box, tick and outline under it, written with its own names. Here those names are the paper's. */
  '--nx-ink': c.text, '--nx-soft': c.muted, '--nx-mute': c.muted, '--nx-line': c.line, '--nx-ground': c.paper, '--nx-card': c.card, '--nx-raise': c.up, '--nx-bar': c.rim, '--nx-lime': c.accent, '--nx-lime-ink': c.onAccent, '--nx-lit': c.accent,
  '--nx-good': c.ok, '--nx-bad': c.over, '--nx-warn': c.warnInk, '--nx-cool': c.accent, '--nx-on': c.accent, '--nx-on-ink': c.onAccent,
  /* How much of a person's or a skill's own colour is left when it is used for words (ownInk): pale colours are unreadable on white. */ '--team-own': '35%',
})
/**
 * One style sheet for the section. Only "board" sets anything: with nothing set, every colour falls back to the one written beside it, which is the
 * dark one it had before, so "dark" cannot drift. Sheets and the shift panel over the roster have a dark skin of their own (grid-bits DARK); on board
 * they follow the page. A sheet drawn outside the section (a portal on <body>) gets the names by carrying the class `team-sheet`.
 */
export const teamCss = (): string => {
  const names = Object.entries(teamVars(LOOKS.board)).map(([k, v]) => `${k}:${v}`).join(';'), on = '[data-team-look="board"]'
  return `[data-team-look]{min-height:100%}${on},${on} [data-skin] :is(.team-sheet,[data-shift-panel]),body:has(${on})>.team-sheet{${names};color:${LOOKS.board.text};color-scheme:light}`
    + `${on}{background:${LOOKS.board.paper}}.aria-shell main#main-content:has(> ${on}){background:${LOOKS.board.paper}}${on} .m-example-ph::placeholder{color:${LOOKS.board.muted}!important}`
}
/**
 * Room on the right for the two round floating buttons (globals.css and their own files: 24px in, 52px wide), so a button at the end of a row is never
 * under one, wherever the page is scrolled. The Focus look puts one of them beside the other at the bottom, so there the last row can be scrolled clear as well. Measured with the 16px every Team page already leaves. A phone tucks the buttons away by itself; the
 * roster fills the screen and leaves its own room; the menu at the top is never beside them.
 */
export const FAB_ROOM = 64
export const roomCss = (): string => `@media (min-width:641px){[data-team-room]{padding-right:${FAB_ROOM}px}[data-team-room]>.team-nav{margin-right:-${FAB_ROOM}px}html[data-look="next"] [data-team-room]{padding-bottom:96px}}`
export const leavesRoom = (path: string): boolean => !path.startsWith('/dashboard/staff/roster')

/** A colour thinned to a tint. For any colour, a name included: adding two digits to the end only works for a plain hex. */
export const tint = (c: string, percent: number): string => 'color-mix(in srgb, ' + c + ' ' + percent + '%, transparent)'
/** Words in somebody's own colour, darkened on light paper so they can be read, exactly as picked on dark. */
export const ownInk = (c: string): string => 'color-mix(in srgb, ' + c + ' var(--team-own, 100%), ' + LOOKS.board.text + ')'
