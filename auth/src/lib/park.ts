import type { Use } from './copy.ts'

// The landing page's pixel park. Each tab has its own walk; both start and end at the desk.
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
  look: boolean
  recording: boolean
}
type Point = { x: number; y: number }
/** One beat of a walk. Cues fire at a fraction of the way through it. */
type Step = {
  name: 'desk' | 'rise' | 'walk' | 'stand' | 'down' | 'bench' | 'up' | 'in' | 'done'
  time: number
  from: number
  to: number
  /** Which way he faces when he isn't walking. */
  dir?: number
  /** Phone in hand at the start and end of the beat; otherwise it's in his pocket. */
  phone?: [number, number]
  look?: boolean
  recording?: boolean
  bird?: boolean
  cues?: [number, (head: Point) => void][]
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
    room: '#75658f',
    room2: '#806f9b',
    trim: '#f1dcc0',
    floor: '#a96744',
    glow: '#ffd9a0',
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
    room: '#85485c',
    room2: '#935468',
    trim: '#e2a983',
    floor: '#6d3f58',
    glow: '#ffc27a',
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

export function createPark({ page, canvas: cv, words, orbButton, text }: Options, first: Use) {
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
    script: Use = first
  let sun = { x: 0, y: 0 },
    pops: [number, number, number][] = [],
    stars: [number, number, number][] = [],
    boxes: DOMRect[] = [],
    steps: Step[] = []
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
    // The near wall is cut away, so this is wallpaper, not brick.
    R(C.room, 0, top, hw - 3, 41, q)
    for (let x = 3; x < hw - 5; x += 6) R(C.room2, x, top + 1, 2, 34, q)
    R(C.trim, 0, G - 6, hw - 5, 1, q)
    R(C.room2, 0, G - 5, hw - 5, 3, q)
    R(C.floor, 0, G - 2, hw, 2, q)
    R(C.wall, hw - 5, top, 3, 39, q)
    R(C.wall2, hw - 3, top, 1, 39, q)
    // wall lamp
    const lx = 40,
      ly = top + 9
    for (let y = -9; y < 22; y++)
      for (let x = -15; x < 10; x++) {
        const d = Math.hypot(x, y * 0.8)
        if (d < 16 && (1 - d / 16) * 0.75 > B4[(y & 3) * 4 + (x & 3)]!) R(C.glow, lx + x, ly + y, 1, 1, q)
      }
    R(C.iron, lx + 3, ly - 1, 6, 1, q)
    R(C.iron, lx + 8, ly - 3, 1, 5, q)
    R(C.lamp, lx - 1, ly - 4, 3, 1, q)
    R(C.lamp, lx - 2, ly - 3, 5, 2, q)
    R(C.lamp, lx - 3, ly - 1, 7, 2, q)
    for (let i = 0; i < 16; i++)
      R(i % 4 === 3 ? C.roof2 : C.roof, 0, top - 1 - i, Math.max(0, hw + 4 - i * 2), 1, q)
    R(C.roof2, 0, top, hw + 3, 1, q)
    R(C.roof2, 9, top - 21, 7, 9, q)
    R(C.wood, 8, top - 22, 9, 2, q)
    // desk and chair
    R(C.wood2, 1, G - 9, 24, 2, q)
    R(C.wood, 3, G - 7, 2, 7, q)
    R(C.wood, 21, G - 7, 2, 7, q)
    R(C.iron, 29, G - 9, 10, 2, q)
    R(C.iron, 38, G - 20, 2, 12, q)
    R(C.iron, 33, G - 7, 2, 5, q)
    R(C.iron, 30, G - 2, 8, 1, q)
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
    boxes = text().map((e) => {
      if (!e.matches('h1, p')) return e.getBoundingClientRect()
      // Balanced lines are narrower than their box, so measure the letters.
      const range = document.createRange()
      range.selectNodeContents(e)
      return range.getBoundingClientRect()
    })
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
  const HEAD_UP = [
    '...HHHHH...',
    '.HHHHHHSSS.',
    'HHHHHHSESS.',
    'HHHHHSSESSS',
    'HHHsSSSSSS.',
    'HHHSSSSmm..',
    '.HHSSSSSS..',
    '..SSSSSS...',
    '...SSS.....',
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
        if (p.recording && clock % 0.9 < 0.55) R('#ff4d4d', h[0] + d * 2, h[1] - 6, 2, 2)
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
      p.look ? HEAD_UP : HEAD,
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

  // ---------- the two walks ----------
  const seat = 33,
    ASK = [0.5, 1.4, 2.3, 3.2]
  function plan() {
    const door = seat + 7,
      small = px === 3,
      say = (line: string) => (head: Point) => speak(line, head),
      walk = (from: number, to: number, more: Partial<Step> = {}): Step => ({
        name: 'walk',
        time: Math.abs(to - from) / speed,
        from,
        to,
        ...more,
      }),
      stay = (name: Step['name'], time: number, x: number, more: Partial<Step> = {}): Step => ({
        name,
        time,
        from: x,
        to: x,
        ...more,
      })
    // On phones the questions fill the sky, so they clear before he says anything.
    const clears = small ? [5.2, 5.5, 5.8, 6.1] : [7.6, 7.9, 8.2, 8.5],
      first = small ? 6.4 : 3.9,
      leave = first + script.mutters.length * 2.3 + (small ? 0 : 0.6),
      deskTime = Math.max(leave, clears[3]!) + 1.9
    const desk = stay('desk', deskTime, seat, {
      cues: [
        ...ASK.map((time, i): [number, () => void] => [time / deskTime, () => ask(i)]),
        ...clears.map((time, i): [number, () => void] => [time / deskTime, () => clear(i)]),
        ...script.mutters.map((line, i): [number, (head: Point) => void] => [
          (first + i * 2.3) / deskTime,
          say(line),
        ]),
        [leave / deskTime, say(script.leave)],
      ],
    })
    const rise = stay('rise', 0.9, seat, { to: door })
    const home = [
      stay('in', 0.9, door, { to: seat }),
      stay('done', 6.4, seat, {
        cues: [
          [0.06, say(script.home)],
          [0.5, (head) => speak(script.reply, head, true)],
        ],
      }),
    ]
    if (script.id === 'ahead') {
      const [one, two, three] = script.thoughts,
        idea = Math.round(W * (small ? 0.5 : 0.34)),
        sky = Math.min(xb + 44, Math.round(W * 0.9)),
        up = sun.x >= sky ? 1 : -1
      steps = [
        desk,
        rise,
        walk(door, idea, { cues: [[small ? 0.1 : 0.35, say(script.stroll)]] }),
        stay('stand', 3, idea, { dir: 1, phone: [0, 1], cues: [[0.08, say(script.idea)]] }),
        walk(idea, sky, {
          phone: [1, 1],
          recording: true,
          cues: [
            [0.04, say(one)],
            [small ? 0.6 : 0.5, say(two)],
          ],
        }),
        stay('stand', 4.6, sky, { dir: up, look: true, cues: [[0.2, say(script.sky)]] }),
        walk(sky, xb + 7),
        stay('down', 0.9, xb + 7, { to: xb }),
        stay('bench', 8.6, xb, {
          bird: true,
          phone: [1, 1],
          recording: true,
          cues: [
            [0.1, say(three)],
            [0.62, say(script.settled)],
          ],
        }),
        stay('up', 0.9, xb, { to: xb + 7 }),
        walk(xb + 7, door),
        ...home,
      ]
    } else {
      const [one, two] = script.recalls,
        stop = Math.round(W * (small ? 0.5 : 0.4)),
        lines = (spoken: readonly string[], at: number[]): Step['cues'] =>
          spoken.map((line, i) => [at[i]!, say(line)])
      const asks = (x: number, dir: number, question: string) =>
        stay('stand', 5.2, x, {
          dir,
          phone: [0, 1],
          cues: [
            [0.12, (head) => showCard(question, head)],
            [0.68, pressRecord],
            [0.84, closeCard],
          ],
        })
      steps = [
        desk,
        rise,
        walk(door, stop),
        asks(stop, 1, one.question),
        walk(stop, xe, {
          time: Math.max(8.4, (xe - stop) / speed),
          phone: [1, 0],
          recording: true,
          cues: lines(one.spoken, [0.03, 0.35, 0.66]),
        }),
        asks(xe, -1, two.question),
        walk(xe, stop, {
          time: Math.max(8.4, (xe - stop) / speed),
          phone: [1, 0],
          recording: true,
          cues: lines(two.spoken, [0.03, 0.35, 0.66]),
        }),
        walk(stop, door, { cues: [[0.1, say(script.settled)]] }),
        ...home,
      ]
    }
    total = steps.reduce((sum, step) => sum + step.time, 0)
  }
  function at(time: number): [Step, number, number] {
    let i = 0
    while (i < steps.length - 1 && time >= steps[i]!.time) time -= steps[i++]!.time
    const step = steps[i]!
    return [step, time / step.time, time]
  }
  function pose(time: number): Pose {
    const [step, k, s] = at(time),
      { name, from, to } = step,
      seated = name === 'desk' || name === 'done' || name === 'bench',
      walking = name === 'walk',
      left = step.time - s,
      [start, end] = step.phone ?? [0, 0]
    let dir = step.dir ?? 1
    if (walking) dir = to > from ? 1 : -1
    if (name === 'desk' || name === 'in' || name === 'done' || (name === 'rise' && k < 0.6)) dir = -1
    return {
      name,
      x: mix(from, to, walking ? k : ease(k)),
      dir,
      sit: seated ? 1 : name === 'down' || name === 'in' ? k : name === 'up' || name === 'rise' ? 1 - k : 0,
      go: walking ? ease(Math.min(s, left) / 0.22) : 0,
      // He reaches for it once he's stopped, and pockets it at the end of a beat.
      phone: start < end ? ease((s - 0.4) / 0.5) : start > end ? ease((left - 0.2) / 0.5) : start,
      type: name === 'desk' && s < ASK[1]! ? 1 : 0,
      phase: (mix(from, to, k) * dir) / 23,
      think: seated,
      talk: false,
      look: Boolean(step.look) && k > 0.1 && k < 0.92,
      recording: Boolean(step.recording),
    }
  }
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
  function popAt(e: HTMLElement) {
    const b = e.getBoundingClientRect()
    pops.push([(b.left + b.width / 2) / px, (b.top + scrollY - pageTop + 14) / px, clock])
  }
  let pile: HTMLElement[] = []
  /** Scatter the questions over the open sky. Phones have no room for that, so they get a ragged stack. */
  function placePile() {
    if (!pile.length) return
    const gap = 6,
      small = innerWidth < 700,
      floor = (G - (small ? 65 : 74)) * px
    if (small) {
      let y = floor - pile.reduce((h, e) => h + e.offsetHeight + gap, 0)
      pile.forEach((e, i) => {
        const room = innerWidth - e.offsetWidth - 32
        e.style.left = 16 + Math.max(0, room) * [0, 1, 0.25, 0.8][i % 4]! + 'px'
        e.style.top = y + 'px'
        y += e.offsetHeight + gap
      })
      return
    }
    type Box = { left: number; top: number; right: number; bottom: number }
    const grow = (b: Box, x: number, y: number): Box => ({
      left: b.left - x,
      right: b.right + x,
      top: b.top - y,
      bottom: b.bottom + y,
    })
    const orb = 12 * px,
      fixed: Box[] = [
        ...boxes.map((b) => ({
          left: b.left,
          right: b.right,
          top: b.top + scrollY - pageTop,
          bottom: b.bottom + scrollY - pageTop,
        })),
        { left: sun.x * px - orb, right: sun.x * px + orb, top: sun.y * px - orb, bottom: sun.y * px + orb },
        // Leave the air above the roof for what he mutters.
        { left: 0, right: 350, top: (G - 90) * px, bottom: H * px },
      ]
    const ideal = [
      [0.03, 1],
      [0.42, 0.62],
      [0.62, 1],
      [0.9, 0.2],
    ]
    // The longest question has the fewest places to go, so it picks first.
    const order = pile.map((_, i) => i).sort((a, b) => pile[b]!.offsetWidth - pile[a]!.offsetWidth)
    for (const [padX, padY] of [
      [30, 16],
      [20, 8],
      [12, 3],
    ]) {
      const taken = fixed.map((b) => grow(b, padX!, padY!)),
        spots = new Map<number, Box>()
      for (const i of order) {
        const w = pile[i]!.offsetWidth,
          h = pile[i]!.offsetHeight,
          right = innerWidth - w - 24,
          [fx, fy] = ideal[i % 4]!
        let best: Box | undefined,
          score = Infinity
        for (let y = 80; y <= floor - h; y += 6)
          for (let x = 24; x <= right; x += 12) {
            const far = Math.hypot(x - (24 + (right - 24) * fx!), (y - (80 + (floor - h - 80) * fy!)) * 1.6)
            if (far >= score) continue
            if (taken.some((b) => x < b.right && x + w > b.left && y < b.bottom && y + h > b.top)) continue
            score = far
            best = { left: x, top: y, right: x + w, bottom: y + h }
          }
        if (!best) continue
        spots.set(i, best)
        taken.push(grow(best, padX!, padY!))
      }
      pile.forEach((e, i) => {
        const spot = spots.get(i)
        // A window too small for all four shows fewer; none may cover the page's text.
        e.hidden = !spot
        if (!spot) return
        e.style.left = spot.left + 'px'
        e.style.top = spot.top + 'px'
      })
      if (spots.size === pile.length) return
    }
  }
  function ask(i: number) {
    if (i === 0) {
      pile = script.questions.map((question) => {
        const e = document.createElement('span')
        e.className = 'agent question'
        e.textContent = question
        words.append(e)
        return e
      })
      placePile()
    }
    pile[i]?.classList.add('asked')
    pops.push([12, G - 34, clock])
    boop('agent')
  }
  function clear(i: number) {
    const e = pile[i]
    if (!e) return
    popAt(e)
    boop('pop')
    e.classList.add('gone')
    e.onanimationend = () => e.remove()
    if (i === pile.length - 1) pile = []
  }
  // The question his phone asks, floating above him until he presses record.
  let card: HTMLElement | undefined
  function showCard(question: string, head: Point) {
    card?.remove()
    card = document.createElement('div')
    card.className = 'card'
    const line = document.createElement('p'),
      record = document.createElement('b')
    line.textContent = question
    record.textContent = 'Record'
    card.append(line, record)
    words.append(card)
    const w = card.offsetWidth,
      left = Math.max(14, Math.min(innerWidth - w - 14, head.x * px - w / 2))
    card.style.left = left + 'px'
    card.style.bottom = (H - head.y + 4) * px + 'px'
    card.style.setProperty('--tail', head.x * px - left + 'px')
    boop('agent')
  }
  function pressRecord() {
    card?.classList.add('pressed')
    boop('me')
  }
  function closeCard() {
    const e = card
    if (!e) return
    card = undefined
    popAt(e)
    boop('pop')
    e.classList.add('gone')
    e.onanimationend = (event) => event.target === e && e.remove()
  }
  function speak(line: string, head: Point, agent = false) {
    const e = document.createElement('span')
    e.className = agent ? 'agent said' : 'me said'
    e.textContent = line
    words.append(e)
    // Lift earlier words clear of a new line.
    for (const o of words.querySelectorAll<HTMLElement>('.said')) {
      if (o === e) continue
      const lift = Number(o.dataset.lift ?? 0) + e.offsetHeight + 6
      o.dataset.lift = String(lift)
      o.style.translate = `0 ${-lift}px`
    }
    const ax = agent ? 14 : head.x,
      ay = agent ? G - 34 : head.y,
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
      popAt(e)
      boop('pop')
      e.remove()
    }
  }
  /** A coding agent in 21 by 15 pixels: title bar, transcript and prompt box. */
  function agentScreen(scene: string) {
    const [, k] = at(t),
      x = 2,
      y = G - 28,
      asked = scene === 'desk' ? ASK.filter((time) => k * steps[0]!.time >= time).length : 4,
      answered = scene === 'done' ? script.answers.filter((_, n) => k > 0.45 + n * 0.08) : [],
      blink = clock % 1 < 0.55
    R(C.phone, x - 1, y - 1, 23, 17)
    R(C.phone, 10, G - 12, 5, 2)
    R(C.phone, 7, G - 10, 11, 1)
    R('#1d1836', x, y, 21, 15)
    R('#463c74', x, y, 21, 2)
    R('#f0736a', x + 1, y, 1, 1)
    R('#f5bd4f', x + 3, y, 1, 1)
    R('#7fce7a', x + 5, y, 1, 1)
    const work = ['#9a8fd0', '#7fce7a', '#f0736a', '#7fce7a'],
      wide = [13, 10, 15, 12]
    for (let i = 0; i < 4; i++) {
      const row = y + 3 + i * 2
      if (answered.some((n) => n === i)) {
        R('#7fce7a', x + 1, row, 2, 1)
        R('#7fce7a', x + 4, row, wide[i]!, 1)
      } else if (i < asked) {
        if (scene !== 'desk' || i < asked - 1 || blink) R('#ffc65c', x + 1, row, 2, 1)
        R('#ffc65c', x + 4, row, wide[i]!, 1)
      } else {
        R('#c9c0ee', x + 1, row, 1, 1)
        R(work[i]!, x + 3, row, 4 + (((clock * 7 + i * 5) % wide[i]!) | 0), 1)
      }
    }
    R('#6f63a8', x, y + 11, 21, 1)
    R('#ff9d6b', x + 1, y + 13, 1, 1)
    const typed = scene === 'done' && k < 0.4 ? Math.floor((k / 0.4) * 14) : 0
    if (typed) R('#f5eeff', x + 3, y + 13, typed, 1)
    if (blink || typed) R('#f5eeff', x + 3 + typed, y + 12, 1, 2)
  }
  /** A small bird that joins him on the back of the bench. */
  function bird(k: number, s: number) {
    const land = ease((k - 0.08) / 0.2),
      leave = ease((k - 0.88) / 0.12),
      x = xb + 13 + (1 - land) * 46 + leave * 40,
      y = G - 24 - (1 - land) * 44 - leave * 46,
      flying = land < 1 || leave > 0,
      body = theme === 'day' ? '#3f5f86' : '#a9c4f5',
      map = { B: body, R: theme === 'day' ? '#e4615a' : '#f0a0b8', E: '#1a1030', Y: '#f5bd4f', L: C.iron }
    if (flying) {
      const up = s % 0.24 < 0.12
      art(
        up ? ['.B..B..', '.BBBB..', 'YEBRBBB'] : ['.......', 'YEBBBBB', '.BBRB..', '..BB...'],
        x,
        y,
        map,
        leave > 0,
      )
      return
    }
    const hop = s % 2.3 < 0.16 ? 1 : 0,
      peck = s % 3.1 > 2.7
    art(
      peck
        ? ['.......', '.BBBBB.', 'BEBRBBB', 'Y.RRB..', '..L.L..']
        : ['.BB....', 'YEBBB..', '.RRBBBB', '.RRBB..', '..L.L..'],
      x,
      y - hop,
      map,
    )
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
    } else {
      const busy = [...boxes, ...[...words.children].map((e) => e.getBoundingClientRect())]
      for (let i = 0; i < 9; i++) {
        const x = ((clock * (9 + (i % 3)) + (i * W) / 4.3 + (i % 2) * 13) % (W + 40)) - 20,
          y = G * (0.1 + ((i * 37) % 50) / 100) + Math.sin(clock * 0.7 + i) * 2,
          f = ((clock * 5 + i * 1.7) % 3) | 0
        if (
          !busy.some(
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
    }
    const p = pose(t)
    agentScreen(p.name)
    p.talk = clock < talkTill
    const head = person(p),
      [step, k, s] = at(t)
    if (step.bird) bird(k, s)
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
    const due = (time: number) => was < time && t >= time
    for (const { time, cues = [] } of steps) {
      for (const [k, run] of cues) if (due(o + time * k)) run(head)
      o += time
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
    pile = []
    card = undefined
    pops = []
    t = 0
    if (calm) {
      // Without motion, hold on one moment of him talking.
      const still = steps.findIndex((step) => step.recording)
      t = steps.slice(0, still).reduce((sum, step) => sum + step.time, 0) + steps[still]!.time * 0.5
      speak(script.id === 'ahead' ? script.thoughts[0] : script.recalls[0].spoken[0], draw())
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
    placePile()
    t = Math.min(t, total - 0.1)
    draw()
  }

  const resize = new ResizeObserver(layout)
  return {
    start(sky: Theme) {
      theme = sky
      C = PAL[sky]
      layout()
      resize.observe(page)
      void document.fonts.load("30px 'Jersey 10'")
      frame = requestAnimationFrame(tick)
    },
    walk(next: Use) {
      script = next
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
