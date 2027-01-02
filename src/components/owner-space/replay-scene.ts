'use client'
/**
 * ARIA-PHONE-7 — the Time machine's picture: the owner's own room with a figure for each sale, like the people in an architect's model. Where everybody stands comes
 * from the minute alone, so the film can be pulled back as easily as on. Every figure is one of two shapes drawn many times, which a phone does in one go.
 */
import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { openFloor, roomOf, spotsOf, type FloorRow } from '@/components/pos/till-next/floor-scene'
import { crewAt, figuresAt, lightAt, type Film, type Places } from '@/lib/owner-phone/replay'
import type { Look } from './stage'
import type { View } from './turn'

const MOST = 90
/** Where people come in, where they pay, and where the staff stand. From the owner's layout, or a sensible side of the room when it has no door or counter. */
export function placesOf(rows: FloorRow[]): Places {
  const spots = spotsOf(rows), room = roomOf(spots), cx = (room.x0 + room.x1) / 2, cz = (room.z0 + room.z1) / 2, find = (k: string) => spots.find(s => s.kind === k), c = find('counter') ?? find('bar') ?? find('kitchen'), d = find('entrance')
  const keep = (p: { x: number; z: number }) => ({ x: Math.max(room.x0 + 0.3, Math.min(room.x1 - 0.3, p.x)), z: Math.max(room.z0 + 0.3, Math.min(room.z1 - 0.2, p.z)) })
  const at = c ?? { x: room.x1 - 0.6, z: cz, w: 0.6, d: 1.6 }, tall = at.d >= at.w, s = tall ? (Math.sign(cx - at.x) || -1) : (Math.sign(cz - at.z) || 1), deep = (tall ? at.w : at.d) / 2
  const side = (n: number) => keep(tall ? { x: at.x + s * n, z: at.z } : { x: at.x, z: at.z + s * n }), by = new Map(spots.filter(x => (x.row.element_type ?? 'table') === 'table').map(x => [x.row.id, x]))
  return {
    door: d ? keep({ x: d.x, z: d.z }) : keep({ x: room.x0 + 0.5, z: room.z1 }), counter: side(deep + 0.5), staff: side(-(deep + 0.34)), line: tall ? { x: s * 0.9, z: 0.45 } : { x: 0.45, z: s * 0.9 }, along: tall ? { x: 0, z: 1 } : { x: 1, z: 0 },
    table: id => { const t = by.get(id); return t ? { x: t.x + Math.max(t.w, t.d) / 2 + 0.2, z: t.z } : null },
  }
}

export function openReplay(canvas: HTMLCanvasElement, w: number, h: number, look: Look, rows: FloorRow[]) {
  const f = openFloor(canvas, w, h), places = placesOf(rows)
  f.draw(rows.map(r => ({ ...r, status: 'available' })))
  /* an architect's people: a coat and a head, no faces */
  const put = (g: T.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0) => g.rotateX(rx).rotateZ(rz).translate(x, y, z), limb = (r: number, l: number) => new T.CapsuleGeometry(r, l, 4, 10)
  // one in step, one standing: legs a little apart, arms at the side, shoulders wider than deep
  const torso = new T.LatheGeometry([[0.001, 0], [0.114, 0], [0.128, 0.06], [0.118, 0.2], [0.15, 0.42], [0.155, 0.5], [0.12, 0.57], [0.05, 0.6], [0.001, 0.6]].map(([x, y]) => new T.Vector2(x, y)), 20).scale(1.12, 1, 0.68).translate(0, 0.84, 0)
  const coat = mergeGeometries([torso, put(limb(0.058, 0.7), 0.068, 0.45, 0.05, -0.12), put(limb(0.058, 0.7), -0.068, 0.45, -0.05, 0.12), put(limb(0.038, 0.46), 0.196, 1.1, -0.02, 0.1, 0.13), put(limb(0.038, 0.46), -0.196, 1.1, 0.02, -0.1, -0.13)])!
  const head = mergeGeometries([new T.SphereGeometry(0.096, 18, 14).scale(0.9, 1.16, 1).translate(0, 1.58, 0), new T.CylinderGeometry(0.042, 0.05, 0.12, 12).translate(0, 1.46, 0)])!, disc = new T.CircleGeometry(0.28, 24).rotateX(-Math.PI / 2)
  const shadow = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c) })()
  const body = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 }), ghost = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, transparent: true, opacity: 0.4, depthWrite: false }), under = new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false })
  const many = (g: T.BufferGeometry, m: T.Material) => { const o = new T.InstancedMesh(g, m, MOST); o.frustumCulled = false; o.count = 0; f.extra.add(o); return o }
  const sets = { real: [many(coat, body), many(head, body)], maybe: [many(coat, ghost), many(head, ghost)] }, floor = many(disc, under)
  const CLOTH = ['#efe6d8', '#c9b79c', '#9fb2bd', '#d2aca0', '#a9b59a', '#b9aed0', '#5d6472', '#e2c27e'].map(c => new T.Color(c)), SKIN = new T.Color('#e8cdb6'), STAFF = new T.Color(look.accent), M = new T.Matrix4(), Q = new T.Quaternion(), P = new T.Vector3(), Z = new T.Vector3(), UP = new T.Vector3(0, 1, 0)
  let minute = 0, film: Film | null = null
  const stand = (o: T.InstancedMesh[], x: number, z: number, face: number, size: number, sits: boolean, walks: number, c: T.Color) => {
    const n = o[0].count; if (n >= MOST) return
    const lean = walks ? Math.sin(walks * Math.PI) * 0.035 : 0
    P.set(x, (sits ? -0.42 : 0) + Math.abs(lean) * 0.5, z); Q.setFromAxisAngle(UP, face); Q.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), lean)); Z.setScalar(size); M.compose(P, Q, Z)
    for (const m of o) { m.setMatrixAt(n, M); m.count = n + 1 } o[0].setColorAt(n, c); o[1].setColorAt(n, SKIN)
    if (!sits && floor.count < MOST) { P.set(x, 0.012, z); Z.set(size, 1, size); M.compose(P, Q.identity(), Z); floor.setMatrixAt(floor.count++, M) }
  }
  const place = () => {
    for (const o of [...sets.real, ...sets.maybe, floor]) o.count = 0
    if (!film) return
    for (const g of figuresAt(film, minute, places)) stand(g.maybe ? sets.maybe : sets.real, g.x, g.z, g.face, Math.max(0.01, g.show), g.sits, g.walks, CLOTH[Math.abs([...g.id].reduce((a, ch) => a + ch.charCodeAt(0), 0)) % CLOTH.length])
    for (const c of crewAt(film, minute, places)) stand(film.kind === 'next' ? sets.maybe : sets.real, c.x, c.z, Math.atan2(places.counter.x - c.x, places.counter.z - c.z), 1, false, 0, STAFF)
    for (const o of [...sets.real, ...sets.maybe, floor]) { o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true }
  }
  return {
    play(x: Film | null, m: number) { film = x; minute = m; place(); const l = lightAt(m); f.hour(l.day, l.warm) },
    /** `dim` runs from 1 down to 0 as the lights go out. */
    look(v: View, dim = 1) { f.look(v, (look.dark ? 1.05 : 1.3) * dim) },
    where: f.where, places,
    close() { for (const o of [...sets.real, ...sets.maybe, floor]) { o.removeFromParent(); o.dispose() } for (const x of [coat, head, disc, body, ghost, under, shadow]) x.dispose(); f.close() },
  }
}
