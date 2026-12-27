// The landing page's pixel park. One loop: desk, walk, bench, walk, home.
export type Theme = 'day' | 'night'
type Ctx = CanvasRenderingContext2D
type Leg = { h: number; k: number; toe: number }
type Pose = {
  name: string
  x: number
  dir: number
  sit: number
  go: number
  phone: number
  type: number
  phase: number
  think: boolean
  talk: boolean
}
interface Options {
  page: HTMLElement
  canvas: HTMLCanvasElement
  words: HTMLElement
  orbButton: HTMLElement
  /** Text that stars and birds should keep clear of. */
  text: () => Element[]
}
const PAL = {
  day: {
    sky: ['#ee9f86', '#f3b190', '#f7c39c', '#fbd5ab', '#fee6c2'],
    far: '#f0b58c',
    mid: '#d9a878',
    grass: '#8c9a4e',
    tuft: '#a9b45e',
    path: '#e2b67c',
    soil: '#5a2f2c',
    soil2: '#6b3a33',
    leaf: ['#75803f', '#939c50', '#b3b465'],
    trunk: '#7d4a38',
    wall: '#f8dfb6',
    wall2: '#eccb9c',
    roof: '#b5503f',
    roof2: '#973e36',
    wood: '#8a4f36',
    wood2: '#a96744',
    glass: '#fbf1d8',
    iron: '#5a3a3c',
    lamp: '#fdf0cf',
    hair: '#3d1f1e',
    skin: '#e6a27a',
    skin2: '#c98463',
    coat: '#2f7d80',
    coat2: '#226266',
    leg: '#413358',
    leg2: '#30264a',
    shoe: '#fff1dc',
    phone: '#2a1a20',
    screen: '#fff6e2',
    ink: '#33161a',
    orb: '#fff0c4',
    orb2: '#fbd07c',
    bloom: ['#e4615a', '#fff1dc', '#f0a43c'],
  },
  night: {
    sky: ['#17153a', '#201d4c', '#2c275f', '#3b3274', '#4f4189'],
    far: '#3c3578',
    mid: '#322c69',
    grass: '#2f4a6b',
    tuft: '#3f6083',
    path: '#54598f',
    soil: '#14112f',
    soil2: '#1d193f',
    leaf: ['#26345f', '#33467a', '#445c94'],
    trunk: '#2a2450',
    wall: '#f2bf74',
    wall2: '#dc9f5c',
    roof: '#5a3a7c',
    roof2: '#472d68',
    wood: '#5b3a5c',
    wood2: '#77507a',
    glass: '#8fb7e8',
    iron: '#1b1740',
    lamp: '#ffe2a0',
    hair: '#2a1a3a',
    skin: '#d99a8c',
    skin2: '#b0767c',
    coat: '#4fa3b5',
    coat2: '#3a7f98',
    leg: '#6a5aa0',
    leg2: '#4d4180',
    shoe: '#efe6ff',
    phone: '#0f0c26',
    screen: '#d9ecff',
    ink: '#f5eeff',
    orb: '#fdf3cf',
    orb2: '#e8d49a',
    bloom: ['#c77bd0', '#cfd8ff', '#8f8be6'],
  },
}
type Palette = typeof PAL.day

export function createPark({ page, canvas: cv, words, orbButton, text }: Options) {
  const g = cv.getContext('2d')!
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  let px = 4,
    W = 0,
    H = 0,
    G = 0,
    theme: Theme = 'day',
    C: Palette = PAL.day,
    fade = 0,
    t = 0,
    clock = 0,
    paused = calm,
    xb = 0,
    xe = 0,
    speed = 20,
    total = 0,
    frame = 0
  let bg: HTMLCanvasElement,
    old: HTMLCanvasElement | undefined,
    script: readonly string[] = []
  let sun = { x: 0, y: 0 },
    pops: [number, number, number][] = [],
    stars: [number, number, number][] = [],
    boxes: DOMRect[] = [],
    seg: [string, number][] = []
  const hw = 54
  const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
  const rnd = (s: number) => () =>
    ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0) >>> 0) / 4294967296
  const R = (c: string, x: number, y: number, w = 1, h = 1, q = g) => {
    q.fillStyle = c
    q.fillRect(Math.round(x), Math.round(y), w, h)
  }
  const art = (rows: string[], x: number, y: number, map: Record<string, string>, flip = false, q = g) =>
    rows.forEach((r, j) => {
      for (let i = 0; i < r.length; i++) {
        const c = map[r[i]]
        if (c) R(c, x + (flip ? r.length - 1 - i : i), y + j, 1, 1, q)
      }
    })

  // ---------- still scenery ----------
  function tree(q: Ctx, x: number, h: number, seed: number) {
    const r = rnd(seed),
      cy = G - h + 13,
      blobs = [
        [0, 0, 11],
        [-9, 5, 8],
        [9, 4, 8],
        [-4, -6, 8],
        [5, -5, 7],
      ]
    for (let y = cy; y < G; y++) R(C.trunk, x - 1, y, y > G - 3 ? 4 : 3, 1, q)
    R(C.trunk, x - 4, cy + 15, 3, 1, q)
    R(C.trunk, x - 5, cy + 14, 2, 1, q)
    for (let y = -16; y < 16; y++)
      for (let i = -20; i < 20; i++) {
        let best = -1
        for (const [bx, by, br] of blobs) {
          const d = Math.hypot(i - bx, (y - by) * 1.1)
          if (d < br + (r() < 0.12 ? 0.8 : 0))
            best = Math.max(best, (((bx - i) * -0.5 - (y - by)) / br) * 0.5 + 0.5)
        }
        if (best < 0) continue
        const k = best + (B4[(y & 3) * 4 + (i & 3)] - 0.5) * 0.35
        R(C.leaf[k > 0.78 ? 2 : k > 0.36 ? 1 : 0], x + i, cy + y, 1, 1, q)
      }
  }
  function home(q: Ctx) {
    const top = G - 41
    R(C.wall, 0, top, hw - 3, 41, q)
    for (let y = top + 3; y < G - 4; y += 6)
      for (let x = (y & 1) * 4; x < hw - 6; x += 9) R(C.wall2, x, y, 2, 1, q)
    R(C.wall2, 0, G - 4, hw - 3, 4, q)
    R(C.wood, 0, G - 1, hw, 1, q)
    R(C.roof2, hw - 4, top, 3, 14, q)
    for (let i = 0; i < 16; i++)
      R(i % 4 === 3 ? C.roof2 : C.roof, 0, top - 1 - i, Math.max(0, hw + 4 - i * 2), 1, q)
    R(C.roof2, 0, top, hw + 3, 1, q)
    R(C.roof2, 9, top - 21, 7, 9, q)
    R(C.wood, 8, top - 22, 9, 2, q)
    R(C.wood, 26, top + 7, 14, 12, q)
    R(C.glass, 27, top + 8, 12, 10, q)
    R(C.wood, 32, top + 8, 1, 10, q)
    R(C.wood, 27, top + 12, 12, 1, q)
    // desk and chair
    R(C.wood, 3, G - 13, 21, 2, q)
    R(C.wood, 5, G - 11, 2, 11, q)
    R(C.wood, 20, G - 11, 2, 11, q)
    R(C.iron, 29, G - 9, 10, 2, q)
    R(C.iron, 38, G - 20, 2, 12, q)
    R(C.iron, 33, G - 7, 2, 5, q)
    R(C.iron, 30, G - 2, 8, 1, q)
    // plant
    R(C.roof, 44, G - 6, 5, 5, q)
    R(C.leaf[1], 45, G - 12, 1, 6, q)
    R(C.leaf[0], 43, G - 10, 2, 2, q)
    R(C.leaf[2], 47, G - 11, 3, 2, q)
    R(C.leaf[1], 46, G - 14, 2, 3, q)
  }
  function bench(q: Ctx) {
    const x = xb - 17
    R(C.iron, x + 3, G - 18, 2, 18, q)
    R(C.iron, x + 31, G - 18, 2, 18, q)
    R(C.wood2, x, G - 19, 36, 2, q)
    R(C.wood, x, G - 15, 36, 2, q)
    R(C.wood2, x - 1, G - 9, 38, 2, q)
    R(C.wood, x - 1, G - 7, 38, 1, q)
  }
  function lamp(q: Ctx) {
    const x = xb + 27
    R(C.iron, x, G - 44, 2, 44, q)
    R(C.iron, x - 2, G - 2, 6, 2, q)
    R(C.iron, x - 3, G - 46, 8, 1, q)
    R(C.lamp, x - 2, G - 45, 6, 5, q)
    R(C.iron, x - 3, G - 40, 8, 1, q)
    if (theme === 'night')
      for (let y = -22; y < 23; y++)
        for (let i = -22; i < 23; i++) {
          const d = Math.hypot(i, y)
          if (d > 4 && d < 22 && (1 - d / 22) * 0.5 > B4[(y & 3) * 4 + (i & 3)]) {
            q.globalAlpha = 0.55
            R('#c99a86', x + 1 + i, G - 43 + y, 1, 1, q)
            q.globalAlpha = 1
          }
        }
  }
  function orb(q: Ctx) {
    const { x, y } = sun,
      n = theme === 'night'
    for (let j = -22; j <= 22; j++)
      for (let i = -22; i <= 22; i++) {
        const d = Math.hypot(i, j)
        if (n) {
          if (d < 9.5 && Math.hypot(i - 5, j + 3) > 8.6)
            R(d > 8.2 && i < 0 ? C.orb2 : C.orb, x + i, y + j, 1, 1, q)
        } else if (d < 9.5) R(d > 8 ? C.orb2 : C.orb, x + i, y + j, 1, 1, q)
        else if (d < 20 && (1 - d / 20) * 0.8 > B4[(j & 3) * 4 + (i & 3)]) R(C.orb2, x + i, y + j, 1, 1, q)
      }
  }
  function paint() {
    bg = document.createElement('canvas')
    bg.width = W
    bg.height = H
    const q = bg.getContext('2d')!,
      r = rnd(7)
    for (let y = 0; y < G; y++)
      for (let x = 0; x < W; x++) {
        const f = (y / G) * 4,
          i = Math.min(3, f | 0)
        R(C.sky[f - i > B4[(y & 3) * 4 + (x & 3)] ? i + 1 : i], x, y, 1, 1, q)
      }
    stars = []
    boxes = text().map((e) => e.getBoundingClientRect())
    if (theme === 'night')
      for (let n = 0; n < (W * G) / 210; n++) {
        const x = (r() * W) | 0,
          y = (r() * (G - 34)) | 0,
          k = r()
        if (
          boxes.some(
            (b) => x * px > b.left - 8 && x * px < b.right + 8 && y * px > b.top - 4 && y * px < b.bottom + 4,
          ) ||
          Math.hypot(x - sun.x, y - sun.y) < 14
        )
          continue
        if (k < 0.25 && y < G - 75) stars.push([x, y, r() * 9])
        else {
          R(k > 0.9 ? '#fff6d6' : '#8d84c9', x, y, 1, 1, q)
          if (k > 0.965) {
            for (const [a, b] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ])
              R('#8d84c9', x + a, y + b, 1, 1, q)
          }
        }
      }
    orb(q)
    for (let x = 0; x < W; x++) {
      const a = 20 + 9 * Math.sin(x / 37 + 1) + 5 * Math.sin(x / 17),
        b = 11 + 6 * Math.sin(x / 29 + 4) + 3 * Math.sin(x / 11)
      R(C.far, x, G - a, 1, a + 1, q)
      R(C.mid, x, G - b, 1, b + 1, q)
    }
    const T =
      W < 200
        ? [
            [0.52, 50, 3],
            [0.95, 56, 8],
          ]
        : [
            [0.29, 52, 3],
            [0.41, 64, 5],
            [0.8, 58, 8],
            [0.93, 68, 12],
          ]
    for (const [f, h, s] of T) tree(q, Math.round(W * f), h, s)
    R(C.grass, 0, G - 1, W, 4, q)
    R(C.path, 0, G + 1, W, 2, q)
    R(C.soil, 0, G + 3, W, H, q)
    for (let i = 0; i < W / 2; i++) {
      const x = (r() * W) | 0
      if (x > hw) R(C.tuft, x, G - 2 - Number(r() < 0.4), 1, 2, q)
      R(C.soil2, r() * W, G + 4 + r() * (H - G), 2, 1, q)
    }
    for (let i = 0; i < W / 16; i++) {
      const x = (hw + 8 + r() * (W - hw)) | 0
      R(C.tuft, x, G - 4, 1, 3, q)
      R(C.bloom[i % 3], x - 1, G - 5, 3, 1, q)
      R(C.bloom[i % 3], x, G - 6, 1, 3, q)
    }
    home(q)
    bench(q)
    lamp(q)
  }

  // ---------- the person: joints, not frames ----------
  const HEAD = [
    '...HHHHHH..',
    '.HHHHHHHHH.',
    'HHHHHHHHHH.',
    'HHHHHHSSSS.',
    'HHHHSSSESS.',
    '.HHsSSSESSS',
    '.HHSSSSSSS.',
    '..SSSSSmm..',
    '...SSSSSS..',
    '...sSS.....',
  ]
  const rad = (a: number) => (a * Math.PI) / 180,
    mix = (a: number, b: number, k: number) => a + (b - a) * k,
    ease = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k))
  function limb(x: number, y: number, a: number, l: number, w: number, c: string): [number, number] {
    const X = x + Math.sin(a) * l,
      Y = y + Math.cos(a) * l,
      n = Math.ceil(l * 1.5)
    for (let i = 0; i <= n; i++) R(c, mix(x, X, i / n) - (w - 1) / 2, mix(y, Y, i / n) - (w - 1) / 2, w, w)
    return [X, Y]
  }
  function walkLeg(f: number): Leg {
    f = ((f % 1) + 1) % 1
    const swing = f > 0.5 ? Math.sin((f - 0.5) * 2 * Math.PI) : 0
    return {
      h: rad(2 + 23 * Math.cos(f * 2 * Math.PI)),
      k: rad(5 + 52 * Math.pow(Math.max(0, swing), 1.2)),
      toe: f < 0.12 ? 0.35 : f > 0.4 && f < 0.75 ? -0.7 : 0,
    }
  }
  function person(p: Pose) {
    const go = p.go,
      sit = ease(p.sit),
      leg = (o: number): Leg => {
        const w = walkLeg(p.phase + o),
          h = mix(o ? -0.03 : 0.03, w.h, go),
          k = mix(0.02, w.k, go)
        return {
          h: mix(h, rad(o ? 84 : 88), sit),
          k: mix(k, rad(o ? 80 : 92), sit),
          toe: w.toe * go * (1 - sit),
        }
      }
    const near = leg(0),
      far = leg(0.5),
      foot = (l: Leg) => 7 * Math.cos(l.h) + 7 * Math.cos(l.h - l.k),
      hip = G - 1 - Math.max(foot(near), foot(far)),
      d = p.dir,
      x = p.x
    const drawLeg = (l: Leg, c: string) => {
      const k = limb(x, hip, l.h * d, 7, 3, c),
        a = limb(k[0], k[1], (l.h - l.k) * d, 7, 3, c)
      for (let i = 0; i < 5; i++)
        R(C.shoe, a[0] + d * (i - 1), a[1] - Math.round(l.toe * (i - 1) * 0.8), 1, 2)
    }
    const breath = Math.sin(clock * 2.2) > 0.4 && go < 0.5 ? 1 : 0,
      sy = hip - 9 - breath,
      swing = Math.cos(p.phase * 2 * Math.PI)
    const arm = (u: number, e: number, c: string, phone = false) => {
      const el = limb(x - d * 0.5, sy + 1, u * d, 5, 3, c),
        h = limb(el[0], el[1], (u + e) * d, 5, 2, c)
      R(C.skin, h[0] - 1, h[1] - 1, 2, 2)
      if (phone) {
        R(C.phone, h[0] + (d > 0 ? 0 : -1), h[1] - 5, 2, 5)
        R(C.screen, h[0], h[1] - 4, 1, 3)
      }
    }
    const type = p.type ? Math.sin(clock * 15) * 0.12 : 0
    arm(mix(rad(24 * swing * go), 0.55 + type, p.type), mix(0.25, 1, p.type), C.coat2)
    drawLeg(far, C.leg2)
    drawLeg(near, C.leg)
    for (let i = 0; i < 11 + breath; i++) {
      const y = hip + 1 - i,
        top = Number(i > 9)
      R(C.coat, x - 3 + top, y, 7 - 2 * top, 1)
      R(C.coat2, d > 0 ? x - 3 + top : x + 3 - top, y, 1, 1)
    }
    R(C.coat2, x - 3, hip + 1, 7, 1)
    const blink = clock % 3.7 < 0.12,
      nod = p.think ? Math.round(Math.sin(clock * 1.1) * 0.6) : 0
    art(
      HEAD,
      x - (d > 0 ? 4 : 6),
      sy - 10 + nod,
      {
        H: C.hair,
        S: C.skin,
        s: C.skin2,
        E: blink ? C.skin2 : theme === 'night' ? '#1a1030' : C.ink,
        m: p.talk && Math.sin(clock * 17) > -0.2 ? '#7a2f33' : C.skin,
      },
      d < 0,
    )
    const up = p.phone
    arm(
      mix(mix(rad(-24 * swing * go), 0.55 - type, p.type), 0.35, up),
      mix(mix(0.25, 1.05, p.type), 2.05, up),
      C.coat,
      up > 0.6,
    )
    return { x: x + d * 5, y: sy - 12 }
  }

  // ---------- one loop: desk, walk, bench, walk, home ----------
  const seat = 33
  function plan() {
    const a = seat + 7
    seg = [
      ['desk', 5.2],
      ['rise', 0.9],
      ['out', (xb + 7 - a) / speed],
      ['down', 0.9],
      ['bench', 10.5],
      ['up', 0.9],
      ['on', (xe - xb - 7) / speed],
      ['turn', 1],
      ['back', (xe - a) / speed],
      ['in', 0.9],
      ['done', 6],
    ]
    total = seg.reduce((s, e) => s + e[1], 0)
  }
  function at(time: number): [string, number, number] {
    let i = 0
    while (i < seg.length - 1 && time >= seg[i][1]) time -= seg[i++][1]
    return [seg[i][0], time / seg[i][1], time]
  }
  function pose(time: number): Pose {
    const [n, k, s] = at(time),
      a = seat + 7,
      p: Pose = {
        name: n,
        dir: 1,
        sit: 0,
        go: 1,
        phone: 1,
        type: 0,
        x: a,
        phase: 0,
        think: false,
        talk: false,
      }
    if (n === 'desk') Object.assign(p, { x: seat, dir: -1, sit: 1, go: 0, phone: 0, type: 1 })
    if (n === 'rise')
      Object.assign(p, {
        x: mix(seat, a, ease(k)),
        dir: k < 0.6 ? -1 : 1,
        sit: 1 - k,
        go: 0,
        phone: 0,
        type: Math.max(0, 1 - k * 3),
      })
    if (n === 'out') p.x = mix(a, xb + 7, k)
    if (n === 'down') Object.assign(p, { x: mix(xb + 7, xb, ease(k)), sit: k, go: 0 })
    if (n === 'bench') Object.assign(p, { x: xb, sit: 1, go: 0, think: true })
    if (n === 'up') Object.assign(p, { x: mix(xb, xb + 7, ease(k)), sit: 1 - k, go: 0 })
    if (n === 'on') p.x = mix(xb + 7, xe, k)
    if (n === 'turn') Object.assign(p, { x: xe, go: 0, dir: k < 0.5 ? 1 : -1 })
    if (n === 'back') {
      p.x = mix(xe, a, k)
      p.dir = -1
    }
    if (n === 'in') Object.assign(p, { x: mix(a, seat, ease(k)), dir: -1, sit: k, go: 0, phone: 0 })
    if (n === 'done') Object.assign(p, { x: seat, dir: -1, sit: 1, go: 0, phone: 0 })
    if (p.go) {
      const left = seg.find((e) => e[0] === n)![1] - s
      p.go = ease(Math.min(s, left) / 0.22)
      p.phone = n === 'out' ? ease((s - 0.6) / 0.5) : n === 'back' ? ease((left - 0.5) / 0.5) : 1
    }
    p.phase = (p.x * p.dir) / 23
    return p
  }
  const CUES: [string, number, number][] = [
    ['desk', 0.12, 0],
    ['out', 0.22, 1],
    ['out', 0.62, 2],
    ['bench', 0.05, 3],
    ['bench', 0.36, 4],
    ['bench', 0.68, 5],
    ['back', 0.14, 6],
    ['back', 0.55, 7],
    ['done', 0.06, 8],
    ['done', 0.5, 9],
  ]
  let audio: AudioContext | undefined,
    sound = false,
    talkTill = 0
  function boop(kind: 'agent' | 'me' | 'pop') {
    if (!sound || !audio) return
    const a = audio,
      n = a.currentTime,
      o = a.createOscillator(),
      v = a.createGain(),
      f = kind === 'agent' ? 300 : kind === 'pop' ? 620 : 440
    o.type = 'sine'
    o.frequency.setValueAtTime(f, n)
    o.frequency.exponentialRampToValueAtTime(f * 1.75, n + 0.07)
    v.gain.setValueAtTime(0.0001, n)
    v.gain.exponentialRampToValueAtTime(kind === 'pop' ? 0.04 : 0.13, n + 0.012)
    v.gain.exponentialRampToValueAtTime(0.0001, n + 0.14)
    o.connect(v).connect(a.destination)
    o.start(n)
    o.stop(n + 0.16)
  }
  function speak(i: number, head: { x: number; y: number }) {
    const agent = i === 0 || i === 9,
      e = document.createElement('span')
    e.className = agent ? 'agent' : 'me'
    e.textContent = script[i]! // Lift earlier words clear of a new line.
    const earlier = [...words.children] as HTMLElement[]
    earlier.forEach((o, j) => (o.style.translate = `0 ${-62 * (earlier.length - j)}px`))
    words.append(e)
    const ax = agent ? 14 : head.x,
      ay = agent ? G - 28 : head.y,
      w = e.offsetWidth,
      x = Math.max(14, Math.min(innerWidth - w - 14, ax * px - (agent ? 20 : w / 2)))
    e.style.left = x + 'px'
    const top = (G - 72) * px - e.offsetHeight + 30
    e.style.top = top + 'px'
    e.style.setProperty('--rise', ay * px - top - 20 + 'px')
    if (!agent) talkTill = clock + 1.7
    pops.push([ax, ay, clock])
    boop(agent ? 'agent' : 'me')
    if (calm) return
    e.onanimationend = () => {
      const b = e.getBoundingClientRect()
      pops.push([(b.left + w / 2) / px, (b.top + scrollY - pageTop + 14) / px, clock])
      boop('pop')
      e.remove()
    }
  }
  function draw() {
    g.drawImage(bg, 0, 0)
    if (fade > 0 && old) {
      g.globalAlpha = fade
      g.drawImage(old, 0, 0)
      g.globalAlpha = 1
    }
    if (theme === 'night') {
      for (const [x, y, o] of stars) {
        const s = Math.sin(clock * 1.6 + o)
        if (s > -0.5) R(s > 0.6 ? '#fffbe6' : '#a9a0df', x, y)
      }
      const m = clock % 11
      if (m < 0.7)
        for (let i = 0; i < 9; i++)
          R(i < 3 ? '#fff' : '#8d84c9', W * 0.62 - m * 70 + i * 1.6, G * 0.12 + m * 32 - i * 0.75)
      for (let i = 0; i < 9; i++)
        if (Math.sin(clock * 1.3 + i * 2) > 0)
          R(
            '#ffe48a',
            hw + 20 + ((i * 47) % (W - hw - 20)) + Math.sin(clock * 0.5 + i) * 6,
            G - 7 - ((i * 5) % 17) + Math.sin(clock * 0.8 + i * 3) * 3,
          )
    } else
      for (let i = 0; i < 9; i++) {
        const x = ((clock * (9 + (i % 3)) + (i * W) / 4.3 + (i % 2) * 13) % (W + 40)) - 20,
          y = G * (0.1 + ((i * 37) % 50) / 100) + Math.sin(clock * 0.7 + i) * 2,
          f = ((clock * 5 + i * 1.7) % 3) | 0
        if (
          !boxes.some(
            (b) =>
              x * px > b.left - 36 && x * px < b.right + 8 && y * px > b.top - 20 && y * px < b.bottom + 6,
          )
        )
          art(
            [
              ['X.....X', '.XX.XX.', '...X...'],
              ['XXX.XXX', '...X...'],
              ['..XXX..', 'XX...XX'],
            ][f],
            x,
            y,
            { X: '#7c3f3b' },
          )
      }
    // laptop
    const p = pose(t),
      s = C.screen,
      end = p.name === 'done'
    R(C.phone, 7, G - 23, 13, 10)
    R(s, 8, G - 22, 11, 8)
    R(C.phone, 5, G - 14, 16, 1)
    if (end && at(t)[1] > 0.42)
      art(['......X', '.....X.', 'X...X..', '.X.X...', '..X....'], 10, G - 20, { X: '#2b7f5c' })
    else if (p.name === 'desk' || end)
      for (let i = 0; i < 3; i++) R('#8a7ba8', 10, G - 20 + i * 2, 3 + (((clock * 3 + i * 3) % 5) | 0))
    else art(['.XXX.', 'X...X', '...X.', '..X..', '.....', '..X..'], 11, G - 21, { X: '#c2543f' })
    p.talk = clock < talkTill
    const head = person(p)
    pops = pops.filter((o) => clock - o[2] < 0.38)
    for (const [x, y, b] of pops) {
      const k = (clock - b) / 0.38
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        R(C.ink, x + Math.cos(a) * (2 + k * 7), y + Math.sin(a) * (2 + k * 7))
      }
    }
    return head
  }
  function step(dt: number) {
    const was = t
    t += dt
    clock += dt
    fade = Math.max(0, fade - dt * 1.6)
    const head = draw()
    let o = 0
    for (const [n, d] of seg) {
      for (const [m, k, i] of CUES)
        if (m === n) {
          const c = o + d * k
          if (was < c && t >= c) speak(i, head)
        }
      o += d
    }
    if (t >= total) t = 0
  }
  let pageTop = 0,
    last = 0
  function tick(n: number) {
    frame = requestAnimationFrame(tick)
    if (n - last < 32) return
    const dt = Math.min(0.08, (n - last) / 1000)
    last = n
    if (!paused) step(dt)
    else if (fade > 0) {
      fade = Math.max(0, fade - dt * 1.6)
      draw()
    }
  }
  function restart() {
    words.replaceChildren()
    pops = []
    t = 0
    if (calm) {
      t = 0
      for (const [n, d] of seg) {
        if (n === 'bench') break
        t += d
      }
      t += 4
      speak(5, draw())
    }
  }
  function layout() {
    px = innerWidth < 700 ? 3 : 4
    speed = px === 3 ? 13 : 20
    W = Math.ceil(innerWidth / px)
    const h = page.offsetHeight
    H = Math.ceil(h / px)
    G = H - (W < 200 ? 17 : 15)
    cv.width = W
    cv.height = H
    pageTop = page.getBoundingClientRect().top + scrollY
    cv.style.width = W * px + 'px'
    cv.style.height = H * px + 'px'
    const b = orbButton.getBoundingClientRect()
    sun = {
      x: Math.round((b.left + b.width / 2) / px),
      y: Math.round((b.top + scrollY - pageTop + b.height / 2) / px),
    }
    xb = Math.round(W * (W < 200 ? 0.66 : 0.6))
    xe = Math.round(W * (W < 200 ? 0.92 : 0.88))
    page.style.setProperty('--soil', (H - G - 3) * px + 'px')
    plan()
    paint()
    t = Math.min(t, total - 0.1)
    draw()
  }

  const resize = new ResizeObserver(layout)
  return {
    start(first: Theme) {
      theme = first
      C = PAL[first]
      layout()
      resize.observe(page)
      void document.fonts.load("30px 'Jersey 10'")
      frame = requestAnimationFrame(tick)
    },
    walk(lines: readonly string[]) {
      script = lines
      layout()
      restart()
    },
    layout,
    setTheme(next: Theme) {
      if (next === theme) return
      old = document.createElement('canvas')
      old.width = W
      old.height = H
      old.getContext('2d')!.drawImage(cv, 0, 0)
      fade = calm ? 0 : 1
      theme = next
      C = PAL[next]
      paint()
      draw()
    },
    setPaused(next: boolean) {
      paused = next || calm
    },
    setSound(next: boolean) {
      sound = next
      if (next) {
        audio ??= new AudioContext()
        void audio.resume()
        boop('me')
      }
    },
    destroy() {
      cancelAnimationFrame(frame)
      resize.disconnect()
      void audio?.close()
    },
  }
}
