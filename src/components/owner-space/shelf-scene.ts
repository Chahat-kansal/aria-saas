'use client'
/** ARIA-PHONE-6 — a round shop shelf. Each place is one product: how many stand there is how full it is, and the strip under it says the true number. Products with a picture stand as their picture; the others get a plain shape. */
import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { count, DEEP, drum, isLow, shapeOf, standing, type Shape, type ShelfItem } from '@/lib/owner-phone/space'
import { FONT, paper, stage, type Look } from './stage'
import type { View } from './turn'

const WIDE = 0.92, TALL = 1.16, TILE = 256, COLS = 9
/** Shop colours: glass, kraft, tin and paper. */
const COLOURS = ['#7a3b24', '#24493c', '#31405f', '#b98a44', '#5f2f3d', '#3d6572', '#574a73', '#8c4a35', '#5d6b3c', '#a77a52']
const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h }
function shape(k: Shape): T.BufferGeometry {
  const lathe = (p: [number, number][]) => new T.LatheGeometry(p.map(([x, y]) => new T.Vector2(x, y)), 20)
  const g = k === 'bottle' ? lathe([[0, 0], [0.13, 0], [0.14, 0.03], [0.14, 0.42], [0.11, 0.52], [0.05, 0.6], [0.05, 0.72], [0.06, 0.73], [0.06, 0.8], [0, 0.8]])
    : k === 'can' ? lathe([[0, 0], [0.12, 0], [0.14, 0.03], [0.14, 0.46], [0.12, 0.5], [0.11, 0.49], [0, 0.49]])
      : k === 'cup' ? lathe([[0, 0], [0.11, 0], [0.16, 0.44], [0.175, 0.44], [0.175, 0.49], [0.14, 0.53], [0, 0.53]])
        : k === 'round' ? lathe([[0, 0], [0.13, 0], [0.16, 0.14], [0.19, 0.2], [0.16, 0.29], [0.08, 0.34], [0, 0.35]])
          : k === 'bag' ? new RoundedBoxGeometry(0.36, 0.58, 0.2, 3, 0.07).translate(0, 0.29, 0) : new RoundedBoxGeometry(0.34, 0.54, 0.2, 2, 0.015).translate(0, 0.27, 0)
  return g.index ? g.toNonIndexed() : g
}

/** The paper round it, so a bottle reads as a product and not as a shape. */
function paperRound(k: Shape): T.BufferGeometry | null {
  const g = k === 'bottle' ? new T.CylinderGeometry(0.1425, 0.1425, 0.2, 20, 1, true).translate(0, 0.24, 0) : k === 'can' ? new T.CylinderGeometry(0.1425, 0.1425, 0.22, 20, 1, true).translate(0, 0.25, 0) : k === 'cup' ? new T.CylinderGeometry(0.1535, 0.136, 0.17, 20, 1, true).translate(0, 0.25, 0)
    : k === 'bag' ? new T.PlaneGeometry(0.24, 0.24).translate(0, 0.27, 0.104) : k === 'box' ? new T.PlaneGeometry(0.27, 0.26).translate(0, 0.28, 0.104) : null
  return g
}

export function openShelf(canvas: HTMLCanvasElement, w: number, h: number, look: Look, redraw: () => void) {
  const st = stage(canvas, w, h, look.dark), { S, cam, sun, keep } = st
  let root = new T.Group(), places: { item: ShelfItem; at: T.Vector3; a: number }[] = [], R = 2, tallest = 3, mark: T.Mesh | null = null, run = 0; S.add(root)

  function fill(items: ShelfItem[]) {
    run++; const mine = run
    S.remove(root); st.clear(); root = new T.Group(); S.add(root); places = []; mark = null
    const { levels, round } = drum(items.length), step = (2 * Math.PI) / round; R = (round * WIDE) / (2 * Math.PI); tallest = levels * TALL
    const wood = keep(new T.MeshStandardMaterial({ color: look.dark ? '#6e4a2e' : '#b98a5c', roughness: 0.5 })), post = keep(new T.MeshStandardMaterial({ color: look.dark ? '#231d3a' : look.green ? '#dcebea' : '#e6def5', roughness: 0.8 })), strip = keep(new T.MeshBasicMaterial({ color: look.green ? '#8ff0e2' : '#ffdca8' }))
    const add = (g: T.BufferGeometry, m: T.Material, y = 0, cast = true) => { const o = new T.Mesh(keep(g), m); o.position.y = y; o.castShadow = cast; o.receiveShadow = true; root.add(o); return o }
    add(new T.CylinderGeometry(Math.max(0.3, R - DEEP * 0.27 - 0.1), Math.max(0.3, R - DEEP * 0.27 - 0.1), tallest + 0.1, 64), post, tallest / 2)
    for (let i = 0; i <= levels; i++) { add(new T.CylinderGeometry(R + 0.07, R + 0.07, 0.07, 128), wood, i * TALL - 0.035); if (i) { const s = add(new T.TorusGeometry(R - 0.02, 0.012, 6, 128), strip, i * TALL - 0.085, false); s.rotation.x = Math.PI / 2; s.receiveShadow = false } }

    // one sheet of pictures, one of price strips: the whole shelf is a handful of drawings however much stands on it
    const pics = items.filter(i => i.image), rows = Math.max(1, Math.ceil(pics.length / COLS)), sheet = document.createElement('canvas'); sheet.width = COLS * TILE; sheet.height = rows * TILE
    const sg = sheet.getContext('2d')!, picT = keep(new T.CanvasTexture(sheet)); picT.colorSpace = T.SRGBColorSpace; picT.anisotropy = 4
    const LW = 256, LH = 76, lcols = 8, lrows = Math.max(1, Math.ceil(items.length / lcols)), words = keep(paper(LW * lcols, LH * lrows, g => items.forEach((it, i) => {
      const x = (i % lcols) * LW, y = Math.floor(i / lcols) * LH, low = isLow(it)
      g.fillStyle = low ? '#c9292f' : look.dark ? '#f3effc' : '#ffffff'; g.beginPath(); g.roundRect(x + 2, y + 2, LW - 4, LH - 4, 12); g.fill()
      g.fillStyle = low ? '#ffffff' : '#1d1830'; g.font = '600 25px ' + FONT; g.textBaseline = 'middle'; let n = it.name; while (g.measureText(n + (n === it.name ? '' : '…')).width > LW - 30 && n.length > 3) n = n.slice(0, -1).trimEnd(); if (n !== it.name) n += '…'
      g.fillText(n, x + 15, y + 25); g.font = '500 23px ' + FONT; g.globalAlpha = 0.85; g.fillText(count(it.stock), x + 15, y + 54); g.globalAlpha = 1
    })))
    const solid: T.BufferGeometry[] = [], ghost: T.BufferGeometry[] = [], label: T.BufferGeometry[] = [], dusk: T.BufferGeometry[] = [], forms = new Map<Shape, { m: T.Matrix4; c: T.Color }[]>(), hollow: T.BufferGeometry[] = []
    const plane = (pw: number, ph: number, u: [number, number, number, number], m: T.Matrix4, shade: number) => { const g = new T.PlaneGeometry(pw, ph), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, u[0] + uv.getX(i) * u[2], u[1] + uv.getY(i) * u[3]); g.setAttribute('color', new T.BufferAttribute(new Float32Array(12).fill(shade), 3)); g.applyMatrix4(m); return g }
    items.forEach((it, i) => {
      const level = levels - 1 - (i % levels), a = Math.floor(i / levels) * step, y = level * TALL, n = standing(it)
      const stand = (r: number, up = y) => new T.Matrix4().makeRotationY(a).multiply(new T.Matrix4().makeTranslation(0, up, r))
      places.push({ item: it, a, at: new T.Vector3(Math.sin(a) * R, y + 0.45, Math.cos(a) * R) })
      label.push(plane(0.84, 0.25, [((i % lcols) * LW) / (LW * lcols), 1 - ((Math.floor(i / lcols) + 1) * LH) / (LH * lrows), 1 / lcols, 1 / lrows], stand(R + 0.085, y - 0.1), 1))
      const p = pics.indexOf(it)
      for (let d = 0; d < Math.max(1, n); d++) {
        const r = R - 0.14 - d * 0.27, m = stand(r)
        if (n) dusk.push(new T.CircleGeometry(0.24, 16).scale(1, 0.5, 1).rotateX(-Math.PI / 2).applyMatrix4(stand(r, y + 0.004)))
        if (p >= 0) (n ? solid : ghost).push(plane(0.8, 0.8, [(p % COLS) / COLS, 1 - (Math.floor(p / COLS) + 1) / rows, 1 / COLS, 1 / rows], stand(r, y + 0.4), n ? 1 - d * 0.13 : 1))
        else { const k = shapeOf(it.name, it.group); if (n) forms.set(k, [...(forms.get(k) ?? []), { m, c: new T.Color(COLOURS[hash(it.name) % COLOURS.length]) }]); else hollow.push(shape(k).applyMatrix4(m)) }
      }
    })
    const flat = (l: T.BufferGeometry[], m: T.Material, order = 0) => { if (!l.length) return; const o = new T.Mesh(keep(mergeGeometries(l)), m); o.renderOrder = order; root.add(o); for (const g of l) g.dispose() }
    flat(dusk, keep(new T.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.16, depthWrite: false })), 1)
    flat(solid, keep(new T.MeshBasicMaterial({ map: picT, vertexColors: true, alphaTest: 0.4, side: T.DoubleSide, toneMapped: false })), 2)
    flat(ghost, keep(new T.MeshBasicMaterial({ map: picT, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false })), 3)
    flat(hollow, keep(new T.MeshStandardMaterial({ color: look.dark ? '#cfc6ea' : '#8c84a8', transparent: true, opacity: 0.16, depthWrite: false })), 3)
    flat(label, keep(new T.MeshBasicMaterial({ map: words, side: T.DoubleSide, transparent: true, toneMapped: false })), 2)
    const paperM = keep(new T.MeshStandardMaterial({ color: '#efe6d3', roughness: 0.8 }))
    for (const [k, l] of forms) { const o = new T.InstancedMesh(keep(shape(k)), keep(new T.MeshStandardMaterial({ roughness: k === 'bottle' ? 0.16 : k === 'can' ? 0.25 : k === 'cup' ? 0.5 : 0.75, metalness: k === 'can' ? 0.45 : 0 })), l.length); l.forEach((x, i) => { o.setMatrixAt(i, x.m); o.setColorAt(i, x.c) }); o.castShadow = o.receiveShadow = true; root.add(o); keep(o)
      const pr = paperRound(k); if (pr) { const q = new T.InstancedMesh(keep(pr), paperM, l.length); l.forEach((x, i) => q.setMatrixAt(i, x.m)); q.receiveShadow = true; root.add(q); keep(q) } }
    // pictures arrive when they arrive; the place is kept for each
    pics.forEach((it, i) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { if (mine !== run) return; const s = Math.min((TILE - 12) / im.width, (TILE - 12) / im.height), iw = im.width * s, ih = im.height * s; try { sg.drawImage(im, (i % COLS) * TILE + (TILE - iw) / 2, Math.floor(i / COLS) * TILE + TILE - 6 - ih, iw, ih); picT.needsUpdate = true; redraw() } catch { /* not ours to read: the strip still says what it is */ } }; im.onerror = () => { if (mine !== run) return; sg.fillStyle = COLOURS[hash(it.name) % COLOURS.length]; sg.beginPath(); sg.roundRect((i % COLS) * TILE + 58, Math.floor(i / COLS) * TILE + 66, 140, 184, 16); sg.fill(); picT.needsUpdate = true; redraw() }; im.src = it.image! })
    sun.position.set(3, tallest + 5, R + 6); sun.target.position.set(0, tallest / 2, 0); Object.assign(sun.shadow.camera, { left: -R - 1, right: R + 1, top: tallest, bottom: -tallest, near: 1, far: 24 }); sun.shadow.camera.updateProjectionMatrix(); st.shade()
  }
  return {
    fill,
    look(v: View) {
      // the shelf fills the height when there are four levels, and is never closer than two and a half places wide
      const half = Math.tan((cam.fov * Math.PI) / 360), far = R + Math.max((tallest + 0.9) / 2 / half, 1.35 / (half * cam.aspect)) / v.zoom
      cam.position.set(Math.sin(v.turn) * Math.cos(v.lift) * far, tallest / 2 - 0.05 + Math.sin(v.lift) * far, Math.cos(v.turn) * Math.cos(v.lift) * far); cam.lookAt(0, tallest / 2 - 0.05, 0); cam.updateMatrixWorld(); sun.position.set(Math.sin(v.turn + 0.5) * (R + 6), tallest + 4, Math.cos(v.turn + 0.5) * (R + 6)); st.draw()
    },
    /** The product under a finger: the nearest place on the side that faces you. */
    at(x: number, y: number, v: View): ShelfItem | null { let best: ShelfItem | null = null, near = 70; for (const p of places) { if (Math.cos(p.a - v.turn) < 0.35) continue; const q = st.where(p.at), d = Math.hypot(q.x - x, (q.y - y) * 0.75); if (d < near) { near = d; best = p.item } } return best },
    /** Turns to a product, and lights the place it has. */
    pick(it: ShelfItem | null): number | null {
      if (mark) { root.remove(mark); mark = null }
      const p = it && places.find(q => q.item.id === it.id); if (!p) return null
      mark = new T.Mesh(keep(new T.PlaneGeometry(0.88, 1.02)), keep(new T.MeshBasicMaterial({ color: look.accent, transparent: true, opacity: 0.2, depthWrite: false }))); mark.rotation.y = p.a; mark.renderOrder = 6; mark.position.set(Math.sin(p.a) * (R + 0.03), p.at.y + 0.06, Math.cos(p.a) * (R + 0.03)); root.add(mark)
      return p.a
    },
    close: () => { run++; st.close() },
  }
}
