/**
 * TILL-NEXT — the room, drawn from the owner's own table layout (pos_tables). Nothing here is one shop's floor: walls,
 * tables, chairs, counter and kitchen are placed from the rows. It is drawn once per change, not animated, so a till
 * tablet does the work of one picture. Lamps are lit over the tables that are taken.
 */
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { isBusy } from '@/components/venue/venue-rules'

export interface FloorRow {
  id: string; name: string; display_name?: string | null; seats?: number | null; status?: string | null; shape?: string | null
  element_type?: string | null; pos_x?: number | null; pos_y?: number | null; width?: number | null; height?: number | null; rotation?: number | null; seating_area?: string | null; section?: string | null
}
export interface Spot { row: FloorRow; kind: string; x: number; z: number; w: number; d: number; r: number }

const PX = 80 // the layout editor's own scale: 80 px is a metre
const num = (v: unknown, d: number) => (v == null || !Number.isFinite(Number(v)) ? d : Number(v))
const isTable = (r: FloorRow) => (r.element_type ?? 'table') === 'table'

export function spotsOf(rows: FloorRow[]): Spot[] {
  // Rows nobody has placed yet all sit at 0,0: set them out in lines instead of on top of each other.
  const unplaced = rows.length > 1 && rows.every(r => !num(r.pos_x, 0) && !num(r.pos_y, 0))
  return rows.map((row, i) => {
    const w = num(row.width, 64), h = num(row.height, 64)
    const px = unplaced ? 90 + (i % 5) * 150 : num(row.pos_x, 0), py = unplaced ? 90 + Math.floor(i / 5) * 150 : num(row.pos_y, 0)
    return { row, kind: row.element_type ?? 'table', x: (px + w / 2) / PX, z: (py + h / 2) / PX, w: w / PX, d: h / PX, r: -num(row.rotation, 0) * Math.PI / 180 }
  })
}

export interface Room { x0: number; x1: number; z0: number; z1: number }
export function roomOf(spots: Spot[]): Room {
  const half = (s: Spot) => (isTable(s.row) ? Math.max(s.w, s.d) / 2 + 0.45 : Math.max(s.w, 0.3) / 2)
  const x0 = Math.min(...spots.map(s => s.x - half(s))) - 0.3, x1 = Math.max(...spots.map(s => s.x + half(s)), x0 + 4) + 0.3
  const z0 = Math.min(...spots.map(s => s.z - s.d / 2)) - 0.3, z1 = Math.max(...spots.map(s => s.z + s.d / 2 + (isTable(s.row) ? 0.7 : 0)), z0 + 3) + 0.2
  return { x0, x1, z0, z1 }
}

const WALL = 2.5
export function cameraFor(room: Room, aspect: number) {
  const cam = new THREE.PerspectiveCamera(25, aspect, 0.1, 200)
  const at = new THREE.Vector3((room.x0 + room.x1) / 2, 0.55, (room.z0 + room.z1) / 2), dir = new THREE.Vector3(0.537, 0.58, 0.613).normalize()
  const corners: THREE.Vector3[] = []
  for (const x of [room.x0 - 0.12, room.x1 + 0.12]) for (const z of [room.z0 - 0.12, room.z1 + 0.12]) { corners.push(new THREE.Vector3(x, -0.34, z)); if (x < room.x0 || z < room.z0) corners.push(new THREE.Vector3(x, WALL, z)) }
  let far = 60, near = 4
  for (let i = 0; i < 24; i++) {
    const d = (far + near) / 2
    cam.position.copy(at).addScaledVector(dir, d); cam.lookAt(at); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
    if (corners.every(c => { const p = c.clone().project(cam); return Math.abs(p.x) < 0.985 && Math.abs(p.y) < 0.97 })) far = d; else near = d
  }
  cam.position.copy(at).addScaledVector(dir, far); cam.lookAt(at); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
  return cam
}

/** Where each table's button goes, in percent of the picture. Needs no graphics card, so tables can always be picked. */
export function pinsOf(rows: FloorRow[], aspect: number, room?: Room, all = false) {
  const spots = spotsOf(rows); if (!spots.length) return []
  const cam = cameraFor(room ?? roomOf(spots), aspect)
  return spots.filter(s => all || isTable(s.row)).map(s => { const p = new THREE.Vector3(s.x, 0.8, s.z).project(cam); return { row: s.row, x: (p.x + 1) * 50, y: (1 - p.y) * 50 } })
}

/** Where on the floor a point of the picture is, in metres. x and y run 0 to 1 across the picture. */
export function groundAt(room: Room, aspect: number, x: number, y: number, height = 0) {
  const cam = cameraFor(room, aspect), v = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(cam).sub(cam.position), t = (height - cam.position.y) / v.y
  return { x: cam.position.x + v.x * t, z: cam.position.z + v.z * t }
}

/** The room while it is being edited: the layout's own corner stays put, so nothing slides under the owner's finger. */
export function editRoomOf(rows: FloorRow[]): Room {
  const s = spotsOf(rows)
  return { x0: -0.15, z0: -0.15, x1: Math.max(10, ...s.map(a => a.x + Math.max(a.w, a.d) / 2 + 1.2)), z1: Math.max(7, ...s.map(a => a.z + Math.max(a.w, a.d) / 2 + 1.2)) }
}

/** Two footprints that share floor, turned ones included. */
export function touching(a: Spot, b: Spot) {
  const pts = (s: Spot) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => { const x = u * s.w / 2, z = v * s.d / 2, c = Math.cos(s.r), n = Math.sin(s.r); return [s.x + x * c + z * n, s.z - x * n + z * c] })
  const A = pts(a), B = pts(b)
  for (const r of [a.r, a.r + Math.PI / 2, b.r, b.r + Math.PI / 2]) {
    const on = (p: number[][]) => p.map(q => q[0] * Math.cos(r) - q[1] * Math.sin(r)), i = on(A), j = on(B)
    if (Math.max(...i) <= Math.min(...j) + 0.01 || Math.max(...j) <= Math.min(...i) + 0.01) return false
  }
  return true
}

const OUTSIDE = /patio|out ?door|outside|terrace|courtyard|garden|footpath|deck|balcony|alfresco|veranda/i
export const isOutside = (r: FloorRow) => OUTSIDE.test(`${r.seating_area ?? ''} ${r.section ?? ''}`)

function seeded(n: number) { return () => { n = (n * 16807) % 2147483647; return n / 2147483647 } }

function woodTexture(planks: boolean, a: string, b: string) {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d')!, R = seeded(7)
  g.fillStyle = a; g.fillRect(0, 0, 1024, 1024)
  const rows = planks ? 16 : 1, h = 1024 / rows
  for (let y = 0; y < rows; y++) {
    let x = planks ? -R() * 500 : 0
    while (x < 1024) {
      const w = planks ? 360 + R() * 300 : 1024
      g.save(); g.beginPath(); g.rect(x, y * h, w, h); g.clip()
      g.fillStyle = b; g.globalAlpha = 0.15 + R() * 0.6; g.fillRect(x, y * h, w, h)
      for (let i = 0; i < (planks ? 26 : 260); i++) { g.globalAlpha = 0.05 + R() * 0.16; g.fillStyle = R() > 0.45 ? '#1b0d05' : '#e2a56a'; g.fillRect(x, y * h + R() * h, w, 0.6 + R() * 2.2) }
      g.globalAlpha = 0.85; g.fillStyle = '#0b0502'; if (planks) { g.fillRect(x, y * h, w, 1.6); g.fillRect(x, y * h, 1.6, h) }
      g.restore(); x += w
    }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,214,150,1)'); r.addColorStop(0.25, 'rgba(255,170,90,.42)'); r.addColorStop(1, 'rgba(255,150,70,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128)
  return new THREE.CanvasTexture(c)
}

/** Draws the room into the canvas. Throws when the device has no WebGL; the caller keeps the buttons and drops the picture. */
export function openFloor(canvas: HTMLCanvasElement, width: number, height: number) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true })
  gl.setPixelRatio(Math.min(2, (window.devicePixelRatio || 1) * 1.25)); gl.setSize(width, height, false)
  gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.15
  const pm = new THREE.PMREMGenerator(gl), env = pm.fromScene(new RoomEnvironment(), 0.04).texture
  const floorTex = woodTexture(true, '#7d4d2a', '#4a2a15'), oakTex = woodTexture(false, '#b9824c', '#8a5830'), glow = glowTexture()
  let S = new THREE.Scene(), cam: THREE.PerspectiveCamera, at: Room | null = null, groups = new Map<string, THREE.Group>()
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xd9f54e, transparent: true, opacity: 0.5, depthWrite: false })); mark.rotation.order = 'YXZ'
  /** Figures somebody else puts in the room and takes out again. */
  const extra = new THREE.Group(); let hemi: THREE.HemisphereLight, moon: THREE.DirectionalLight
  const wipe = () => S.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m !== mark) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
  const show = (s?: Spot | null) => { mark.visible = !!s; if (s) { mark.position.set(s.x, 0.02, s.z); mark.rotation.set(-Math.PI / 2, s.r, 0); mark.scale.set(s.w + 0.3, s.d + 0.3, 1) } }

  function draw(rows: FloorRow[], edit?: { room: Room; chosen: string | null }) {
  extra.removeFromParent(); wipe(); S = new THREE.Scene(); S.add(extra); groups = new Map()
  const spots = spotsOf(rows), room = edit?.room ?? roomOf(spots), R = seeded(4); cam = cameraFor(room, width / height); at = room
  S.environment = env; S.environmentIntensity = edit ? 0.4 : 0.11
  if (edit) { S.add(mark); show(spots.find(s => s.row.id === edit.chosen)) }

  const M = (color: number, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })
  const oak = M(0xd2ab86, 0.42, 0, { map: oakTex }), dark = M(0x1d211f, 0.5), wall = M(0x23513e, 0.8), slab = M(0x1c2220, 0.6), green = M(0x1f5a40, 0.65), brass = M(0xc98f4a, 0.28, 0.9)
  const steel = M(0xaeb4b6, 0.32, 0.85), stone = M(0xcfcac0, 0.3), white = M(0xe9e6df, 0.35), leather = M(0x8c4a26, 0.5), leaf = M(0x2f7a3a, 0.55), clay = M(0xa8603f, 0.75), board = M(0x141716, 0.7), paveA = M(0x8f9089, 0.9), paveB = M(0x7d7f79, 0.9)
  const glass = M(0x3a4a58, 0.12, 0.1, { transparent: true, opacity: 0.82, emissive: 0x2a3b4a, emissiveIntensity: 0.55 }), bulb = new THREE.MeshBasicMaterial({ color: 0xffdca0 }), strip = new THREE.MeshBasicMaterial({ color: 0xffb765 }), coffee = M(0x3a1c0c, 0.25)

  const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D, ry = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; to.add(o); return o }
  /** A box standing on y, w wide, h high, d deep. */
  const box = (to: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material, r = 0.012, ry = 0) => put(r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z, to, ry)
  const cyl = (to: THREE.Object3D, x: number, y: number, z: number, r: number, h: number, m: THREE.Material, r2 = r, seg = 32) => put(new THREE.CylinderGeometry(r2, r, h, seg), m, x, y + h / 2, z, to)

  // The shell
  const { x0, x1, z0, z1 } = room, W = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  floorTex.repeat.set(W / 2.6, D / 2.6)
  const fl = put(new THREE.PlaneGeometry(W, D), M(edit ? 0xffffff : 0xa39a94, 0.38, 0, { map: floorTex }), cx, 0, cz, S); fl.rotation.x = -Math.PI / 2; fl.castShadow = false
  box(S, cx, -0.34, cz, W + 0.24, 0.33, D + 0.24, slab, 0.03)
  box(S, cx, 0, z0 - 0.06, W + 0.24, WALL, 0.12, wall)
  box(S, x0 - 0.06, 0, cz, 0.12, 0.55, D, wall); box(S, x0 - 0.06, WALL - 0.25, cz, 0.12, 0.25, D, wall)
  const bays = Math.max(2, Math.round(D / 1.7))
  for (let i = 0; i <= bays; i++) box(S, x0 - 0.06, 0.5, z0 + 0.05 + (D - 0.1) * i / bays, 0.11, WALL - 0.7, 0.09, dark, 0.005)
  box(S, x0 - 0.06, 0.55, cz, 0.02, WALL - 0.8, D - 0.1, glass, 0).castShadow = false

  const lampAt: { x: number; z: number; on: boolean }[] = []
  const chair = (to: THREE.Object3D, x: number, z: number, a: number) => { // a: the way the sitter faces
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = a; to.add(c)
    box(c, 0, 0.43, 0, 0.4, 0.045, 0.4, oak, 0.018); box(c, -0.19, 0.62, 0, 0.028, 0.2, 0.4, oak)
    for (const u of [-0.17, 0.17]) for (const v of [-0.17, 0.17]) box(c, u, 0, v, 0.028, u < 0 ? 0.8 : 0.44, 0.028, dark, 0.006)
  }
  const cups = (to: THREE.Object3D, n: number, r: number) => { for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n + 0.5, x = r * Math.cos(a), z = r * Math.sin(a); cyl(to, x, 0.75, z, 0.062, 0.01, white); cyl(to, x, 0.76, z, 0.028, 0.052, white, 0.04); cyl(to, x, 0.809, z, 0.035, 0.004, coffee) } }
  const plant = (x: number, z: number, s: number, S2: THREE.Object3D = S) => {
    cyl(S2, x, 0, z, 0.17 * s, 0.36 * s, clay, 0.21 * s)
    const g = new THREE.SphereGeometry(1, 10, 6)
    for (let i = 0; i < 26; i++) { const a = R() * 6.28, t = 0.2 + R() * 0.8, l = (0.35 + R() * 0.25) * s, o = put(g, leaf, x + Math.cos(a) * l * 0.42 * t, 0.5 * s + l * (1.15 - t * 0.5), z + Math.sin(a) * l * 0.42 * t, S2); o.scale.set(0.03 * s, 0.26 * s, 0.085 * s); o.rotation.set(0, -a, -(0.55 + t * 0.7), 'YXZ') }
  }

  // Outdoor tables stand on paving: one terrace where they are together, a patch each where indoor things sit between.
  const out = spots.filter(s => isTable(s.row) && isOutside(s.row))
  if (out.length) {
    const patch = (l: Spot[]) => ({ a: Math.max(x0, Math.min(...l.map(s => s.x - s.w / 2)) - 0.75), b: Math.min(x1, Math.max(...l.map(s => s.x + s.w / 2)) + 0.75), c: Math.max(z0, Math.min(...l.map(s => s.z - s.d / 2)) - 0.75), e: Math.min(z1, Math.max(...l.map(s => s.z + s.d / 2)) + 0.75) })
    const one = patch(out), clear = spots.every(s => out.includes(s) || s.x < one.a || s.x > one.b || s.z < one.c || s.z > one.e)
    for (const p of clear ? [one] : out.map(s => patch([s]))) { const n = Math.max(1, Math.round((p.b - p.a) / 0.6)), m = Math.max(1, Math.round((p.e - p.c) / 0.6)), w = (p.b - p.a) / n, d = (p.e - p.c) / m
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) box(S, p.a + w * (i + 0.5), 0, p.c + d * (j + 0.5), w - 0.018, 0.014 + R() * 0.003, d - 0.018, (i + j) % 3 ? paveA : paveB, 0) }
  }
  for (const s of spots) {
    const g = new THREE.Group(); g.position.set(s.x, 0, s.z); g.rotation.y = s.r; S.add(g); groups.set(s.row.id, g)
    const long = Math.max(s.w, s.d), deep = Math.min(s.w, s.d), turned = s.d > s.w
    if (isTable(s.row)) {
      const on = isBusy(s.row.status ?? null), seats = Math.max(0, Math.min(12, num(s.row.seats, 2))), shape = s.row.shape ?? 'square'
      if (!edit) lampAt.push({ x: s.x, z: s.z, on })
      if (shape === 'round') {
        const r = Math.max(0.34, long * 0.52)
        cyl(g, 0, 0.71, 0, r, 0.035, seats > 2 ? oak : stone, r, 64); cyl(g, 0, 0, 0, 0.035, 0.71, dark); cyl(g, 0, 0, 0, 0.24, 0.02, dark)
        for (let i = 0; i < seats; i++) { const a = i * 2 * Math.PI / seats + (seats > 2 ? 0.35 : 0); chair(g, (r + 0.24) * Math.cos(a), (r + 0.24) * Math.sin(a), Math.PI - a) }
      } else {
        if (turned) g.rotation.y += Math.PI / 2
        const L = Math.max(0.66, long * 0.95), d = Math.max(0.62, Math.min(0.86, deep * 0.9)), booth = shape === 'booth'
        box(g, 0, 0.71, 0, L, 0.04, d, oak)
        if (L < 0.95) { box(g, 0, 0, 0, 0.06, 0.71, 0.06, dark); box(g, 0, 0, 0, 0.4, 0.02, 0.4, dark) } else for (const u of [-1, 1]) box(g, u * (L / 2 - 0.12), 0, 0, 0.05, 0.71, d - 0.14, dark)
        if (booth) { box(g, 0, 0, d / 2 + 0.36, L + 0.3, 0.44, 0.52, leather, 0.05); box(g, 0, 0, d / 2 + 0.62, L + 0.3, 0.98, 0.16, leather, 0.05); const n = Math.min(4, Math.ceil(seats / 2)); for (let i = 0; i < n; i++) chair(g, (i - (n - 1) / 2) * (L / n), -d / 2 - 0.24, -Math.PI / 2) }
        else if (seats <= 2 && L < 0.95) { if (seats) chair(g, -L / 2 - 0.23, 0, 0); if (seats > 1) chair(g, L / 2 + 0.23, 0, Math.PI) }
        else { const n = Math.ceil(seats / 2), gap = Math.min(0.62, L / n); for (let i = 0; i < seats; i++) { const back = i % 2 === 0; chair(g, (Math.floor(i / 2) - (n - 1) / 2) * gap, back ? -d / 2 - 0.22 : d / 2 + 0.22, back ? -Math.PI / 2 : Math.PI / 2) } }
      }
      if (on) cups(g, Math.min(seats || 1, 4), shape === 'round' && seats > 2 ? 0.3 : 0.2)
    } else if (s.kind === 'counter') {
      if (!turned) g.rotation.y += Math.PI / 2 // built running front to back
      const L = Math.max(1.4, long), d = Math.max(0.55, deep)
      box(g, 0, 0, 0, d, 0.95, L, green, 0.015); box(g, 0.02, 0.95, 0, d + 0.1, 0.05, L + 0.1, stone); box(g, d / 2 + 0.01, 0.08, 0, 0.012, 0.02, L - 0.1, strip, 0).castShadow = false
      const m = -L / 2 + 0.5; box(g, -0.05, 1, m, 0.44, 0.06, 0.74, dark); box(g, -0.06, 1.06, m, 0.36, 0.34, 0.72, steel, 0.03); box(g, -0.06, 1.4, m, 0.3, 0.03, 0.66, brass)
      for (let i = 0; i < 6; i++) cyl(g, -0.11 + 0.11 * (i % 2), 1.43, m - 0.2 + 0.2 * Math.floor(i / 2), 0.038, 0.05, white)
      cyl(g, -0.05, 1, m + 0.6, 0.075, 0.3, dark); cyl(g, -0.05, 1.3, m + 0.6, 0.08, 0.13, M(0x4a2a16, 0.3), 0.11)
      if (L > 1.7) { box(g, 0, 1, L / 2 - 0.3, 0.3, 0.02, 0.24, dark); box(g, 0.02, 1.02, L / 2 - 0.3, 0.03, 0.22, 0.26, dark) }
    } else if (s.kind === 'bar') {
      if (turned) g.rotation.y += Math.PI / 2
      const L = Math.max(1.2, long), d = Math.max(0.5, deep); box(g, 0, 0, 0, L, 0.95, d, green, 0.015); box(g, 0, 0.95, 0, L + 0.06, 0.05, d + 0.08, stone); box(g, 0, 0.1, d / 2 + 0.01, L - 0.1, 0.02, 0.012, strip, 0).castShadow = false
      if (!turned && s.z - s.d / 2 - z0 < 0.8) for (const y of [1.35, 1.8]) {
        box(S, s.x, y, z0 + 0.15, L, 0.035, 0.26, oak); for (let x = -L / 2 + 0.12; x < L / 2 - 0.05; x += 0.15) cyl(S, s.x + x, y + 0.035, z0 + 0.15, 0.03 + R() * 0.015, 0.13 + R() * 0.15, [white, brass, green, clay, steel][Math.floor(R() * 5)], undefined, 16)
        if (y < 1.5) box(S, s.x, y - 0.03, z0 + 0.03, L, 0.02, 0.012, strip, 0).castShadow = false
      }
    } else if (s.kind === 'kitchen') {
      const L = Math.max(1.4, s.w), d = Math.max(1, s.d), b = -d / 2 + 0.32
      box(g, 0, 0, b, L, 0.9, 0.64, steel); box(g, 0, 0.9, b, L, 0.04, 0.68, steel); box(g, -L * 0.15, 0.95, b, 0.8, 0.05, 0.55, dark)
      for (const u of [-0.2, 0.2]) for (const v of [-0.13, 0.13]) cyl(g, -L * 0.15 + u, 1, b + v, 0.09, 0.02, dark)
      cyl(g, -L * 0.15 - 0.2, 1.02, b - 0.13, 0.11, 0.13, steel); if (L > 1.8) box(g, L / 2 - 0.36, 0, b, 0.7, 1.75, 0.66, steel, 0.02)
      const f = d / 2 - 0.22; box(g, 0, 0, f, L, 1.05, 0.42, green, 0.015); box(g, 0, 1.05, f, L + 0.06, 0.05, 0.5, stone); box(g, 0, 1.62, f, L, 0.04, 0.3, oak); box(g, 0, 1.6, f, L - 0.2, 0.015, 0.03, strip, 0).castShadow = false
      for (const u of [-1, 1]) box(g, u * (L / 2 - 0.05), 1.1, f, 0.04, 0.52, 0.28, dark); for (let i = 0; i < Math.floor(L / 0.5); i++) cyl(g, -L / 2 + 0.35 + 0.5 * i, 1.1, f, 0.12, 0.018, white)
      const l = new THREE.PointLight(0xffe0be, 5, 4, 2); l.position.set(s.x, 1.9, s.z); S.add(l)
    } else if (s.kind === 'entrance') {
      box(g, 0, 0.002, 0, Math.max(0.7, s.w), 0.012, Math.max(0.5, s.d), M(0x2a2f2c, 0.95), 0.005)
      if (s.x - x0 < 1.2) { box(S, x0 + 0.005, 0, s.z, 0.05, 2.1, 0.95, oak); box(S, x0 + 0.04, 1, s.z + 0.36, 0.05, 0.16, 0.03, brass) } else if (s.z - z0 < 1.2) { box(S, s.x, 0, z0 + 0.005, 0.95, 2.1, 0.05, oak); box(S, s.x + 0.36, 1, z0 + 0.04, 0.03, 0.16, 0.05, brass) }
    } else if (s.kind === 'plant') plant(0, 0, 1, g)
    else if (s.kind === 'wall') box(g, 0, 0, 0, Math.max(0.1, s.w), 1.2, Math.max(0.1, s.d), wall)
  }
  // Dressing, only where the owner's layout leaves the space
  const free = (x: number, z: number, r: number) => spots.every(s => Math.hypot(s.x - x, s.z - z) > Math.max(s.w, s.d) / 2 + r)
  if (!edit) for (const [x, z, k] of [[x1 - 0.42, z1 - 0.45, 1.15], [x0 + 0.42, z1 - 0.45, 1.2], [x1 - 0.42, z0 + 0.42, 1]]) if (free(x, z, 0.75)) plant(x, z, k)
  const back = spots.filter(s => s.z - s.d / 2 - z0 < 1).map(s => [s.x - s.w / 2, s.x + s.w / 2]).sort((a, b) => a[0] - b[0])
  let from = x0 + 0.4, best = [0, 0]; for (const [a, b] of [...back, [x1 - 0.3, x1]]) { if (a - from > best[1] - best[0]) best = [from, a]; from = Math.max(from, b) }
  if (!edit && best[1] - best[0] > 1.6) box(S, (best[0] + best[1]) / 2, 0.95, z0 + 0.03, Math.min(2.6, best[1] - best[0] - 0.5), 1.1, 0.05, board)

  // Light: a cool evening from the window side, a warm lamp over every table that is taken
  hemi = new THREE.HemisphereLight(0x9fc0d8, 0x2a1a10, edit ? 1.3 : 0.5); S.add(hemi)
  moon = new THREE.DirectionalLight(0xb9d6f0, 1.5); moon.position.set(x0 - 5, 8, cz + 3); moon.target.position.set(cx, 0, cz); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); moon.shadow.radius = 6; moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.02
  const q = Math.max(W, D) * 0.75; Object.assign(moon.shadow.camera, { left: -q, right: q, top: q, bottom: -q, near: 0.5, far: 30 }); S.add(moon, moon.target)
  const rim = new THREE.DirectionalLight(0xc5dcf5, 0.55); rim.position.set(x1 + 5, 7, z0 + 1); rim.target.position.set(cx, 0, cz); S.add(rim, rim.target)
  const lit = lampAt.filter(l => l.on).length
  let shadows = 6 // a phone's graphics chip allows only so many
  for (const l of lampAt) {
    const y = 1.92; cyl(S, l.x, y, l.z, 0.19, 0.15, l.on ? brass : dark, 0.05); const cord = cyl(S, l.x, y + 0.15, l.z, 0.007, WALL - y - 0.15 + 0.5, dark, 0.007, 6); cord.castShadow = false
    if (!l.on) continue
    cyl(S, l.x, y - 0.012, l.z, 0.15, 0.012, bulb).castShadow = false
    if (lit > 14) { const p = new THREE.PointLight(0xffb066, 2.2, 3, 2); p.position.set(l.x, 1.7, l.z); S.add(p) } else {
      const s = new THREE.SpotLight(0xffd9b0, 24, 5, 0.86, 0.75, 1.7); s.position.set(l.x, y - 0.03, l.z); s.target.position.set(l.x, 0, l.z); if (shadows-- > 0) { s.castShadow = true; s.shadow.mapSize.set(512, 512); s.shadow.radius = 4; s.shadow.bias = -0.002 } S.add(s, s.target)
    }
    const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 })); h.position.set(l.x, y - 0.02, l.z); h.scale.setScalar(0.95); S.add(h)
  }
  gl.render(S, cam)
  }
  return {
    draw,
    /** The same room from another side, for a phone that turns it with a finger. Angles in radians, zoom 1 is the whole room, pan in metres. Nothing in the room has moved, so its shadows are kept. */
    look(v: { turn: number; lift: number; zoom: number; x: number; z: number }, light = 1) {
      if (!at) return
      const whole = cameraFor(at, width / height), mid = new THREE.Vector3((at.x0 + at.x1) / 2, 0.55, (at.z0 + at.z1) / 2), far = whole.position.distanceTo(mid) / v.zoom
      cam = whole; mid.x += v.x; mid.z += v.z
      cam.position.set(mid.x + far * Math.cos(v.lift) * Math.sin(v.turn), mid.y + far * Math.sin(v.lift), mid.z + far * Math.cos(v.lift) * Math.cos(v.turn)); cam.lookAt(mid); cam.updateMatrixWorld()
      const was = gl.toneMappingExposure; gl.toneMappingExposure = was * light; S.environmentIntensity = 0.11 * light * light
      gl.shadowMap.autoUpdate = false; gl.render(S, cam); gl.shadowMap.autoUpdate = true; gl.toneMappingExposure = was
    },
    /** Where a point of the room is in the picture now, in pixels. */
    where(x: number, y: number, z: number) { const p = new THREE.Vector3(x, y, z).project(cam); return { x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2, seen: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 } },
    /** Slides one thing while it is dragged; the full room is drawn again when it is let go. */
    slide(s: Spot) { const g = groups.get(s.row.id); if (!g) return; g.position.set(s.x, 0, s.z); show(s); gl.render(S, cam) },
    extra,
    /** The light of an hour: 0 is night and 1 midday; warm is early and late sun. The room itself is not drawn again. */
    hour(day: number, warm: number) { hemi.intensity = 0.34 + day * 1.5; hemi.color.setRGB(0.62 + warm * 0.3, 0.75, 0.86 - warm * 0.3); moon.intensity = 1.1 + day * 2.1; moon.color.setRGB(0.72 + Math.max(day * 0.28, warm * 0.28), 0.84 - warm * 0.16 + day * 0.12, 0.95 - warm * 0.5) },
    close() { extra.removeFromParent(); wipe(); mark.geometry.dispose(); (mark.material as THREE.Material).dispose(); floorTex.dispose(); oakTex.dispose(); glow.dispose(); env.dispose(); pm.dispose(); gl.dispose(); gl.forceContextLoss() },
  }
}
export function drawFloor(canvas: HTMLCanvasElement, rows: FloorRow[], width: number, height: number) { const f = openFloor(canvas, width, height); f.draw(rows); return f.close }
