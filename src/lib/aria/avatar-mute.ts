/**
 * ASK-PARITY-1 PHASE 5 — MUTE ARIA'S READ-ALOUD.
 *
 * The avatar speaks every settled reply (AriaAvatarMount → AriaTalkingHead) and there was no way to
 * stop it — in a café at 7am, or on a phone on the train, that is a reason to stop using the page.
 * The choice is per DEVICE (localStorage), because "this laptop is in the office" is a fact about
 * the device, not the account. Every storage touch is wrapped: private mode and a full quota throw.
 */
export const AVATAR_MUTE_KEY = 'aria.avatar.muted'

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function store(s?: StorageLike | null): StorageLike | null {
  if (s) return s
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}

export function readAvatarMuted(s?: StorageLike | null): boolean {
  try { return store(s)?.getItem(AVATAR_MUTE_KEY) === '1' } catch { return false }
}

export function writeAvatarMuted(muted: boolean, s?: StorageLike | null): void {
  try { store(s)?.setItem(AVATAR_MUTE_KEY, muted ? '1' : '0') } catch { /* the toggle still works for this visit */ }
}

/**
 * What the avatar is handed to speak. Muted → nothing. Unmuted → the settled reply, EXCEPT one that
 * arrived while muted: unmuting must not suddenly read out an answer the owner already read.
 */
export function avatarSpeechText(settled: string, muted: boolean, silenced: string): string {
  if (muted) return ''
  if (settled && settled === silenced) return ''
  return settled
}
