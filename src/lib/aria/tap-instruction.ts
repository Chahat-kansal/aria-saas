/** The instruction one tap makes. The words are quoted so only that place changes. Pure. */
export function tapInstruction(target: string, how: 'replace' | 'change', wish: string): string {
  const quoted = '"' + target.replace(/\s+/g, ' ').trim().slice(0, 300) + '"'
  return how === 'replace'
    ? 'Change only the text that reads ' + quoted + '. It must now read exactly: "' + wish.trim() + '". Leave every other word, figure and the design as they are.'
    : 'Change only the part that reads ' + quoted + ': ' + wish.trim() + '. Leave everything else as it is.'
}
