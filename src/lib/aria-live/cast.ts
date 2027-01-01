/* ARIA-LIVE-1 — the storybook cast: six little people sculpted by scripts/aria-live/sculpt.py. The character engine says
   what is happening; this file moves their head, arms, feet and face to match. Fetched only when somebody picks one. */
import * as T from 'three'
import type { Eyes, Prop } from './character'

export type CastId = 'wizard' | 'captain' | 'chef' | 'barista' | 'detective' | 'astronaut'
export interface Doing { dt: number; now: number; walk: number; walking: boolean; air: boolean; held: boolean; asleep: boolean; talking: boolean; aL: number; aR: number; mouth: number; sit: number; eyes: Eyes; carrying: number; holding: Prop | null; hx: number; hy: number; blink: number; lagX: number; lagY: number }
type Part = 'body' | 'head' | 'armL' | 'armR' | 'legL' | 'legR' | 'stick' | 'glow'
interface Shape { part: Part; rough: number; lo: number[]; hi: number[]; v: number; i: number; at: number }
interface Head { tall: number; brow: string; mouth: 'under' | 'smile'; lash?: boolean; visor?: boolean; eye: number[]; brows: number[]; lips: number[]; shapes: Shape[] }

/** Where each part turns: shoulders, hips and the top of the neck. */
const JOINT: Record<Part, [number, number, number]> = { body: [0, 0, 0], head: [0, 1.1, 0], armL: [.44, 1.04, 0], armR: [-.44, 1.04, 0], legL: [.2, .5, 0], legR: [-.2, .5, 0], stick: [-.47, .41, .02], glow: [-.47, .41, .02] }
/** How the brows sit for each feeling: [up, tilt]; the inner end rises when the tilt is above nought. */
export const BROWS: Record<Eyes, [number, number]> = { open: [0, -.1], happy: [.05, -.12], sleep: [-.03, -.05], wow: [.1, -.05], sad: [.02, .5], keen: [-.035, -.36] }
const cl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a: number, b: number, k: number) => a + (b - a) * k

export function readCast(buf: ArrayBuffer) {
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Head, pad = (x: number) => (x + 3) & ~3
  const shapes = head.shapes.map(s => {
    let at = 4 + n + s.at; const q = new Uint16Array(buf.slice(at, at + s.v * 6)); at += pad(s.v * 6); const nor = new Int8Array(buf, at, s.v * 3); at += pad(s.v * 3); const col = new Uint8Array(buf, at, s.v * 3); at += pad(s.v * 3)
    const idx = s.v < 65536 ? new Uint16Array(buf.slice(at, at + s.i * 2)) : new Uint32Array(buf.slice(at, at + s.i * 4)), pos = new Float32Array(s.v * 3); for (let i = 0; i < pos.length; i++) pos[i] = s.lo[i % 3] + q[i] / 65535 * (s.hi[i % 3] - s.lo[i % 3])
    // Three-byte colours are stored the way a screen shows them; the renderer works in light, so they are opened up here once.
    const lin = new Float32Array(s.v * 3); for (let i = 0; i < lin.length; i++) lin[i] = (col[i] / 255) ** 2.2
    return { ...s, pos, nor: Float32Array.from(nor, v => v / 127), col: lin, idx }
  })
  return { ...head, shapes }
}

export async function loadCast(id: CastId, sky: T.Texture | null) {
  const r = await fetch(`/aria-live/${id}.bin`); if (!r.ok) throw new Error(`${id}: ${r.status}`)
  const c = readCast(await r.arrayBuffer()), root = new T.Group(), parts = {} as Record<Part, T.Group>, trash: Array<{ dispose(): void }> = [], keep = <V extends { dispose(): void }>(v: V) => { trash.push(v); return v }
  for (const k of ['body', 'head', 'armL', 'armR', 'legL', 'legR', 'stick', 'glow'] as Part[]) { const g = parts[k] = new T.Group(); g.position.set(...JOINT[k]); root.add(g) }
  const top = new T.Group(); root.add(top); for (const k of ['body', 'head', 'armL', 'armR', 'stick', 'glow'] as Part[]) top.add(parts[k]) // everything above the hips breathes together
  const mats = new Map<string, T.MeshStandardMaterial>()
  for (const s of c.shapes) {
    const g = keep(new T.BufferGeometry()), j = JOINT[s.part]; for (let i = 0; i < s.pos.length; i++) s.pos[i] -= j[i % 3]
    g.setAttribute('position', new T.BufferAttribute(s.pos, 3)); g.setAttribute('normal', new T.BufferAttribute(s.nor, 3)); g.setAttribute('color', new T.BufferAttribute(s.col, 3)); g.setIndex(new T.BufferAttribute(s.idx, 1))
    const key = `${s.rough}${s.part === 'glow'}`; let m = mats.get(key); if (!m) { m = keep(new T.MeshStandardMaterial({ vertexColors: true, color: '#d2d2d2', roughness: s.rough, envMap: sky, envMapIntensity: .3 })); if (s.part === 'glow') { m.emissive.set('#ffb52e'); m.emissiveIntensity = .55 } mats.set(key, m) }
    const o = new T.Mesh(g, m); o.frustumCulled = false; parts[s.part].add(o)
  }
  /* ---------- the face ---------- */
  const H = parts.head, local = (p: number[]) => new T.Vector3(p[0], p[1] - JOINT.head[1], p[2]), std = (col: string, o: T.MeshStandardMaterialParameters = {}) => keep(new T.MeshStandardMaterial({ color: col, roughness: .6, ...o }))
  const ink = std('#1d1412', { roughness: .12, envMap: sky, envMapIntensity: .9 }), line = std('#2b1a15'), glint = keep(new T.MeshBasicMaterial({ color: '#fff' })), browM = std(c.brow, { roughness: .85 }), ball = keep(new T.SphereGeometry(1, 24, 18)), add = (g: T.BufferGeometry, m: T.Material, to: T.Object3D) => { const o = new T.Mesh(g, m); to.add(o); return o }
  const curve = (pts: number[][], r: number) => keep(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(p[0], p[1], p[2] ?? 0))), 18, r, 8))
  const eyes = [-1, 1].map(s => {
    const g = new T.Group(); g.position.copy(local(c.eye)); g.position.x *= s; g.rotation.y = s * .30; H.add(g)
    const o = new T.Group(); g.add(o); const e = add(ball, ink, o); e.scale.set(.074, .102, .05); const a = add(ball, glint, o); a.scale.setScalar(.024); a.position.set(-.022, .042, .046); const b = add(ball, glint, o); b.scale.setScalar(.011); b.position.set(.026, -.036, .048)
    if (c.lash) for (const [x, y, t] of [[.062, .068, -.75], [.078, .032, -1.15]]) { const l = add(curve([[0, 0], [0, .05]], .010), line, o); l.position.set(s * x, y, .03); l.rotation.z = s * t }
    const shut = add(curve([[-.078, -.018], [-.045, .03], [0, .046], [.045, .03], [.078, -.018]], .0165), line, g); shut.position.z = .035; return { g, o, shut }
  })
  const brow = keep(new T.CapsuleGeometry(c.mouth === 'under' ? .034 : .021, c.lash ? .11 : .13, 6, 12)), brows = [-1, 1].map(s => { const b = add(brow, browM, H); b.position.copy(local(c.brows)); b.position.x *= s; b.position.z += .012; b.rotation.order = 'YXZ'; b.rotation.y = s * .32; return b })
  const lips = new T.Group(); lips.position.copy(local(c.lips)); H.add(lips); const under = c.mouth === 'under'; if (under) lips.position.z = .685 - 0, lips.position.y += .025
  const smile = add(curve([[-.095, .028, -.02], [-.05, -.012, .004], [0, -.026, .008], [.05, -.012, .004], [.095, .028, -.02]], .0145), line, lips), frown = add(curve([[-.07, -.03, -.01], [0, .012, .008], [.07, -.03, -.01]], .0145), line, lips); smile.visible = !under; frown.visible = false
  const mouth = new T.Group(); lips.add(mouth); { const m = add(ball, std('#4a1713', { roughness: .5 }), mouth); m.scale.set(.085, .07, .03); const t = add(ball, std('#e8695f', { roughness: .5 }), mouth); t.scale.set(.052, .03, .018); t.position.set(0, -.032, .018) } mouth.visible = false
  if (c.visor) { const v = add(ball, keep(new T.MeshPhysicalMaterial({ color: '#cfe9ff', transparent: true, opacity: .1, roughness: .02, envMap: sky, envMapIntensity: 1.3, depthWrite: false })), H); v.scale.set(.6, .55, .36); v.position.set(0, 1.53 - JOINT.head[1], .5) }
  const grip = new T.Group(); top.add(grip); grip.position.set(0, .64, .78); let up = 0, tilt = 0, hx = 0, hy = 0, bT = 0, bU = 0, spark = 0
  return {
    root, grip, id, tall: c.tall,
    update(d: Doing) {
      const wk = d.walking ? Math.sin(d.walk) : 0, br = Math.sin(d.now * (d.asleep ? 1.4 : 2.3)), k = d.carrying, aloft = d.air || d.held ? .55 : 0
      hx = mix(hx, d.hx, .14); hy = mix(hy, d.hy, .14); tilt = mix(tilt, d.asleep ? .16 : d.eyes === 'keen' ? .13 : d.eyes === 'sad' ? -.08 : Math.sin(d.now * .8) * .03, .08)
      top.position.y = br * .008 - d.sit * .1 + Math.abs(wk) * .03; top.rotation.z = wk * .05
      // The head follows a beat behind the body, so a jump has some weight in it.
      H.rotation.set(hy * .22 + (d.asleep ? .24 : d.eyes === 'sad' ? .12 : 0) + d.lagY * .07, hx * .42, tilt - d.lagX * .07 - wk * .04); H.position.y = JOINT.head[1] + br * .006 + d.lagY * .025
      const lift = (v: number) => Math.min(Math.max(0, v - .25) + aloft, 2.45) * (1 - k)
      parts.armL.rotation.set(-wk * .7 * (1 - k) - 1.18 * k, 0, .16 * (1 - k) + lift(d.aL) + br * .02 - .42 * k); const stick = parts.stick.children.length > 0 && !d.holding && d.aR < 1.1 && !d.held
      up = mix(up, stick ? 1 : 0, .18); parts.armR.rotation.set((wk * .7 - .34 * up) * (1 - k) - 1.18 * k, 0, -(.16 + .1 * up) * (1 - k) - lift(d.aR) - br * .02 + .42 * k)
      for (const g of [parts.stick, parts.glow]) { g.visible = up > .05; g.scale.setScalar(Math.max(.001, up)); g.position.set(JOINT.stick[0] - .02, .42, .02 + .16 * up); g.rotation.set(wk * .1, 0, -d.lagX * .1) }
      if (up > .05) { spark = .55 + .3 * Math.sin(d.now * 2.6) + (d.talking ? .5 : 0); const m = (parts.glow.children[0] as T.Mesh | undefined)?.material as T.MeshStandardMaterial | undefined; if (m) m.emissiveIntensity = spark }
      const leg = d.air || d.held ? .5 : 0; parts.legL.rotation.x = d.walking ? wk * .75 : leg - d.sit * .9; parts.legR.rotation.x = d.walking ? -wk * .75 : -leg * .6 - d.sit * .9
      parts.legL.position.y = JOINT.legL[1] + (d.walking ? Math.max(0, -wk) * .07 : 0); parts.legR.position.y = JOINT.legR[1] + (d.walking ? Math.max(0, wk) * .07 : 0)
      const arc = d.eyes === 'happy' || d.eyes === 'sleep', shutBy = 1 - Math.sin(cl(d.blink) * Math.PI) * .93, big = d.eyes === 'wow' ? 1.2 : 1
      for (const e of eyes) { e.o.visible = !arc; e.shut.visible = arc; e.shut.rotation.z = d.eyes === 'sleep' ? Math.PI : 0; e.o.scale.set(big, big * shutBy, 1); e.o.position.set(hx * .022, -hy * .018, 0) }
      const b = BROWS[d.eyes]; bU = mix(bU, b[0], .2); bT = mix(bT, b[1], .2); brows.forEach((m, i) => { const s = i ? 1 : -1; m.position.y = c.brows[1] - JOINT.head[1] + bU; m.rotation.z = Math.PI / 2 - s * (bT + .14) })
      const say = d.talking ? .25 + .75 * Math.abs(Math.sin(d.now * 11) * Math.sin(d.now * 4.3 + 1)) : d.eyes === 'wow' ? .85 : d.mouth > .3 ? cl(d.mouth) : 0
      mouth.visible = say > .12; mouth.scale.set(under ? .8 : .75 + say * .3, .25 + say * .95, 1); smile.visible = !under && !mouth.visible && d.eyes !== 'sad'; frown.visible = !under && !mouth.visible && d.eyes === 'sad'
    },
    free() { for (const t of trash) t.dispose() },
  }
}
export type Cast = Awaited<ReturnType<typeof loadCast>>
