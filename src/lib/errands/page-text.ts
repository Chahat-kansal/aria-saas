/** A page as the model reads it: numbered controls, then words. */
import type { Snapshot } from './guard'

export function pageText(s: Snapshot): string {
  return 'PAGE: ' + s.title + '\nADDRESS: ' + s.url.slice(0, 300) + '\nCONTROLS:\n' + s.items.map(i => '[' + i.n + '] ' + i.tag + (i.type && i.tag === 'input' ? ':' + i.type : '') + ' ' + (i.text || i.name) + (i.text && i.name && i.tag !== 'a' ? ' (' + i.name.slice(0, 60) + ')' : '') + (i.value ? ' = ' + i.value : '') + (i.tag === 'a' && /^https/.test(i.href) ? ' -> ' + i.href.slice(0, 160) : '')).join('\n') + '\nTEXT:\n' + s.text
}
