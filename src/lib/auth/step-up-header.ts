// AUTH-HARDEN-1 — the header a step-up token travels in. Its own file so client components can
// import it without pulling server code (step-up.ts imports crypto via the token signer).
export const STEPUP_HEADER = 'x-aria-stepup'
