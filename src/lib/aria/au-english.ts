// FIX-ROUND-7 P6 (phone audit 5, V9) — reel idea titles came back in US spelling ("Meet the Team Behind
// Your Favorites", "Your Next Favorite Discovery Awaits"). The prompt said "Australian small businesses"
// but never said which spelling to write in (RULE 19: give the fact, not a ban). One line, shared by the
// owner-facing copy prompts that did not already carry it (get-system-prompt.ts and the council prompts do).
export const AU_ENGLISH_LINE =
  'Write all text in Australian English spelling (favourite, colour, flavour, organise, recognise, centre, customise).'
