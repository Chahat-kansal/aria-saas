/**
 * MICRO-10 — the motion library's stylesheet, injected once into <head> on first use. A string,
 * not a .css import, so it works from any client component (and from the jsdom render tests, which
 * compile components with esbuild and have no CSS loader). Every animated rule sits inside
 * `prefers-reduced-motion: no-preference`; under reduce, state changes are instant.
 *
 * Classes are prefixed `mx-` so they cannot collide with the Ask surface's contract classes.
 */
export const MOTION_STYLE_ID = 'aria-motion-css'

export const MOTION_CSS = `
.mx-focus:focus-visible{outline:2px solid #7FB897;outline-offset:2px}

/* 01 toggle squash */
.mx-toggle{position:relative;display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;padding:0;border:0;background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent;flex-shrink:0}
.mx-toggle[disabled]{cursor:not-allowed;opacity:.5}
.mx-toggle-track{position:relative;display:block;width:48px;height:28px;border-radius:14px;background:rgba(45,82,64,.18)}
.mx-toggle[aria-checked="true"] .mx-toggle-track{background:#2D5240}
.mx-toggle-thumb{position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:11px;background:#fff;box-shadow:0 1px 3px rgba(16,24,40,.25)}
.mx-toggle[aria-checked="true"] .mx-toggle-thumb{transform:translateX(20px);background:#7FB897}
@media (prefers-reduced-motion:no-preference){
  .mx-toggle-track{transition:background-color .22s ease}
  .mx-toggle-thumb{transition:transform .32s cubic-bezier(.34,1.56,.64,1),background-color .22s ease}
  .mx-toggle.mx-squash .mx-toggle-thumb{animation:mx-squash .32s ease-out}
}
@keyframes mx-squash{0%{scale:1 1}45%{scale:1.32 .76}100%{scale:1 1}}

/* 02 hold to confirm */
.mx-hold{position:relative;overflow:hidden;min-height:44px;min-width:44px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation}
.mx-hold-fill{position:absolute;inset:0;transform-origin:left center;background:rgba(127,184,151,.55);pointer-events:none;transform:scaleX(var(--mx-p,0))}
.mx-hold-label{position:relative}
.mx-hold[data-state="armed"]{box-shadow:0 0 0 2px #7FB897 inset}
.mx-hold-hint{display:block;font-size:12px;color:#475467;margin-top:4px}

/* 04 tab pill */
.mx-pill-host{isolation:isolate} /* positioned by the hook only when static — .nav on Ask is absolute */
.mx-pill{position:absolute;z-index:0;pointer-events:none;border-radius:999px}
.mx-pill-host[data-mx-pill="on"]>:is(.on,[aria-pressed="true"],[aria-selected="true"],[aria-current="page"]){background:transparent!important;border-color:transparent!important}
.mx-pill-host[data-mx-pill="under"]>:is(.on,[aria-pressed="true"],[aria-selected="true"],[aria-current="page"]){border-bottom-color:transparent!important}
.mx-pill-host>*{position:relative;z-index:1}
.mx-pill-host>.mx-pill{position:absolute;z-index:0}
@media (prefers-reduced-motion:no-preference){
  .mx-pill{transition:left .34s cubic-bezier(.34,1.3,.64,1),top .34s cubic-bezier(.34,1.3,.64,1),width .34s cubic-bezier(.34,1.3,.64,1),height .34s ease}
}

/* 05 skeleton handoff */
.mx-handoff{display:grid}
.mx-handoff>.mx-layer{grid-area:1/1;min-width:0}
.mx-skel{display:block;border-radius:8px;background:linear-gradient(90deg,rgba(127,184,151,.14),rgba(127,184,151,.30),rgba(127,184,151,.14));background-size:200% 100%}
.mx-skel-line{height:12px;margin:8px 0}
@media (prefers-reduced-motion:no-preference){
  .mx-skel{animation:mx-shimmer 1.4s linear infinite}
  .mx-handoff>.mx-layer{transition:opacity .28s ease,filter .28s ease}
  .mx-handoff>.mx-layer.mx-out{opacity:0;filter:blur(2px)}
}
.mx-handoff>.mx-layer.mx-gone{display:none}
@keyframes mx-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}

/* 06 button -> progress */
.mx-prog{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;min-width:44px;overflow:hidden;white-space:nowrap}
.mx-prog-spin{width:18px;height:18px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;display:inline-block}
.mx-prog-bar{position:absolute;left:0;bottom:0;height:3px;background:#7FB897;width:var(--mx-p,0%)}
@media (prefers-reduced-motion:no-preference){
  .mx-prog{transition:width .3s cubic-bezier(.34,1.3,.64,1),border-radius .3s ease,background-color .2s ease}
  .mx-prog-spin{animation:mx-spin .8s linear infinite}
  .mx-prog-bar{transition:width .25s ease}
  .mx-prog[data-phase="success"] .mx-prog-icon,.mx-prog[data-phase="error"] .mx-prog-icon{animation:mx-pop .36s cubic-bezier(.34,1.56,.64,1)}
}
@keyframes mx-spin{to{transform:rotate(360deg)}}
@keyframes mx-pop{0%{transform:scale(.4);opacity:0}100%{transform:scale(1);opacity:1}}

/* 08 search expand */
.mx-search{display:inline-flex;align-items:center;min-height:44px;border-radius:22px;background:rgba(45,82,64,.06);overflow:hidden;max-width:100%}
.mx-search-btn{min-width:44px;min-height:44px;border:0;background:transparent;cursor:pointer;color:#2D5240;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.mx-search-input{border:0;background:transparent;outline:none;font:inherit;font-size:16px;color:inherit;min-width:0;width:0;padding:0;opacity:0}
.mx-search[data-open="true"] .mx-search-input{width:var(--mx-w,220px);padding:0 12px 0 0;opacity:1}
@media (prefers-reduced-motion:no-preference){
  .mx-search-input{transition:width .32s cubic-bezier(.34,1.2,.64,1),opacity .2s ease,padding .32s ease}
}

/* 10 liquid heart */
.mx-heart{position:relative;display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;border:0;background:transparent;cursor:pointer;padding:0;color:#2D5240;-webkit-tap-highlight-color:transparent}
.mx-burst{position:absolute;inset:0;pointer-events:none;overflow:visible}
.mx-burst i{position:absolute;left:50%;top:50%;width:5px;height:5px;margin:-2.5px;border-radius:50%;background:#7FB897;opacity:0}
@media (prefers-reduced-motion:no-preference){
  .mx-burst.mx-go i{animation:mx-burst .55s cubic-bezier(.2,.8,.3,1) forwards}
  .mx-heart.mx-go svg{animation:mx-pop .4s cubic-bezier(.34,1.56,.64,1)}
}
@keyframes mx-burst{0%{opacity:1;transform:translate(0,0) scale(1)}100%{opacity:0;transform:translate(var(--mx-x),var(--mx-y)) scale(.4)}}

@media (max-width:420px){.mx-search[data-open="true"] .mx-search-input{width:min(var(--mx-w,220px),calc(100vw - 120px))}}
`

/** Inject the stylesheet once per document. Safe to call on every render. */
export function ensureMotionStyles(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): void {
  if (!doc || doc.getElementById(MOTION_STYLE_ID)) return
  const el = doc.createElement('style')
  el.id = MOTION_STYLE_ID
  el.textContent = MOTION_CSS
  doc.head.appendChild(el)
}
