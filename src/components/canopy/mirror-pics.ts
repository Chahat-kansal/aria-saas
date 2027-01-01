/**
 * CANOPY-MIRROR-2 — pictures the page draws itself (the 3D shop, charts, signatures, a photo just picked). They are not in the page's text, so
 * the recorder can't see them: each one is photographed when it has changed, about once a second, and a backdrop four times a minute.
 */
type Drawn = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement
const EVERY = 1000, BACKDROP = 15_000, WIDE = 960
const docs = (d: Document): Document[] => [d, ...[...d.querySelectorAll('iframe')].flatMap(f => { try { return f.contentDocument ? docs(f.contentDocument) : [] } catch { return [] } })]
const seen = (e: Element) => { const r = e.getBoundingClientRect(), v = e.ownerDocument.defaultView; return r.width > 12 && r.height > 12 && !!v && r.bottom > 0 && r.right > 0 && r.top < v.innerHeight && r.left < v.innerWidth && (e as HTMLElement).checkVisibility?.({ checkVisibilityCSS: true }) !== false }
const backdrop = (e: Element) => e.tagName === 'CANVAS' && (e.ownerDocument.defaultView!.getComputedStyle(e).pointerEvents === 'none' || !!e.closest('[aria-hidden="true"]'))

let tiny: CanvasRenderingContext2D | null = null
/** Nothing on it at all? */
function empty(c: HTMLCanvasElement) { if (!tiny) { const t = document.createElement('canvas'); t.width = t.height = 16; tiny = t.getContext('2d', { willReadFrequently: true }) } if (!tiny) return false; tiny.clearRect(0, 0, 16, 16); tiny.drawImage(c, 0, 0, 16, 16); return !tiny.getImageData(0, 0, 16, 16).data.some((v, i) => i % 4 === 3 && v > 0) }

export function camera(send: (p: { node: number; d: string }) => void) {
  let timer: ReturnType<typeof setInterval> | undefined
  const last = new Map<number, string>(), when = new Map<number, number>()
  function take(e: Drawn, id: number, left = 45) {
    const w = e.tagName === 'CANVAS' ? (e as HTMLCanvasElement).width : (e as HTMLImageElement).naturalWidth || (e as HTMLVideoElement).videoWidth, h = e.tagName === 'CANVAS' ? (e as HTMLCanvasElement).height : (e as HTMLImageElement).naturalHeight || (e as HTMLVideoElement).videoHeight
    if (!w || !h) return
    const by = Math.min(1, WIDE / w), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * by)); c.height = Math.max(1, Math.round(h * by))
    try { c.getContext('2d')!.drawImage(e, 0, 0, c.width, c.height)
      if (left && e.tagName === 'CANVAS' && empty(c)) { e.ownerDocument.defaultView?.requestAnimationFrame(() => take(e, id, left - 1)); return } // not drawn this frame (some draw only now and then): look again on the next
      const d = c.toDataURL('image/webp', 0.6); if (d.length < 900_000 && last.get(id) !== d) { last.set(id, d); send({ node: id, d }) } } catch { /* a picture from another site can't be read */ }
  }
  return {
    start(idOf: (n: Node) => number, clear: () => boolean) {
      clearInterval(timer)
      timer = setInterval(() => {
        if (document.hidden || !clear()) return
        for (const d of docs(document)) for (const e of d.querySelectorAll<Drawn>('canvas, img[src^="blob:"], video')) {
          const id = idOf(e), now = Date.now(); if (id < 1 || e.closest('[data-mirror-private]') || !seen(e) || now - (when.get(id) ?? 0) < (backdrop(e) ? BACKDROP : EVERY) - 60) continue
          when.set(id, now)
          // A 3D picture can only be read in the same frame it was drawn, after its own drawing has run.
          d.defaultView!.requestAnimationFrame(() => take(e, id))
        }
      }, EVERY)
    },
    forget() { last.clear(); when.clear() },
    stop() { clearInterval(timer); last.clear(); when.clear() },
  }
}
