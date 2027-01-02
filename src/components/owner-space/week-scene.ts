'use client'
/** ARIA-PHONE-6 — a week of takings as a small city: a street for each day, a building for each hour, as tall as what was taken. */
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { dayName, hourName, type Week } from '@/lib/owner-phone/space'
import { FONT, paper, stage, type Look } from './stage'
import type { View } from './turn'

const GAP = 0.86, HIGH = 5.6
export function openWeek(canvas: HTMLCanvasElement, w: number, h: number, look: Look) {
  const st = stage(canvas, w, h, look.dark), { S, cam, sun, keep } = st
  let root = new T.Group(), bars: { o: T.Mesh; date: string; hour: number; tall: number; i: number }[] = [], W = 6, D = 6, born = 0; S.add(root)
  function build(k: Week) {
    S.remove(root); st.clear(); root = new T.Group(); S.add(root); bars = []
    const n = k.to - k.from + 1; W = n * GAP; D = 7 * GAP
    const cold = new T.Color(look.green ? '#1c8f8c' : '#6a45dd'), mid = new T.Color(look.green ? '#3fc2b3' : '#9a6cff'), hot = new T.Color('#ff9f2e')
    const slab = keep(new T.MeshStandardMaterial({ color: look.dark ? '#221d3b' : '#f7f3ff', roughness: 0.75 })); if (look.green) slab.color.set(look.dark ? '#0f2c36' : '#f0fafb')
    const base = new T.Mesh(keep(new RoundedBoxGeometry(W + 0.9, 0.3, D + 0.9, 3, 0.14)), slab); base.position.y = -0.15; base.receiveShadow = true; root.add(base)
    const road = keep(new T.MeshStandardMaterial({ color: look.dark ? '#ffffff' : '#1d1830', transparent: true, opacity: look.dark ? 0.07 : 0.05 }))
    k.days.forEach((d, z) => {
      for (let h1 = k.from; h1 <= k.to; h1++) {
        const v = d.by_hour[h1] ?? 0, x = (h1 - k.from + 0.5) * GAP - W / 2, zz = (z + 0.5) * GAP - D / 2, f = k.top ? v / k.top : 0
        if (v <= 0) { const p = new T.Mesh(keep(new T.PlaneGeometry(0.56, 0.56)), road); p.rotation.x = -Math.PI / 2; p.position.set(x, 0.006, zz); root.add(p); continue }
        const tall = Math.max(0.12, f * HIGH), c = f < 0.6 ? cold.clone().lerp(mid, f / 0.6) : mid.clone().lerp(hot, (f - 0.6) / 0.4)
        const o = new T.Mesh(keep(new RoundedBoxGeometry(0.58, tall, 0.58, 2, Math.min(0.09, tall / 2.2)).translate(0, tall / 2, 0)), keep(new T.MeshStandardMaterial({ color: c, roughness: 0.36, emissive: c, emissiveIntensity: look.dark ? 0.16 : 0.04 })))
        o.position.set(x, 0, zz); o.castShadow = o.receiveShadow = true; root.add(o); bars.push({ o, date: d.date, hour: h1, tall, i: z * 0.5 + (h1 - k.from) * 0.35 })
      }
    })
    const word = (t: string, x: number, z: number, size = 0.62, strong = false) => { const m = keep(new T.SpriteMaterial({ map: keep(paper(192, 72, g => { g.fillStyle = look.ink; g.font = (strong ? '700 ' : '500 ') + '40px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 96, 38) })), transparent: true, depthWrite: false, toneMapped: false })), s = new T.Sprite(m); s.scale.set(size * 2.67, size, 1); s.position.set(x, 0.12, z); root.add(s) }
    k.days.forEach((d, z) => { word(dayName(d.date, 'short'), W / 2 + 0.95, (z + 0.5) * GAP - D / 2, 0.62, z === 6) })
    const each = n > 9 ? 3 : 2; for (let h1 = k.from; h1 <= k.to; h1 += each) word(hourName(h1), (h1 - k.from + 0.5) * GAP - W / 2, D / 2 + 0.85)
    sun.position.set(-W * 0.6 - 2, 9, D * 0.5 + 3); sun.target.position.set(0, 0, 0); const q = Math.max(W, D) * 0.8 + 1; Object.assign(sun.shadow.camera, { left: -q, right: q, top: q, bottom: -q, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); st.shade(); born = performance.now()
  }
  const ray = new T.Raycaster()
  return {
    build,
    /** Draws it, and says whether the city is still going up. */
    look(v: View, still: boolean): boolean {
      const half = Math.tan((cam.fov * Math.PI) / 360), r = Math.hypot(W + 2.6, D + 1.8) / 2, far = Math.max(r / (half * cam.aspect), (r + 1) / half) * 1.06 / v.zoom
      const t = still ? 9e9 : performance.now() - born; let busy = false
      for (const b of bars) { const p = Math.max(0, Math.min(1, (t - b.i * 60) / 520)), e = 1 - (1 - p) ** 3; b.o.scale.y = Math.max(0.001, e); if (p < 1) busy = true }
      if (busy) st.shade()
      cam.position.set(v.x + Math.sin(v.turn) * Math.cos(v.lift) * far, 1.3 + Math.sin(v.lift) * far, v.z + Math.cos(v.turn) * Math.cos(v.lift) * far); cam.lookAt(v.x, 1.3, v.z); cam.updateMatrixWorld(); st.draw(); return busy
    },
    at(x: number, y: number) { ray.setFromCamera(new T.Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), cam); const o = ray.intersectObjects(bars.map(b => b.o))[0]?.object, b = bars.find(q => q.o === o); return b ? { date: b.date, hour: b.hour } : null },
    pick(p: { date: string; hour: number } | null) { for (const b of bars) { const m = b.o.material as T.MeshStandardMaterial, on = !!p && b.date === p.date && b.hour === p.hour; m.emissiveIntensity = on ? 0.9 : look.dark ? 0.16 : 0.04; m.transparent = !!p && !on; m.opacity = p && !on ? 0.45 : 1; m.needsUpdate = true } },
    close: () => st.close(),
  }
}
