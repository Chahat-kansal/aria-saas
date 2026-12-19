// MOBILE-CHECK-1 (19 Dec 2026): ariaos.site's home page went to "Something went wrong" on any
// device without WebGL (older phones, battery saver, locked-down browsers): three.js threw
// "Error creating WebGL context" inside the 3D avatar and took the whole page down.
// This decides, before a <Canvas> is mounted, whether WebGL can be created at all.

type CanvasLike = { getContext(kind: string): unknown }
type DocLike = { createElement(tag: 'canvas'): CanvasLike }

export function canUseWebGL(doc: DocLike | undefined = typeof document !== 'undefined' ? (document as unknown as DocLike) : undefined): boolean {
  if (!doc) return false
  try {
    const c = doc.createElement('canvas')
    return Boolean(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'))
  } catch {
    return false
  }
}
