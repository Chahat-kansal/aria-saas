'use client'
/** ARIA-PHONE-6 — what the shelf and the week's sales share: a picture that is drawn when asked, light from one side, and everything given back when it closes. */
import * as T from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export function stage(canvas: HTMLCanvasElement, w: number, h: number, dark: boolean) {
  const gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); gl.setSize(w, h, false); gl.toneMapping = T.NeutralToneMapping; gl.toneMappingExposure = 1; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false
  const pm = new T.PMREMGenerator(gl), room = new RoomEnvironment(), env = pm.fromScene(room, 0.04).texture, S = new T.Scene(), cam = new T.PerspectiveCamera(32, w / h, 0.1, 120)
  S.environment = env; S.environmentIntensity = dark ? 0.3 : 0.42
  S.add(new T.HemisphereLight(0xffffff, dark ? 0x1a1530 : 0xcdbfe6, dark ? 0.7 : 0.95))
  const sun = new T.DirectionalLight(0xfff3e0, dark ? 1.9 : 2); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 5; sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03; S.add(sun, sun.target)
  const gone: { dispose: () => void }[] = [], keep = <X extends { dispose: () => void }>(x: X) => { gone.push(x); return x }
  const clear = () => { for (const x of gone.splice(0)) x.dispose() }
  return {
    S, cam, sun, gl, keep, clear,
    draw() { gl.render(S, cam) },
    /** Call when something that throws a shadow has changed. */
    shade() { gl.shadowMap.needsUpdate = true },
    where(p: T.Vector3) { const q = p.clone().project(cam); return { x: ((q.x + 1) * w) / 2, y: ((1 - q.y) * h) / 2, seen: q.z < 1 } },
    close() { clear(); env.dispose(); pm.dispose(); sun.shadow.map?.dispose(); gl.dispose(); gl.forceContextLoss() },
  }
}
export const paper = (w: number, h: number, f: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')!); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t }
export const FONT = 'Inter, system-ui, sans-serif'
export interface Look { dark: boolean; green: boolean; ink: string; accent: string }
