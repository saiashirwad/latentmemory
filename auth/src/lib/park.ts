import type { Use } from './copy.ts'
import { drawBird, drawNote, type BirdPose } from './art/bird.ts'
import { HOUSE_WIDTH, drawChair, drawDesk, drawHouse, drawScreen, type Screen } from './art/house.ts'
import { drawGround, drawHills } from './art/land.ts'
import { palettes, type Colors, type Ctx, type Point, type Theme } from './art/palette.ts'
import {
  BENCH_TOP,
  TREE_CANOPY,
  drawBench,
  drawFlower,
  drawLamp,
  drawTree,
  drawTuft,
} from './art/park-props.ts'
import { STRIDE, drawPerson, type PersonPose } from './art/person.ts'
import { drawCloud, drawFlock, drawMoon, drawStar, drawSun } from './art/sky.ts'

export type { Theme }

// The landing page's pixel park. Each tab has its own walk; both start and end at the desk.
// This file stages the scene. Everything it draws lives in ./art.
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
  happy?: boolean
  /** Seconds since the bird scene began, when this beat starts. */
  bird?: number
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
export function createPark({ page, canvas: cv, words, orbButton, text }: Options, first: Use) {
  const g = cv.getContext('2d')!
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  let px = 3,
    W = 0,
    H = 0,
    G = 0,
    theme: Theme = 'day',
    C: Colors = palettes.day,
    fade = 0,
    t = 0,
    clock = 0,
    paused = calm,
    xb = 0,
    xe = 0,
    speed = 20,
    total = 0,
    frame = 0
  let sky: HTMLCanvasElement,
    haze: HTMLCanvasElement,
    land: HTMLCanvasElement,
    old: HTMLCanvasElement | undefined,
    script: Use = first
  let sun = { x: 0, y: 0 },
    pops: [number, number, number][] = [],
    stars: { x: number; y: number; kind: 0 | 1 | 2; offset: number }[] = [],
    boxes: DOMRect[] = [],
    steps: Step[] = []
  // The bird comes from behind this tree and goes back to it.
  let nest = { x: 0, y: 0 },
    cover: HTMLCanvasElement
  const rnd = (s: number) => () =>
    ((s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0) >>> 0) / 4294967296
  const R = (c: string, x: number, y: number, w = 1, h = 1, q = g) => {
    q.fillStyle = c
    q.fillRect(Math.round(x), Math.round(y), w, h)
  }
  const mix = (a: number, b: number, k: number) => a + (b - a) * k,
    ease = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k))
  const layer = () => {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    return [c, c.getContext('2d')!] as const
  }

  // ---------- still scenery ----------
  function paint() {
    paintSky()
    paintLand()
  }
  function paintSky() {
    const [canvas, q] = layer(),
      r = rnd(7)
    sky = canvas
    // Soft bands a few pixels tall. A dithered gradient shimmered behind everything.
    const blend = q.createLinearGradient(0, 0, 0, G)
    C.sky.forEach((color, i) => blend.addColorStop(i / 4, color))
    const strip = document.createElement('canvas')
    strip.width = 1
    strip.height = G
    const st = strip.getContext('2d')!
    st.fillStyle = blend
    st.fillRect(0, 0, 1, G)
    for (let y = 0; y < G; y += 4) q.drawImage(strip, 0, y, 1, 1, 0, y, W, 4)
    // The same sky without stars, to put behind words.
    const [plain, h] = layer()
    haze = plain
    h.drawImage(canvas, 0, 0)
    stars = []
    boxes = text().map((e) => {
      if (!e.matches('h1, p')) return e.getBoundingClientRect()
      // Balanced lines are narrower than their box, so measure the letters.
      const range = document.createRange()
      range.selectNodeContents(e)
      return range.getBoundingClientRect()
    })
    if (theme === 'night')
      for (let n = 0; n < (W * G) / 1500; n++) {
        const x = (r() * W) | 0,
          y = (r() * (G - 50)) | 0,
          k = r()
        if (
          boxes.some(
            (b) => x * px > b.left - 8 && x * px < b.right + 8 && y * px > b.top - 4 && y * px < b.bottom + 4,
          ) ||
          Math.hypot(x - sun.x, y - sun.y) < 20
        )
          continue
        const kind = k > 0.94 ? 2 : k > 0.7 ? 1 : 0
        if (k % 0.1 < 0.03) stars.push({ x, y, kind, offset: r() * 9 })
        else drawStar(q, C, x, y, kind, kind ? 0.6 : 0.35)
      }
    if (theme === 'night') drawMoon(q, C, sun.x, sun.y)
    else drawSun(q, C, sun.x, sun.y)
  }
  function paintLand() {
    const [canvas, q] = layer(),
      phone = W < 220,
      benchX = xb + 8,
      lampX = xb + (phone ? 41 : 46),
      at = (f: number) => Math.round(W * f)
    land = canvas
    drawHills(q, C, W, G)
    drawGround(q, C, 0, W, G, H)
    // Two trees frame the walk. The stretch between them stays open, so he's easy to follow.
    const trees: [number, 0 | 1 | 2][] = phone
      ? [[at(0.97), 0]]
      : [
          [at(W < 380 ? 0.42 : 0.34), 0],
          [at(W < 380 ? 0.95 : 0.86), 2],
        ]
    const [x, kind] = trees.at(-1)!
    nest = { x: x + TREE_CANOPY[kind]!.x, y: G + TREE_CANOPY[kind]!.y }
    const back = (paint: (q: Ctx) => void) => {
      const [canvas, q] = layer()
      paint(q)
      // Air between him and the scenery: everything back here leans towards the sky.
      q.globalCompositeOperation = 'source-atop'
      q.globalAlpha = theme === 'night' ? 0.34 : 0.26
      q.fillStyle = C.sky[3]
      q.fillRect(0, 0, W, H)
      q.globalCompositeOperation = 'source-over'
      q.globalAlpha = 1
      return canvas
    }
    q.drawImage(
      back((q) => trees.forEach(([x, kind]) => drawTree(q, C, x, G, kind))),
      0,
      0,
    )
    // A few planted spots, not a carpet.
    const beds = phone ? [0.52] : [0.26, 0.49, 0.77]
    beds.forEach((f, i) => {
      drawTuft(q, C, at(f) - 7, G, (i % 3) as 0 | 1 | 2)
      drawFlower(q, C, at(f), G, i as 0 | 1 | 2)
      if (!phone) drawFlower(q, C, at(f) + 9, G, i as 0 | 1 | 2)
    })
    drawBench(q, C, benchX, G)
    drawLamp(q, C, lampX, G, theme)
    drawHouse(q, C, G, theme)
    drawDesk(q, C, G)
    drawChair(q, C, G)
    cover = back((q) => drawTree(q, C, x, G, kind))
    drawLamp(cover.getContext('2d')!, C, lampX, G, theme)
  }

  // ---------- the two walks ----------
  const seat = 45,
    ASK = [0.5, 1.4, 2.3, 3.2]
  // When the two fuzzy parts of the document get saved for the walk.
  const SAVE = [7.4, 8.2]
  // When the bird sets off for the bench and for its tree, in seconds of the bird scene.
  let visits: [number, number][] = []
  function plan() {
    const door = seat,
      small = px === 2,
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
    const beat = (name: Step['name'], x: number, time: number, cues: [number, (head: Point) => void][]) =>
      stay(name, time, x, { cues: cues.map(([at, run]) => [at / time, run]) })
    let desk: Step
    if (script.id === 'ahead') {
      // On phones the questions fill the sky, so they clear before he says anything.
      const clears = small ? [5.2, 5.5, 5.8, 6.1] : [7.6, 7.9, 8.2, 8.5],
        first = small ? 6.4 : 3.9,
        leave = first + script.mutters.length * 2.3 + (small ? 0 : 0.6)
      desk = beat('desk', seat, Math.max(leave, clears[3]!) + 1.9, [
        ...ASK.map((time, i): [number, () => void] => [time, () => ask(i)]),
        ...clears.map((time, i): [number, () => void] => [time, () => clear(i)]),
        ...script.mutters.map((line, i): [number, (head: Point) => void] => [first + i * 2.3, say(line)]),
        [leave, say(script.leave)],
      ])
    } else {
      const saves = small ? [8.8, 9.5] : SAVE,
        clears = small ? [11.6, 11.9] : [10.2, 10.5],
        leave = clears[1]! + 0.4
      desk = beat('desk', seat, leave + 1.9, [
        ...script.studying.map((line, i): [number, (head: Point) => void] => [0.6 + i * 2.5, say(line)]),
        ...saves.map((time, i): [number, () => void] => [time, () => ask(i)]),
        ...clears.map((time, i): [number, () => void] => [time, () => clear(i)]),
        [leave, say(script.leave)],
      ])
    }
    const rise = stay('rise', 0.9, seat, { to: door })
    const replies = script.id === 'ahead' ? [script.reply] : script.replies
    const home = [
      stay('in', 0.9, door, { to: seat }),
      beat('done', seat, 6.4 + replies.length * 2.8, [
        [0.4, say(script.home)],
        ...replies.map((line, i): [number, (head: Point) => void] => [
          3.4 + i * 2.8,
          (head) => speak(line, head, true),
        ]),
      ]),
    ]
    if (script.id === 'ahead') {
      const pause = Math.round(W * (small ? 0.5 : 0.4)),
        pace = 1.9,
        listen = 8.4,
        yap = script.ramble.length * pace + 1.2,
        // Time alone on the bench before the bird comes back.
        gap = script.returns ? 4.2 : 0,
        talks = listen + gap + 2.8,
        leaves = talks + yap + 0.9
      const sings = (time: number, at: number[]): Step['cues'] => at.map((s) => [s / time, sing])
      steps = [
        desk,
        rise,
        walk(door, pause, { cues: [[0.12, say(script.stroll)]] }),
        stay('stand', 3.8, pause, { dir: 1, look: true, cues: [[0.2, say(script.sky)]] }),
        walk(pause, xb + 7),
        stay('down', 0.9, xb + 7, { to: xb }),
        // He just listens for a while, phone still in his pocket.
        stay('bench', 3.4, xb, {
          bird: 0,
          cues: [[2.3 / 3.4, say(script.bird)]],
        }),
        stay('bench', listen - 3.4, xb, {
          bird: 3.4,
          happy: true,
          cues: sings(listen - 3.4, [0.4, 2, 3.5]),
        }),
        ...(gap ? [stay('bench', gap, xb, { bird: listen })] : []),
        stay('bench', 2.8, xb, { bird: listen + gap, phone: [0, 1], cues: [[0.1, say(script.idea)]] }),
        stay('bench', yap, xb, {
          bird: talks,
          phone: [1, 1],
          recording: true,
          cues: [
            ...script.ramble.map((line, i): [number, (head: Point) => void] => [
              (0.2 + i * pace) / yap,
              (head) => speak(line, head, false, true),
            ]),
            ...sings(yap, [4.6, 9.8])!,
          ],
        }),
        stay('bench', 2.6, xb, { bird: talks + yap, happy: true, cues: sings(2.6, [0.1]) }),
        stay('up', 0.9, xb, { to: xb + 7 }),
        walk(xb + 7, door),
        ...home,
      ]
      visits = script.returns
        ? [
            [0.6, listen - 0.4],
            [listen + 2.3, leaves],
          ]
        : [[0.6, leaves]]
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
        walk(stop, door),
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
  function pose(time: number): PersonPose & { x: number; name: Step['name'] } {
    const [step, k, s] = at(time),
      { name, from, to } = step,
      left = step.time - s,
      [start, end] = step.phone ?? [0, 0],
      indoors = name === 'desk' || name === 'in' || name === 'done' || (name === 'rise' && k < 0.85),
      right = name === 'walk' ? to > from : (step.dir ?? 1) > 0 && !indoors,
      moving = name === 'rise' || name === 'up' || name === 'down' || name === 'in',
      // Whole strides, so every walk starts and stops with his feet together.
      strides = Math.max(1, Math.round((Math.abs(to - from) / STRIDE) * 2)) / 2
    return {
      name,
      x: Math.round(mix(from, to, name === 'walk' ? k : ease(k))),
      dir: right ? 1 : -1,
      action: name === 'walk' ? 'walk' : name === 'stand' ? 'stand' : moving ? 'rise' : 'sit',
      phase: (0.25 + k * strides) % 1,
      transition: name === 'rise' ? Math.min(1, k / 0.75) : name === 'up' ? k : 1 - k,
      // He reaches for it once he's stopped, and pockets it at the end of a beat.
      phone: start < end ? ease((s - 0.4) / 0.5) : start > end ? ease((left - 0.2) / 0.5) : start,
      typing: name === 'desk' && s < ASK[1]!,
      talking: clock < talkTill,
      lookUp: Boolean(step.look) && k > 0.1 && k < 0.92,
      recording: Boolean(step.recording),
      happy: Boolean(step.happy) && s > 1.2,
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
  let singTill = 0
  /** Three quick chirps, with notes drifting up from the bird. */
  function sing() {
    singTill = clock + 1.3
    if (!sound || !audio) return
    for (const [at, pitch] of [
      [0, 2700],
      [0.17, 3300],
      [0.34, 2900],
      [0.62, 3500],
      [0.74, 3100],
    ]) {
      const n = audio.currentTime + at!,
        o = audio.createOscillator(),
        v = audio.createGain()
      o.type = 'sine'
      o.frequency.setValueAtTime(pitch!, n)
      o.frequency.exponentialRampToValueAtTime(pitch! * 1.35, n + 0.04)
      o.frequency.exponentialRampToValueAtTime(pitch! * 0.9, n + 0.1)
      v.gain.setValueAtTime(0.0001, n)
      v.gain.exponentialRampToValueAtTime(0.035, n + 0.015)
      v.gain.exponentialRampToValueAtTime(0.0001, n + 0.11)
      o.connect(v).connect(audio.destination)
      o.start(n)
      o.stop(n + 0.13)
    }
  }
  function popAt(e: HTMLElement) {
    const b = e.getBoundingClientRect()
    pops.push([(b.left + b.width / 2) / px, (b.top + scrollY - pageTop + 14) / px, clock])
  }
  let pile: HTMLElement[] = []
  /** Scatter the questions over the open sky. Phones have no room for that, so they get a ragged stack. */
  function placePile() {
    if (!pile.length) return
    const gap = script.id === 'back' ? 18 : 6,
      small = innerWidth < 700,
      floor = (G - (small ? 104 : 106)) * px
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
    const orb = 16 * px,
      fixed: Box[] = [
        ...boxes.map((b) => ({
          left: b.left,
          right: b.right,
          top: b.top + scrollY - pageTop,
          bottom: b.bottom + scrollY - pageTop,
        })),
        { left: sun.x * px - orb, right: sun.x * px + orb, top: sun.y * px - orb, bottom: sun.y * px + orb },
        // Leave the air above the roof for what he mutters.
        { left: 0, right: 350, top: (G - 120) * px, bottom: H * px },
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
      const saved = script.id === 'back',
        questions = script.id === 'back' ? script.recalls.map((r) => r.question) : script.questions
      pile = questions.map((question) => {
        const e = document.createElement(saved ? 'div' : 'span')
        e.className = saved ? 'card saved question' : 'agent question'
        if (saved) e.append(Object.assign(document.createElement('p'), { textContent: question }))
        else e.textContent = question
        words.append(e)
        return e
      })
      placePile()
    }
    pile[i]?.classList.add('asked')
    pops.push([16, G - 44, clock])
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
  function speak(line: string, head: Point, agent = false, rambling = false) {
    const e = document.createElement('span')
    e.className = agent ? 'agent said' : rambling ? 'me said ramble' : 'me said'
    e.textContent = line
    words.append(e)
    // Lift earlier words clear of a new line.
    for (const o of words.querySelectorAll<HTMLElement>('.said')) {
      if (o === e) continue
      const lift = Number(o.dataset.lift ?? 0) + e.offsetHeight + 6
      o.dataset.lift = String(lift)
      o.style.translate = `0 ${-lift}px`
    }
    const ax = agent ? 16 : head.x,
      ay = agent ? G - 44 : head.y,
      w = e.offsetWidth,
      x = Math.max(14, Math.min(innerWidth - w - 14, ax * px - (agent ? 20 : w / 2)))
    const orb = 17 * px,
      reach = (sun.y + 15) * px > (G - (px === 2 ? 112 : 116)) * px - 110,
      crosses = reach && x < sun.x * px + orb && x + w > sun.x * px - orb,
      beside = sun.x * px - orb - w
    const left = crosses && beside >= 14 ? beside : x
    e.style.left = left + 'px'
    // Swell away from whichever screen edge is nearer.
    e.style.transformOrigin = `${(left / Math.max(1, innerWidth - w)) * 100}% 50%`
    // Words drift up 38px. On short screens, start lower and drop earlier lines before they reach the page's text.
    const ceiling = (from: number, to: number) =>
      Math.max(
        0,
        ...boxes
          .filter((b) => from < b.right + 24 && to > b.left - 24)
          .map((b) => b.bottom + scrollY - pageTop),
      )
    const top = Math.max(
      (G - (px === 2 ? 112 : 116)) * px - e.offsetHeight + 30,
      Math.min((G - 88) * px - e.offsetHeight, ceiling(left, left + w) + 42),
    )
    e.style.top = top + 'px'
    for (const o of words.querySelectorAll<HTMLElement>('.said')) {
      if (o === e) continue
      const highest = o.offsetTop - Number(o.dataset.lift ?? 0) - 38
      if (highest < ceiling(o.offsetLeft, o.offsetLeft + o.offsetWidth)) o.remove()
    }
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
  function screen(scene: Step['name']): Screen {
    const [, k, s] = at(t)
    if (script.id === 'ahead')
      return {
        kind: 'agent',
        asked: scene === 'desk' ? ASK.filter((time) => s >= time).length : 4,
        answered: scene === 'done' && k > 0.5 ? script.answers : [],
        typed: scene === 'done' && k < 0.4 ? k / 0.4 : 0,
      }
    if (scene === 'done') return { kind: 'chat', stage: s < 0.4 ? 0 : s < 3.4 ? 1 : s < 6.2 ? 2 : 3 }
    const read = scene === 'desk' ? s : Infinity,
      saves = px === 2 ? [8.8, 9.5] : SAVE
    return {
      kind: 'document',
      scroll: Math.min(1, read / 5.2),
      fuzzy: read > 4.4 ? 2 : read > 2.4 ? 1 : 0,
      saved: saves.filter((time) => read >= time).length,
    }
  }
  /** Out from behind the tree, onto the back of the bench, and home again. */
  function bird(s: number) {
    const perch = { x: xb + 24, y: G + BENCH_TOP },
      flight = 1.7,
      visit = visits.findLast(([arrive]) => s >= arrive)
    if (!visit || s > visit[1] + flight) return
    const back = s - visit[1],
      away = back > 0 ? back / flight : 1 - Math.min(1, (s - visit[0]) / flight)
    if (away > 0) {
      const k = ease(away)
      drawBird(
        g,
        C,
        Math.round(mix(perch.x, nest.x, k)),
        Math.round(mix(perch.y, nest.y + 9, k) - Math.sin(k * Math.PI) * 12),
        { action: 'fly', dir: back > 0 ? 1 : -1 },
        clock,
      )
      // The leaves close over it, so it never just vanishes.
      g.drawImage(cover, 0, 0)
      return
    }
    const singing = clock < singTill,
      idle = (s - visit[0]) % 7.4,
      action: BirdPose['action'] = singing
        ? 'sing'
        : idle > 6.7
          ? 'peck'
          : idle > 4 && idle < 4.56
            ? 'hop'
            : 'perch',
      since = singing
        ? 1.3 - (singTill - clock)
        : action === 'peck'
          ? idle - 6.7
          : action === 'hop'
            ? idle - 4
            : clock,
      beak = drawBird(g, C, perch.x, perch.y, { action, dir: -1 }, since)
    if (!singing) return
    for (const i of [0, 1] as const) {
      const k = (1.3 - (singTill - clock)) / 1.3 - i * 0.3
      if (k > 0 && k < 0.75)
        drawNote(
          g,
          C,
          Math.round(beak.x - 3 + i * 9 + Math.sin(k * 9)),
          Math.round(beak.y - 10 - k * 16),
          i,
          theme,
        )
    }
  }
  function draw() {
    g.drawImage(sky, 0, 0)
    for (const star of stars)
      drawStar(g, C, star.x, star.y, star.kind, (Math.sin(clock * 1.6 + star.offset) + 1) / 2)
    if (theme === 'night')
      for (const e of words.querySelectorAll('.said, .question')) {
        const b = e.getBoundingClientRect(),
          x = Math.max(0, Math.floor(b.left / px) - 2),
          y = Math.max(0, Math.floor((b.top + scrollY - pageTop) / px) - 1),
          w = Math.min(W - x, Math.ceil(b.width / px) + 4),
          h = Math.min(H - y, Math.ceil(b.height / px) + 2)
        if (w > 0 && h > 0) g.drawImage(haze, x, y, w, h, x, y, w, h)
      }
    if (theme === 'night') {
      const m = clock % 11
      if (m < 0.7)
        for (let i = 0; i < 12; i++)
          R(i < 4 ? C.cream[4] : C.cream[1], W * 0.62 - m * 90 + i * 1.6, G * 0.12 + m * 42 - i * 0.75)
    }
    // Clouds keep to the open sky under the page's text.
    const cloudTop = Math.max(...boxes.map((b) => b.bottom + scrollY - pageTop)) / px + 8
    for (const kind of [0, 1] as const)
      drawCloud(
        g,
        C,
        Math.round(((clock * (0.8 + kind * 0.3) + W * (0.55 + kind * 0.37)) % (W + 100)) - 80),
        Math.round(cloudTop + (G - 125 - cloudTop) * [0.55, 0.05][kind]!),
        kind,
        theme,
      )
    if (theme === 'day') {
      const busy = [...boxes, ...[...words.children].map((e) => e.getBoundingClientRect())]
      for (let i = 0; i < 3; i++) {
        const x = ((clock * (12 + (i % 3) * 2) + (i * W) / 3.3 + (i % 2) * 17) % (W + 50)) - 25,
          y = G * (0.1 + ((i * 37) % 50) / 100) + Math.sin(clock * 0.7 + i) * 3
        if (
          !busy.some(
            (b) =>
              x * px > b.left - 40 && x * px < b.right + 40 && y * px > b.top - 24 && y * px < b.bottom + 24,
          )
        )
          drawFlock(g, C, Math.round(x), Math.round(y), i % 3 ? 0 : 1, clock + i * 0.7)
      }
    }
    g.drawImage(land, 0, 0)
    if (theme === 'night')
      for (let i = 0; i < 5; i++)
        if (Math.sin(clock * 1.3 + i * 2) > 0)
          R(
            C.gold[4],
            HOUSE_WIDTH + 20 + ((i * 61) % (W - HOUSE_WIDTH - 20)) + Math.sin(clock * 0.5 + i) * 8,
            G - 9 - ((i * 7) % 24) + Math.sin(clock * 0.8 + i * 3) * 4,
          )
    const p = pose(t)
    drawScreen(g, C, G, screen(p.name), clock)
    const head = drawPerson(g, C, p.x, G, p, clock),
      [step, , s] = at(t)
    if (step.bird !== undefined) bird(step.bird + s)
    pops = pops.filter((o) => clock - o[2] < 0.38)
    const ink = theme === 'night' ? C.cream[4] : C.hair[0]
    for (const [x, y, b] of pops) {
      const k = (clock - b) / 0.38
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        R(ink, x + Math.cos(a) * (2 + k * 9), y + Math.sin(a) * (2 + k * 9))
      }
    }
    if (fade > 0 && old) {
      g.globalAlpha = fade
      g.drawImage(old, 0, 0)
      g.globalAlpha = 1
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
    singTill = talkTill = 0
    pops = []
    t = 0
    if (calm) {
      // Without motion, hold on one moment of him talking.
      const still = steps.findIndex((step) => step.recording)
      t = steps.slice(0, still).reduce((sum, step) => sum + step.time, 0) + steps[still]!.time * 0.5
      speak(script.id === 'ahead' ? script.ramble[0] : script.recalls[0].spoken[0], draw())
    }
  }
  function layout() {
    px = innerWidth < 700 ? 2 : 3
    speed = px === 2 ? 19 : 27
    W = Math.ceil(innerWidth / px)
    const h = page.offsetHeight
    H = Math.ceil(h / px)
    G = H - (px === 2 ? 24 : 19)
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
    xb = Math.round(W * (px === 2 ? 0.64 : 0.6))
    xe = Math.round(W * (px === 2 ? 0.92 : 0.88))
    page.style.setProperty('--soil', (H - G - 3) * px + 'px')
    plan()
    paint()
    placePile()
    t = Math.min(t, total - 0.1)
    draw()
  }

  const resize = new ResizeObserver(layout)
  return {
    start(initial: Theme) {
      theme = initial
      C = palettes[initial]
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
      C = palettes[next]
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
