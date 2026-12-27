// The land the park stands on: far hills, the path in its cut of earth, and a bit of fence.
// Patterns are anchored to x = 0 and repeat after 720 pixels, so neighboring pieces meet.
import { sprite, type Colors, type Ctx } from './palette.ts'
import { tones } from './park-props.ts'

type Rows = readonly string[]
const SPAN = 720

// ---------- ground ----------
// Turf behind the path, dark to light. Its last row sits on ground - 1.
const TURF: Rows[] = [
  [
    '..............4.................................',
    '...........3..3.........3.3............3........',
    '.3.......3.33.33.....3.3...3..3......3.33.....3.',
    '.33...3...33.33..3...333...33.3..3...33.3..3.33.',
    '3333.333.3333333.33.33333.33333.333.333333.33333',
    '323323323233232332332323323323323233233233233232',
    '222222222223322222222222233222222222222222332222',
    '221222222222222211222222222221222222211222222222',
  ],
  [
    '................................................',
    '..............................3................3',
    '.........3......3..............3..3.........3.3.',
    '..3..3...33..3.33...3..3...3...33.3..3..3...333.',
    '.333.33.3333.33333.333.33.333.33333.333.33.33333',
    '233232332323323233233232332332332323323323323323',
    '222222222222222233222222222222222223322222222222',
    '222221122222222222222221222222222222222221122222',
  ],
  [
    '...4....................................4.......',
    '....3..3....................3........3..3.......',
    '....33.3.....3.......3....3.33.....3.33.33..3...',
    '3....333..3.33...3...33...33.3..3...33.33...33..',
    '33..33333.33333.333.3333.333333.33.3333333.3333.',
    '332332323323323323233233233232332332332332332332',
    '222223322222222222222322222222222222332222222222',
    '222222222211222222222222222112222222222222122222',
  ],
  [
    '..................................4......4......',
    '.....3.....3...................3..3.......3..3..',
    '..3.3.......3..3..3..........3.33.33......33.3..',
    '..333...3...33.3..33..3...3...33.33...3....3333.',
    '.33333.333.33333.3333.33.333.3333333.333..333333',
    '232332332332332332323323323323323323233232332332',
    '332222222222222222222222332222222222222222222222',
    '222222122222222222212222222222112222222222222122',
  ],
  [
    '..................4.............................',
    '.......3...........3..3....................3....',
    '.....3.33..........33.3.....3.......3.......3..3',
    '.3...33.3..3...3....333..3.33...3...33..3...33.3',
    '333.333333.33.333..33333.33333.333.3333.33.33333',
    '323323233233233233232332332332323323323323323323',
    '222222222222332222222222222222222233222222222222',
    '222122222222222222222112222222222222221222222222',
  ],
]
const TURF_ORDER = '041230421304124'
// The worn path and its crumbling lip. Digits are path, g h are turf creeping in, a b c are soil.
const PATH: Rows[] = [
  [
    'h33334333333gg33333333344333333h33333333',
    '2222223322222222222222222222222222332222',
    '2212222222222222222112222222222222222221',
    '1111bb1111121111111111bb11111bbb11111111',
    'bbccbbbbbccbbbbbbccbbbbbcbbbbbbccbbbbbbb',
  ],
  [
    '333gh33333333333333h333333333344333333gg',
    '2222222222222332222222222222222222222222',
    '2222222112222222222222222222222112222222',
    '11111bbb1111111112111111bb11111111111bb1',
    'bbbbbcbbbbbbccbbbbbbbcbbbbbbbbccbbbbbbbb',
  ],
  [
    '3333333344433333hhg33333333333333h333333',
    '2222222222222222222222222332222222222222',
    '2222222222222211222222222222222222222112',
    '1bb1111111111111111bb11211111111bbb11111',
    'bbbccbbbbbbbbcbbbbbbbbbccbbbbbbbbbcbbbbb',
  ],
]
const PATH_ORDER = '021201021012021020'
// Things in the earth: s t u stone, r root, b c lighter soil, a darker soil.
const PEBBLES = ['.tt.....', 'ssu..t..', '.a..tsu.', '.....a..']
const STONE = ['...ttt...', '.ttsssu..', 'tsssssuu.', 'sssuuuua.', '.uuuuaa..']
const SLAB = ['....tttttt....', '..ttssssssuu..', '.tsssssssuuuu.', '.suusssuuuuua.', '..uuuuuuuaaa..']
const COBBLE = ['.tts..', 'tssuu.', 'suuuua', '.aaaa.']
const FOSSIL = [
  '..tttt..',
  '.tsssss.',
  'tsuuuss.',
  'tsussuss',
  'tsusuuss',
  '.ssssssu',
  '..uuusss',
  '.....uuu',
]
const ROOT = [
  '..rr......',
  '...r......',
  '...rr.....',
  '....r..r..',
  '....rrr...',
  '...rr.....',
  '..rr......',
  '..r.......',
]
const TAPROOT = [
  '.rr......',
  '..rr.....',
  '...rr..r.',
  '....rrr..',
  '....rr...',
  '.....r...',
  '.....rr..',
  '......r..',
]
const CLODS = ['..bbb......', 'bbccbbb....', '...bb...bb.']
const SEAM = ['...aaaaaaa.........', 'aaaaaa..aaaaaaaa...', '..........aaaaaaaaa']
const BURIED: [Rows, number, number][] = [
  [CLODS, 8, 5],
  [ROOT, 34, 4],
  [STONE, 62, 7],
  [SEAM, 84, 10],
  [CLODS, 112, 6],
  [PEBBLES, 131, 8],
  [SLAB, 158, 6],
  [SEAM, 181, 11],
  [CLODS, 204, 5],
  [TAPROOT, 226, 4],
  [COBBLE, 251, 8],
  [SEAM, 262, 11],
  [CLODS, 290, 6],
  [FOSSIL, 317, 5],
  [CLODS, 341, 5],
  [SEAM, 352, 10],
  [PEBBLES, 383, 7],
  [ROOT, 408, 4],
  [CLODS, 431, 7],
  [STONE, 455, 8],
  [SEAM, 474, 10],
  [CLODS, 502, 5],
  [COBBLE, 523, 6],
  [SLAB, 551, 8],
  [CLODS, 580, 5],
  [TAPROOT, 597, 4],
  [SEAM, 618, 10],
  [PEBBLES, 645, 7],
  [CLODS, 668, 6],
  [COBBLE, 691, 8],
]
// Grass that has rooted in the near edge of the path.
const SOD: Rows[] = [
  ['...3.....', '3...3..3.', '.3..3.3..', '..2.2.2.3', '..22222.2', '...12221.'],
  ['.3...', '..3.3', '3.3.3', '.2.2.', '.222.', '..11.'],
  [
    '.....3......',
    '.3...3...3..',
    '..3..2..3..3',
    '3..2.2.2..2.',
    '.2.22222.22.',
    '..22212222..',
    '...11..11...',
  ],
]
// Which clump grows where. Gaps are uneven on purpose.
const SODS: [number, number][] = [
  [0, 26],
  [1, 41],
  [2, 104],
  [1, 153],
  [0, 212],
  [1, 268],
  [2, 337],
  [0, 366],
  [1, 421],
  [2, 498],
  [1, 516],
  [0, 571],
  [1, 634],
  [2, 688],
]
/** Leave the last stretch of earth empty: the page prints its small links there. */
const QUIET = 118

export function drawGround(q: Ctx, C: Colors, from: number, width: number, ground: number, bottom: number) {
  const end = from + width,
    grass = tones(C.grass),
    soil = {
      a: C.soil[0],
      b: C.soil[2],
      c: C.soil[3],
      r: C.bark[1],
      s: C.iron[1],
      t: C.iron[2],
      u: C.soil[0],
    },
    path = { ...soil, ...tones(C.path), g: C.grass[2], h: C.grass[1] }
  // Only the columns that belong to this piece, so two pieces can meet anywhere.
  const put = (rows: Rows, x: number, y: number, keys: Record<string, string>) => {
    const left = Math.max(0, from - x),
      right = Math.min(rows[0]!.length, end - x)
    if (left < right)
      sprite(
        q,
        rows.map((row) => row.slice(left, right)),
        x + left,
        y,
        keys,
      )
  }
  q.fillStyle = C.soil[1]
  q.fillRect(from, ground + 3, width, bottom - ground - 3)
  for (let base = Math.floor(from / SPAN) * SPAN; base < end; base += SPAN) {
    for (const [i, n] of [...TURF_ORDER].entries()) put(TURF[+n]!, base + i * 48, ground - 8, grass)
    for (const [i, n] of [...PATH_ORDER].entries()) put(PATH[+n]!, base + i * 40, ground, path)
    for (const [rows, x, y] of BURIED) if (base + x + 20 < end - QUIET) put(rows, base + x, ground + y, soil)
    for (const [n, x] of SODS) put(SOD[n]!, base + x, ground + 5 - SOD[n]!.length, grass)
  }
}

// ---------- hills ----------
// A ridge is a run of flats: each number is how long the ground stays level before it steps up a pixel,
// or down one when negative. Written by hand so the curves ease in and out.
type Ridge = { start: number; runs: readonly number[] }
const FAR: Ridge = {
  start: 28,
  runs: [
    10, 7, 5, 4, 4, 3, 3, 3, 3, 4, 4, 5, 7, 9, -16, -9, -6, -5, -4, -3, -3, -3, -4, -3, -4, -5, -6, -8, -11,
    18, 11, 8, 6, 5, 4, 4, 3, 3, 2, 3, 2, 3, 3, 3, 4, 4, 5, 6, 8, 11, -20, -12, -8, -6, -5, -4, -3, -4, -3,
    -3, -3, -4, -4, -5, -5, -6, -8, -10, -13, 16, 10, 7, 5, 5, 4, 4, 3, 4, 4, 5, 7, 10, -18, -10, -7, -6, -5,
    -4, -4, -5, -6, -8, -12, 14, 9, 6, 5, 6, 9, -15, -12, -9, -8, -7, -8, -10, -13, -17,
  ],
}
const MID: Ridge = {
  start: 22,
  runs: [
    -14, -9, -7, -6, -7, -10, 20, 12, 9, 7, 5, 5, 4, 4, 4, 5, 6, 8, 11, -22, -13, -9, -7, -6, -5, -4, -4, -5,
    -5, -6, -8, -10, -14, 24, 14, 10, 8, 6, 5, 6, 7, 9, 13, -20, -12, -9, -7, -8, -10, -14, 18, 11, 8, 6, 5,
    4, 4, 3, 4, 4, 5, 7, 9, 13, -18, -14, -10, -8, -7, -7, -8, -10, -13, 16, 12, 14, -9, -6, -6, -8,
  ],
}
const NEAR: Ridge = {
  start: 10,
  runs: [
    14, 12, 11, 13, -24, -16, -12, -10, -9, -11, -15, 30, 18, 13, 10, 9, 11, 16, -26, -17, -12, -10, -12, -17,
    22, 15, 11, 9, 7, 8, 10, 15, -28, -16, -11, -9, -8, -8, -9, -12, -17, 26, 17, 12, 12, 18, -22, 16, -18,
    -16,
  ],
}
// Tiny trees for the ridges: a the crown, b its shaded foot.
const CYPRESS = ['.a..', '.a..', 'aaa.', 'aaa.', 'aaa.', 'aaab', 'aaab', 'aaab', '.bb.']
const SAPLING = ['.a.', '.a.', 'aaa', 'aab', 'aab', '.b.']
const ROUND = ['...aa...', '.aaaaaa.', 'aaaaaaab', 'aaaaaabb', 'aaaabbbb', '.bbbbbb.']
const COPSE = [
  '.....aaa..........',
  '...aaaaaa...aa....',
  '..aaaaaaaa.aaaaa..',
  '.aaaaaaaabaaaaaab.',
  'aaaaaabaabbaaaabbb',
  'aabbabbbbbbabbbbbb',
  '..bbbbbbbbbbbbbb..',
]
type Grove = readonly (readonly [Rows, number])[]
const FAR_TREES: Grove = [
  [ROUND, 121],
  [CYPRESS, 262],
  [SAPLING, 268],
  [CYPRESS, 301],
  [CYPRESS, 306],
  [SAPLING, 312],
  [COPSE, 474],
  [CYPRESS, 612],
]
const MID_TREES: Grove = [
  [COPSE, 134],
  [CYPRESS, 187],
  [CYPRESS, 193],
  [SAPLING, 199],
  [ROUND, 352],
  [COPSE, 392],
  [SAPLING, 528],
  [COPSE, 558],
  [CYPRESS, 673],
]
const NEAR_TREES: Grove = [
  [ROUND, 62],
  [COPSE, 256],
  [ROUND, 276],
  [CYPRESS, 436],
  [COPSE, 446],
  [ROUND, 655],
]

function drawRidge(q: Ctx, { start, runs }: Ridge, width: number, ground: number, fill: string, rim: string) {
  const tops: number[] = []
  let x = 0,
    height = start
  while (x < width)
    for (const run of runs) {
      const length = Math.abs(run),
        seen = Math.max(0, Math.min(length, width - x))
      q.fillStyle = fill
      q.fillRect(x, ground - height, seen, height)
      // Morning and moonlight both come from the left, so only the rising side catches it.
      if (run > 0) {
        q.fillStyle = rim
        q.fillRect(x, ground - height, seen, 1)
      }
      for (let i = 0; i < length; i++) tops.push(ground - height)
      x += length
      height += Math.sign(run)
    }
  return (rows: Rows, at: number, a: string, b: string) => {
    if (at >= width) return
    const top = tops[at + (rows[0]!.length >> 1)]! + 2 - rows.length
    sprite(
      q,
      rows.map((row) => row.slice(0, width - at)),
      at,
      top,
      { a, b },
    )
  }
}

export function drawHills(q: Ctx, C: Colors, width: number, ground: number) {
  const [, h1, h2, h3, h4] = C.hills
  const ridge = (shape: Ridge, trees: Grove, fill: string, rim: string, crown: string, foot: string) => {
    const plant = drawRidge(q, shape, width, ground, fill, rim)
    for (let base = 0; base < width; base += SPAN)
      for (const [rows, x] of trees) plant(rows, base + x, crown, foot)
  }
  ridge(FAR, FAR_TREES, h4, h4, h3, h3)
  ridge(MID, MID_TREES, h3, h4, h2, h2)
  ridge(NEAR, NEAR_TREES, h2, h3, h1, h1)
}

// ---------- fence ----------
// Split rails. Digits are wood, f to j the grass at the posts.
const FENCE: Rows = [
  '.....43.............................4.....',
  '....4332............3..............432....',
  '....4321...........432............4332....',
  '....4321...........4332...........4321....',
  '.4443321333........4321.......3444332133..',
  '33223201333444433334301443333333223201333.',
  '.11143212222223322232212222222211143212221',
  '....4321.1111111111332111111111...432111..',
  '....4321...........4321...........4321....',
  '....3321...........4321...........3321....',
  '....3221..34444433343213444433....3221....',
  '.4444301333322222223201333333344444301333.',
  '33224321221111111113321122222222223321221.',
  '.11i332111.........4321...111111113321i1..',
  '....i221.i.........i321...........3i2i....',
  '....hi10i........gghi10........gg.32hh....',
  '...hhh1hhg.....ggghhhh0.....gggggg2hhh....',
]
/** x is the middle of one section. Sections 30 apart share a post and run on as one fence. */
export function drawFence(q: Ctx, C: Colors, x: number, ground: number) {
  sprite(q, FENCE, x - 21, ground - FENCE.length, { ...tones(C.wood), ...tones(C.grass, 'fghij') })
}
