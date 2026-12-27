// The cottage at the left edge of the park, cut away so its room shows, and what stands inside.
// Everything is anchored to the left screen edge and the ground line; negative rows are above ground.
import { sprite, type Colors, type Ctx, type Theme } from './palette.ts'

/** The eave's tip is the rightmost pixel. The floor and wall end 4 px before it. */
export const HOUSE_WIDTH = 74
/** From the ground line to the top of the chimney pot. */
export const HOUSE_HEIGHT = 86

type Rows = readonly string[]
type Keys = Readonly<Record<string, string>>
/** In every sprite, digits are the steps of its main material, dark to light. */
const steps = (r: Colors[keyof Colors]) => ({ 0: r[0], 1: r[1], 2: r[2], 3: r[3], 4: r[4] })

/** The palette has no pale wall or light wood, so mix them from its ramps. */
const mix = (a: string, b: string, k: number) => {
  const part = (i: number) => {
    const from = parseInt(a.slice(i, i + 2), 16)
    return Math.round(from + (parseInt(b.slice(i, i + 2), 16) - from) * k)
      .toString(16)
      .padStart(2, '0')
  }
  return '#' + part(1) + part(3) + part(5)
}
const pine = ({ trim, gold }: Colors): Keys => ({
  0: mix(trim[0], gold[0], 0.25),
  1: mix(trim[1], gold[1], 0.25),
  2: mix(trim[2], gold[2], 0.25),
  3: mix(trim[3], gold[3], 0.25),
})

// ---------- outside ----------
/** Ridge caps, four courses of shingles, and hip caps down the right edge. The chimney shades the tiles beside it. */
const ROOF: Rows = [
  '.....33.....33...................33......33......33.......................',
  '3333333133333313333333333222233333313333333133333331333330................',
  '3333322133332213333333333111133332213333322133333221333320................',
  '2211112222111112211111111111111111111122221111111211112210................',
  '22221332222212222221222222211111222122222222122222222133210...............',
  '22221333222212222221222222211111222133222222122222222133210...............',
  '22221333332213222221322222211111222133322222132222222133310...............',
  '333111333331113333111333321111113311333332221133333311133320..............',
  '111112111122221111112111111111111112133333312111111111111110..............',
  '222222221332222212222221111112212222111111112221222222133210..............',
  '2222222213332222122222211111122122222221222222212222222133210.............',
  '2222222213333322132222211111222132222221322222213222222133310.............',
  '32222222113333311133331111113311133333111333331113332211133320............',
  '13333331221111222211111221111111211111111111111121111111111110............',
  '111111112222122222221222222122222221222222212222222122222133210...........',
  '222212222222133222221222222122222221222222212222222122222133210...........',
  '2222132222221333222213222221322222213222222122222221222222133310..........',
  '33211133333113333323113333111333321113332211322222211222221133320.........',
  '112221111111113333311211111111111111111111111333331111111111111110........',
  '3222222212222111111122221222222122222221222211111112222122222133210.......',
  '332222221222222212222222122222212222222122222221222222212222213333210.....',
  '333322221322222213222222132222213222222132222221322222212222221333332110..',
  '33333331113333311133333111333311133322111333331113322211122221113333333210',
  '0000000000000000000000000000000000000000000000000000000000000000000000000.',
]
const FASCIA: Rows = [
  '222222222222222222222222222222222222222222222222222222222222222222221',
  '111111111111111111111111111111111111111111111111111111111111111111110',
]
const BRACKET: Rows = ['221', '21.', '21.', '1..']
/** Clay pot, stone cap, a shaft of rough blocks, and the lead where it meets the tiles. */
const CHIMNEY: Rows = [
  '....qqqqrs....',
  '.....rrrs.....',
  '.....qqrs.....',
  '.333333333321.',
  '33333332222110',
  '..1111111111..',
  '..4333233221..',
  '..3333232221..',
  '..3332222211..',
  '..2222221111..',
  '..3233332221..',
  '..3233322211..',
  '..2233222211..',
  '..2222221111..',
  '..3333233221..',
  '..3333232221..',
  '..3322222211..',
  '.222222222211.',
  '.111111111111.',
]
/** The stones the floor rests on, sunk in the earth. */
const FOOTING: Rows = [
  '2233332222133333332222123322222133333322222213333222221233332222221331',
  '2222222222122222222222122222222122222222222212222222221222222222221221',
  '2222222221122222222211122222221122222222222112222222111222222222111220',
  '1111111111.11111111111111111111111111111111..111111111111111111111111.',
]

// ---------- the room ----------
const ROOM_WIDTH = 65
/** Feet and furniture stand on its third row. */
const FLOOR: Rows = [
  '2222222222222222222222222222222222222222222222222222222222222222222221',
  '3333333333333333333333333333333333333333333333333333333333333333333331',
  '2222222222222222222222222222222222222222222222222222222222222222222221',
  '3333333333333333333332333333333333333333333333323333333333333333333331',
  '3333333333333333333332333333333333333333333333323333333333333333333331',
  '1111111111111111111111111111111111111111111111111111111111111111111110',
  '0000000000000000000000000000000000000000000000000000000000000000000000',
]
/** The cut end of the wall above the doorway, then the head and post of the door frame. */
const WALL_END: Rows = ['.11110.', '.22221.', '.22221.', '.22221.', '.22221.', '.11110.']
const FRAME: Rows = ['3222221', '1111110', '.1110..']
const POST: Rows = ['.3221..']
/** It hangs over the desk, out of his way when he sits, stands and walks out. */
const LAMP: Rows = [
  '.....33322.',
  '.....33322.',
  '....3333222',
  '....3333222',
  '....1111111',
  'ab.....a...',
  'abbb...a...',
  'ab.bbbbb...',
  'ab.........',
]

/**
 * The house and its bare room. The wall is a quiet backdrop, paler than his outline: lilac by day,
 * lamplit tan by night, with stripes you have to look for.
 */
export function drawHouse(q: Ctx, C: Colors, ground: number, theme: Theme): void {
  const night = theme === 'night',
    trim = steps(C.trim),
    wood = steps(C.wood),
    wall = (k: number) => (night ? mix(C.gold[2], C.trim[2], 0.55 - k * 0.3) : mix(C.cream[4], C.wallpaper[4], k)),
    fill = (color: string, y: number, height: number) => {
      q.fillStyle = color
      q.fillRect(0, ground + y, ROOM_WIDTH, height)
    }
  fill(wall(0.5), -54, 54)
  q.fillStyle = wall(night ? 0.72 : 0.545)
  for (let x = 4; x < ROOM_WIDTH; x += 8) q.fillRect(x, ground - 54, 3, 54)
  // A beam under the roof with its shade below, and a skirting no brighter than his shoes
  const shade = wall(night ? 1 : 0.72)
  fill(C.wood[1], -54, 1)
  fill(C.wood[2], -53, 1)
  fill(shade, -52, 1)
  fill(shade, -7, 3)
  fill(C.trim[1], -4, 1)
  sprite(q, LAMP, 6, ground - 51, { ...steps(C.lamp), a: C.trim[0], b: C.trim[1] })

  sprite(
    q,
    FLOOR,
    0,
    ground - 3,
    night ? { 0: C.wood[1], 1: C.trim[0], 2: mix(C.trim[1], C.trim[0], 0.35), 3: C.trim[1] } : wood,
  )
  sprite(q, FOOTING, 0, ground + 4, steps(C.iron))
  sprite(q, WALL_END, 64, ground - 54, trim)
  sprite(q, FRAME, 64, ground - 48, wood)
  for (let y = -45; y < -3; y++) sprite(q, POST, 64, ground + y, wood)

  sprite(q, ROOF, 0, ground - 80, steps(C.roof))
  sprite(q, FASCIA, 0, ground - 56, trim)
  sprite(q, BRACKET, 69, ground - 56, wood)
  sprite(q, CHIMNEY, 13, ground - 86, {
    ...steps(C.iron),
    p: C.roof[4],
    q: C.roof[3],
    r: C.roof[2],
    s: C.roof[1],
  })
}

// ---------- furniture ----------
/** Two plain drawers and one leg, set back so his shins have the wall to themselves. The top is the first row. */
const DESK: Rows = [
  '33333333333333333333333333333332',
  '22222222222222222222222222222221',
  '11111111111111111111111111111110',
  '.133333333321.........21........',
  '.122222222221.........21........',
  '.122200222221.........21........',
  '.122222222221.........21........',
  '.111111111111.........21........',
  '.133333333321.........21........',
  '.122222222221.........21........',
  '.122200222221.........21........',
  '.122222222221.........21........',
  '.000000000000.........00........',
]
const KEYBOARD: Rows = ['1111111111']
const MUG: Rows = ['4443..', '33322.', '3332.2', '23212.']

/** The desk, its top at `ground - 13`, with a keyboard and a mug. The monitor is drawn by `drawScreen`. */
export function drawDesk(q: Ctx, C: Colors, ground: number): void {
  sprite(q, DESK, 2, ground - 13, pine(C))
  sprite(q, KEYBOARD, 22, ground - 14, pine(C))
  sprite(q, MUG, 5, ground - 17, steps(C.coat))
}

const CHAIR: Rows = [
  '.............211.',
  '.............2210',
  '.............2210',
  '............2210.',
  '............2210.',
  '............2210.',
  '............1110.',
  '..............0..',
  '..............0..',
  '.22222222222110..',
  '.21111111111100..',
  '..000000000000...',
  '......10.........',
  '......10.........',
  '......10.........',
  '......10.........',
  '......10.........',
  '.....1100........',
  '...11110000......',
  '...00.00.00......',
]

/** The chair, its seat at `ground - 11` around x = 45. Its low back is on the right, for someone facing the desk. */
export function drawChair(q: Ctx, C: Colors, ground: number): void {
  sprite(q, CHAIR, 38, ground - 20, pine(C))
}

// ---------- the monitor ----------
export type Screen =
  /** `asked` of its four rows wait for an answer; the rows listed in `answered` have one. `typed` runs 0 to 1. */
  | { kind: 'agent'; asked: number; answered: readonly number[]; typed: number }
  /** `scroll` runs 0 to 1. Of its two passages, the first `fuzzy` are marked and the first `saved` are kept. */
  | { kind: 'document'; scroll: number; fuzzy: number; saved: number }
  /** An empty chat, then his message, what he knows, and what to revisit. */
  | { kind: 'chat'; stage: 0 | 1 | 2 | 3 }

/** Seen a little from its left, so that side shows. The 26 by 19 px picture fills the gap. */
const MONITOR: Rows = [
  '.2222222222222222222222222210',
  ...Array.from({ length: 19 }, () => '20..........................0'),
  '.1111111111111111111111ll110.',
]
const STAND: Rows = ['...2110...', '...2110...', '...2110...', '..221110..', '2211111110']

/** A screen makes its own light, so these are the same day and night. */
const UI = {
  // the agent's window
  K: '#564c7e',
  T: '#6d6298',
  P: '#62588d',
  L: '#8d82b8',
  d: '#8a7eb2',
  t: '#a79ccb',
  v: '#c9bfee',
  m: '#a5dcb2',
  c: '#f7a590',
  s: '#a3cbe8',
  w: '#f3eaf6',
  G: '#fbd27c',
  g: '#fdeab8',
  // the document
  D: '#e6d8c2',
  A: '#fcf5e5',
  a: '#c7b59f',
  i: '#4c3a52',
  x: '#a79aa3',
  // the chat
  W: '#fdf9f3',
  S: '#eee4d8',
  B: '#d9d3ec',
  b: '#5b5080',
  y: '#7b6f86',
  O: '#3c9f7c',
  o: '#e59b36',
  e: '#cfc2b6',
} as const
/** A passage's highlight, and the ink on it. */
const PLAIN = [UI.A, UI.x] as const,
  FUZZY = ['#fbd272', '#80561f'] as const,
  SAVED = ['#93dcc0', '#2c6d5c'] as const

/** What the agent types while it works, one line per row. */
const WORK: Rows = [
  'vvv.sssss.wwwww',
  '..mmmmmm.ddd',
  'cc.wwww.sss.dddd',
  '..vvvv.mmmmmm',
  '..ss.cccc.wwwww.v',
  'vvvv.ww.mmmmmmm',
  '....dddddddd',
]
const QUESTIONS: Rows = ['GGGG.GGG.GGGGG.GG', 'GGG.GGGGG.GG.GG', 'GGGGGG.GG.GGGG.GGG', 'GG.GGGGG.GGGGG']
const TYPED = 'wwwww.www.wwwwww.ww'
const PROMPT: Rows = ['c.', '.c', 'c.']
const TICK: Rows = ['...m', 'm.m.', '.m..']

/** H and J are the two hard passages, h and j the words in them. */
const PAGE: Rows = [
  '...................',
  '...................',
  '.iiiiiii.iiiii.....',
  '.iiiiiii.iiiii.....',
  '...................',
  '.xxxx.xxxxxx.xxxxx.',
  '...................',
  '.xxxxxx.xxx.xxxxx..',
  '...................',
  '.xxx.xxxxx.........',
  '...................',
  '.........HHHHHHHHHH',
  '.xxxx.xx.HhhhhHhhhH',
  'HHHHHHHHHHHHHHHHHHH',
  'HhhhhhhHhhhhH.xxxx.',
  'HHHHHHHHHHHHH......',
  '.xxxxx.xxxx........',
  '...................',
  '...................',
  '.xx.xxxxxx.xxxxxx..',
  '.....JJJJJJJJJJJJJJ',
  '.xxx.JjjjjJjjjJjjjJ',
  'JJJJJJJJJJJJJJJJJJJ',
  'JjjjjjjjJjjjJ.xxx..',
  'JJJJJJJJJJJJJ......',
  '.xxxxxx.xxx........',
  '...................',
]
/** Rows of the page that show at once. */
const VIEW = 17

const SIDEBAR: Rows = ['OO', 'OO', '..', '..', 'ee', '..', 'ee', '..', 'ee']
const INPUT: Rows = ['SSSSSSSSSSSSSSSSOOO', 'SSSSSSSSSSSSSSSSOwO', 'SSSSSSSSSSSSSSSSOOO']
const WELCOME: Rows = [
  '.....OOO.....',
  '.....OOO.....',
  '.....OOO.....',
  '.............',
  '.............',
  'bbbb.bbb.bbbb',
  '.............',
  '..eeeee.eee..',
]
const MESSAGE: Rows = [
  '.BBBBBBBBBBBB.',
  'BBbbbbbbBbbbBB',
  'BBBBBBBBBBBBBB',
  'BBbbbBbbbbBBBB',
  '.BBBBBBBBBBBB.',
]
const KNOWN: Rows = ['...O...............', 'O.O..yyyyyy.yyyyyyy', '.O.................']
const REVISIT: Rows = ['ooo..yyyyy.yyyyyy..', 'ooo................', 'ooo..yyyyyyy.yyy...']
const TYPING: Rows = ['SSSSSSS', 'SeSeSeS', 'SSSSSSS']

const unit = (n: number) => Math.min(1, Math.max(0, n))

/** The monitor on its stand and whatever it shows. Redraw it every frame; `clock` is in seconds. */
export function drawScreen(q: Ctx, C: Colors, ground: number, screen: Screen, clock: number): void {
  const left = 4,
    top = ground - 38,
    fill = (color: string, x: number, y: number, w: number, h: number) => {
      q.fillStyle = color
      q.fillRect(left + x, top + y, w, h)
    },
    put = (rows: Rows, x: number, y: number, keys: Keys = UI) => sprite(q, rows, left + x, top + y, keys),
    blink = clock % 1.1 < 0.6
  const frame = { 0: C.iron[2], 1: C.iron[3], 2: C.iron[4] }
  sprite(q, STAND, 11, ground - 18, frame)
  sprite(q, MONITOR, 2, ground - 39, { ...frame, l: UI.m })
  if (screen.kind === 'agent') {
    fill(UI.T, 0, 0, 26, 2)
    fill(UI.K, 0, 2, 26, 13)
    fill(UI.L, 0, 15, 26, 1)
    fill(UI.P, 0, 16, 26, 3)
    put(['c.G.m.....tttttt'], 1, 1)
    for (let i = 0; i < 4; i++) {
      const y = 3 + i * 3
      if (screen.answered.includes(i)) {
        put(TICK, 1, y - 1)
        put([QUESTIONS[i]!], 6, y, { G: UI.m })
      } else if (i < screen.asked) {
        // They wait quietly, and glint now and then.
        fill(clock % 1.6 < 1.2 ? UI.G : UI.g, 1, y, 2, 2)
        put([QUESTIONS[i]!], 6, y)
      } else {
        const lines = clock * 0.5 + i * 0.37,
          line = WORK[(Math.floor(lines) * 2 + i * 3) % WORK.length]!
        fill(lines % 1 < 0.5 ? UI.L : UI.d, 1, y, 2, 2)
        put([line.slice(0, Math.ceil((lines % 1) * 24))], 6, y)
      }
    }
    const typed = Math.round(unit(screen.typed) * TYPED.length)
    put(PROMPT, 1, 16)
    put([TYPED.slice(0, typed)], 4, 17)
    if (blink || (typed > 0 && typed < TYPED.length)) fill(UI.w, typed ? typed + 5 : 4, 16, 1, 3)
  } else if (screen.kind === 'document') {
    const scroll = unit(screen.scroll),
      first = Math.round(scroll * (PAGE.length - VIEW)),
      passage = (i: number) => (i < screen.saved ? SAVED : i < screen.fuzzy ? FUZZY : PLAIN),
      [H, h] = passage(0),
      [J, j] = passage(1)
    fill(UI.D, 0, 0, 26, 2)
    fill(UI.S, 0, 2, 26, VIEW)
    fill(UI.A, 2, 2, 21, VIEW)
    fill(UI.a, 1, 1, 6, 1)
    fill(UI.a, 24, 3 + Math.round(scroll * 9), 1, 6)
    put(PAGE.slice(first, first + VIEW), 3, 2, { ...UI, H, h, J, j })
  } else {
    const { stage } = screen
    fill(UI.S, 0, 0, 4, 19)
    fill(UI.W, 4, 0, 22, 19)
    put(SIDEBAR, 1, 1)
    put(INPUT, 5, 15)
    if (blink) fill(UI.b, 7, 16, 1, 1)
    if (stage === 0) put(WELCOME, 9, 3)
    else put(MESSAGE, 11, 1)
    if (stage > 1) put(KNOWN, 5, 6)
    if (stage > 2) put(REVISIT, 5, 11)
    if (stage === 1 || stage === 2) {
      const y = stage === 1 ? 7 : 11
      put(TYPING, 5, y)
      fill(UI.b, 6 + (Math.floor(clock * 4) % 3) * 2, y + 1, 1, 1)
    }
  }
}
