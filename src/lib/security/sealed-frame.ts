// LIVE-REPAIR-1 — the ONE rule for any frame that shows generated HTML (model output or an
// owner's build): scripts may run, but the frame NEVER shares Aria's origin.
//
// WHY THIS EXISTS: three frames carried `sandbox="allow-scripts allow-same-origin"`
// (ProjectBuilder's preview and both BlockRenderer `live_render` frames) while four others
// (PreviewPanel, share/output, two in ask-aria/classic) already ran the same kind of content
// without same-origin. With scripts AND same-origin on content served from Aria's own origin
// (a blob: URL or srcdoc), the embedded page can read the owner's storage, send the owner's
// cookies and remove its own sandbox — it is no sandbox at all. Proven in a real browser by
// `npx tsx scripts/seal-attack-check.ts` (see docs/aria/RUN-LIVE-REPAIR-1.md).
//
// Founder requirement, 18 Dec 2026: "we need to make sure that no sandbox data leak happens,
// we need everything sealed."
//
// RULE 0: a sealed frame has no storage of its own (localStorage, sessionStorage and
// document.cookie throw in an opaque origin). Generated pages that use them used to work, so
// SEALED_FRAME_SHIM gives them an in-memory stand-in. Nothing a page could do before stops
// working, except reaching Aria.

/** For frames that only display and post messages (the `live_render` blocks). */
export const SEALED_FRAME_SANDBOX = 'allow-scripts'

/** For frames whose content is an app with forms and dialogs (the builder preview). */
export const SEALED_FRAME_SANDBOX_INTERACTIVE = 'allow-scripts allow-forms allow-modals'

/** In-memory localStorage / sessionStorage / document.cookie, installed only where the real one throws. */
export const SEALED_FRAME_SHIM =
  '<script data-aria-sealed-frame>(function(){' +
  'function mk(){var m={};return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},' +
  'setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},' +
  'key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}}' +
  "['localStorage','sessionStorage'].forEach(function(n){var ok=false;" +
  "try{window[n].getItem('__aria_probe');ok=true}catch(e){ok=false}" +
  'if(!ok){try{Object.defineProperty(window,n,{value:mk(),configurable:true})}catch(e){}}});' +
  "try{void document.cookie}catch(e){try{var c='';Object.defineProperty(document,'cookie',{get:function(){return c}," +
  'set:function(v){c=String(v).split(\';\')[0]},configurable:true})}catch(e2){}}' +
  '})();</script>'

/**
 * Put the storage stand-in ahead of every other script in a generated page.
 * Idempotent. Goes straight after <head> when there is one, otherwise at the very start
 * (a fragment with no <head> is still parsed as a document by the browser).
 */
export function sealHtml(html: string): string {
  if (html.includes('data-aria-sealed-frame')) return html
  const head = /<head[^>]*>/i.exec(html)
  if (head) {
    const at = head.index + head[0].length
    return html.slice(0, at) + SEALED_FRAME_SHIM + html.slice(at)
  }
  return SEALED_FRAME_SHIM + html
}
