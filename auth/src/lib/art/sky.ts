import { sprite, type Colors, type Ctx, type Theme } from './palette.ts'

// Everything up here is placed by its centre.
const centred = (
  q: Ctx,
  rows: readonly string[],
  x: number,
  y: number,
  keys: Readonly<Record<string, string>>,
) => sprite(q, rows, Math.round(x) - (rows[0]!.length >> 1), Math.round(y) - (rows.length >> 1), keys)

// ---------- distant birds ----------
// Heading right, near wing longer: d is the bird, l its tips, thinned by the air between.
const FLAPS = [
  [
    ['........', 'l.....l.', '.d...d..', '.dd.dd..', '...dddd.', '........', '........'],
    ['........', '........', 'll...ll.', '..ddd...', '...dddd.', '........', '........'],
    ['........', '........', '........', 'ldd..ddl', '..ddddd.', '........', '........'],
    ['........', '........', '........', '..ddd...', '.dddddd.', 'l.....l.', '........'],
    ['........', '........', '........', '.dd.dd..', '..ddddd.', '........', '........'],
  ],
  [
    [
      'l............',
      '.l.......l...',
      '.dd.....dl...',
      '..dd...dd....',
      '...dd.dd.....',
      '....dddddd...',
      '.....dd......',
      '.............',
      '.............',
    ],
    [
      '.............',
      '.............',
      'lll......ll..',
      '..ddd..ddd...',
      '....dddd.....',
      '....dddddd...',
      '.....dd......',
      '.............',
      '.............',
    ],
    [
      '.............',
      '.............',
      '.............',
      '.............',
      'llddd..dddll.',
      '...ddddddd...',
      '.....dd......',
      '.............',
      '.............',
    ],
    [
      '.............',
      '.............',
      '.............',
      '.............',
      '...ddddd.....',
      '..dddddddd...',
      '.dd......dd..',
      'l..........l.',
      '.............',
    ],
    [
      '.............',
      '.............',
      '.............',
      '..dd...dd....',
      '.l.dd.dd.l...',
      '....ddddd....',
      '.....dd......',
      '.............',
      '.............',
    ],
  ],
] as const
const GLIDES = [
  [
    ['........', '........', '........', '.dd.dd..', 'l..ddddl', '........', '........'],
    ['........', '........', '........', 'ldd..dl.', '...dddd.', '........', '........'],
  ],
  [
    [
      '.............',
      '.............',
      '.............',
      '..ddd..ddd...',
      '.d..dddd..d..',
      'l...ddddd..l.',
      '.....dd......',
      '.............',
      '.............',
    ],
    [
      '.............',
      '.............',
      '.............',
      '.ddd....ddd..',
      'l..dd.dd...l.',
      '....ddddd....',
      '.....dd......',
      '.............',
      '.............',
    ],
  ],
] as const

/** One distant bird heading right: four wingbeats, then a glide. Offset the clock for each bird. */
export function drawFlock(q: Ctx, C: Colors, x: number, y: number, size: 0 | 1, clock: number): void {
  const flaps = FLAPS[size],
    beat = size ? 0.085 : 0.07,
    flying = beat * flaps.length * 4,
    time = clock % (flying + 1.8),
    gliding = time - flying,
    rows =
      gliding < 0 ? flaps[Math.floor(time / beat) % flaps.length]! : GLIDES[size][gliding % 1.2 < 0.6 ? 0 : 1]
  centred(q, rows, x, y, { d: C.iron[3], l: C.iron[4] })
}

// ---------- sun ----------
// It melts into its glow on the lit side and keeps a warm edge at the lower right.
const SUN = [
  '.........bbbbbbb.........',
  '.......bbbbbbbbbbb.......',
  '.....bbbbbaaaaabbbbb.....',
  '....bbbbaaaaaaaaabbbb....',
  '...bbbbaaaaaaaaaaabbbb...',
  '..bbbbaaaaaaaaaaaaabbbb..',
  '..bbbaaaaaaaaaaaaaaabbb..',
  '.bbbbaaaaaaaaaaaaaaabbbc.',
  '.bbbaaaaaaaaaaaaaaaaabbc.',
  'bbbbaaaaaaaaaaaaaaaaabbbc',
  'bbbaaaaaaaaaaaaaaaaaabbcc',
  'bbbaaaaaaaaaaaaaaaaaabbcc',
  'bbbaaaaaaaaaaaaaaaaaabbcc',
  'bbbaaaaaaaaaaaaaaaaaabbcd',
  'bbbbaaaaaaaaaaaaaaaabbccd',
  'bbbbaaaaaaaaaaaaaaaabbccd',
  '.bbbbaaaaaaaaaaaaaabbccd.',
  '.bbbbbaaaaaaaaaaaabbbccd.',
  '..bbbbbaaaaaaaaaabbbccd..',
  '..bbbbbbbaaaaaabbbbcccd..',
  '...cbbbbbbbbbbbbbbcccd...',
  '....cccbbbbbbbbbccccd....',
  '.....ccccccccccccddd.....',
  '.......cccccccdddd.......',
  '.........ddddddd.........',
]
/**
 * Rings of light around it: how much of the sky each covers, and its half-widths from the middle row outward.
 * Halves, quarters and eighths keep the dither to clean, even dots.
 */
const RINGS = [
  [1 / 8, [24, 24, 24, 24, 24, 24, 23, 23, 23, 22, 22, 22, 21, 20, 20, 19, 18, 17, 16, 15, 14, 12, 11, 8, 5]],
  [1 / 4, [21, 21, 21, 21, 21, 20, 20, 20, 19, 19, 18, 18, 17, 16, 16, 15, 14, 12, 11, 9, 7, 4]],
  [1 / 2, [17, 17, 17, 17, 17, 17, 16, 16, 16, 15, 14, 14, 13, 12, 11, 9, 8, 5]],
  [1, [14, 14, 14, 14, 14, 13, 13, 12, 12, 11, 10, 9, 8, 6, 4]],
] as const
// The sky's own dither, so the glow and the gradient share one grid.
const DITHER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

export function drawSun(q: Ctx, C: Colors, x: number, y: number): void {
  x = Math.round(x)
  y = Math.round(y)
  q.fillStyle = C.sky[4]
  for (const [cover, widths] of RINGS)
    for (let j = 1 - widths.length; j < widths.length; j++) {
      const half = widths[Math.abs(j)]!
      for (let i = -half; i <= half; i++)
        if (cover > DITHER[((y + j) & 3) * 4 + ((x + i) & 3)]!) q.fillRect(x + i, y + j, 1, 1)
    }
  centred(q, SUN, x, y, { a: C.lamp[4], b: C.lamp[3], c: C.gold[4], d: C.gold[3] })
}

// ---------- moon ----------
// Bright along the limb, dimmer toward the dark, where the last pixels take the night's own violet.
const MOON = [
  '...........ab.............',
  '.........aab..............',
  '.......aabc...............',
  '......aabc................',
  '.....aabc.................',
  '....aabc..................',
  '...aabbd..................',
  '..aabbc...................',
  '..aabcd...................',
  '.aabccd...................',
  '.aabbcd...................',
  'aaabbbc...................',
  'aaabbbcd..................',
  'aaabcbbc..................',
  'aaabbbbcd.................',
  'aaabbbbbcd................',
  'aaaabbbbbcd...............',
  '.aaabbccbbcd..............',
  '.aaabccccbbcd............a',
  '..aaabcccbbbccd.........ab',
  '..aaaabbbbbbbbccdd...ddcb.',
  '...aaabbbbbbbbbbccccccbba.',
  '....aaaabbbccbbbbbbbbbba..',
  '.....aaaabbbcbbbbcbbbaa...',
  '......aaaaaabbbbbbbaaa....',
  '........aaaaaaaaaaaa......',
  '..........aaaaaaa.........',
]

export function drawMoon(q: Ctx, C: Colors, x: number, y: number): void {
  centred(q, MOON, x, y, { a: C.lamp[4], b: C.gold[4], c: C.gold[3], d: C.cream[1] })
}

// ---------- stars ----------
// Each kind dim to bright: a is the heart, then b, c and d fade outward.
const STARS = [
  [['d'], ['c'], ['b'], ['a']],
  [
    ['...', '.c.', '...'],
    ['.d.', 'dbd', '.d.'],
    ['.c.', 'cac', '.c.'],
    ['.b.', 'bab', '.b.'],
  ],
  [
    ['.......', '.......', '...d...', '..dbd..', '...d...', '.......', '.......'],
    ['.......', '...d...', '...c...', '.dcacd.', '...c...', '...d...', '.......'],
    ['.......', '...c...', '...b...', '.cbabc.', '...b...', '...c...', '.......'],
    ['...d...', '...c...', '..dbd..', 'dcbabcd', '..dbd..', '...c...', '...d...'],
  ],
] as const

export function drawStar(q: Ctx, C: Colors, x: number, y: number, kind: 0 | 1 | 2, glow: number): void {
  const step = Math.max(0, Math.min(3, Math.floor(glow * 4)))
  centred(q, STARS[kind][step]!, x, y, { a: C.lamp[4], b: C.cream[3], c: C.cream[1], d: C.cream[0] })
}

// ---------- clouds ----------
// a catches the light, b is the body, c the shade that melts into the sky below.
const CLOUDS = [
  [
    '.............aaaaaa.....................',
    '..........aaaabbbbbaa...................',
    '.........aaabbbbbbbbba..................',
    '........aabbbbbbbbbbbbb.................',
    '........abbbbbbbbbbbbbbb..aaaa..........',
    '.......abbbbbbbbbbbbbbbbcaaabbbaa.......',
    '...aaaaabbbbbbbbbbbbbbbbcabbbbbbbb......',
    '..aabbbbabbbbbbbbbbbbbbccbbbbbbbbbba....',
    '.aabbbbbbbbbbbbbbbbbbbcccbbbbbbbbbbbaa..',
    '.abbbbbbbbcbbbbbbbbbccccccbbbbbbbccbbbb.',
    'bbbbbbbcccccbbbbbccccccccccbbbccccccbbb.',
    '.bbccccccccccccccccccccccccccccccccccc..',
    '...cccccccc..cccccccccccccc...cccccc....',
    '...............ccccccc..................',
  ],
  [
    '..............................aaaaaaa.....................',
    '...........................aaaabbbbbbaa...................',
    '.........................aaabbbbbbbbbbba..................',
    '........................aabbbbbbbbbbbbbbb.................',
    '.......................aabbbbbbbbbbbbbbbbb................',
    '.......................abbbbbbbbbbbbbbbbbbb..aaaa.........',
    '................aaaaa.abbbbbbbbbbbbbbbbbbbbcaaabbbaa......',
    '..............aaabbbbbabbbbbbbbbbbbbbbbbbbccabbbbbbbb.....',
    '.............aabbbbbbbbbbbbbbbbbbbbbbbbbbbccbbbbbbbbbb....',
    '............aabbbbbbbbbbbbbbbbbbbbbbbbbbbcccbbbbbbbbbbb...',
    '............abbbbbbbbbbbbbbbbbbbbbbbbbbbccccbbbbbbbbbbb...',
    '.....aaaaa..bbbbbbbbbbbbbaaaaabbbbbbbbcccccbbbbbbbbbbbcc..',
    '...aaabbbbbabbbbbbbbbbbaaabbbbbbbbbbbccccccbbbbbbbbbbccc..',
    '..aabbbbbbbbbbbbbbbbbccabbbbbbbbbbbbbbccccccbbbbbbbbccccc.',
    '.aabbbbbbbbbbbbcbbbbcccbbbbbbbbbbbbbbbccccccccbbbbcccccccc',
    '.bbbbbbbbbbbccccccccccccbbbbbbbbbbbbcccccccccccccccccccc..',
    'bbbbbbbccccccccccccccccccccbbbbbbccccccccccccccccccccccc..',
    '.bbcccccccccccccccccccccccccccccccccccccccccccccccccc.....',
    '....ccccccccc...cccccccccccccccccccccccccc..ccccccc.......',
    '.....................cccccccccccccc.......................',
  ],
  [
    '.................aaaaaaa.........................................................',
    '..............aaaabbbbbbaa.......................................................',
    '.............aaabbbbbbbbbbb....aaaaa.............................................',
    '............aabbbbbbbbbbbbbb.aaabbbbaaa..........................................',
    '......aaaa..abbbbbbbbbbbbbbbcaabbbbbbbbb.........................................',
    '....aaabbbbabbbbbbbbbbbbbbbbcabbbbbbbbbbb....aaaaa...............................',
    '...aabbbbbbbbbbbbbbbbbbbbbbccbbbbbbbbbbbbb.aaabbbbaaa............................',
    '..aabbbbbbbbbbbbbbbbbbbbbbcccbbbbbbbbbbbbcaabbbbbbbbbba....aaaa..................',
    '..bbbbbbbbbbbcbbbbbbbbbbcccccbbbbbbbbbbbccbbbbbbbbbbbbbaaaaabbbbaaaa.............',
    '.bbbbbbbbbcccccbbbbbbbccccccccbbbbbbbbccccbbbbbbbbbccbbbbbbbbbbbbbbbbbaaaaa......',
    '.bbbbcccccccccccccccccccccccccccbbbcccccccccbbbbcccccccbbbbbbccbbbbbbbbbbbbbbaa..',
    '...cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccbbbbccbbbbbbbb.',
    '......ccccccccccccc..cccccccccccccccccccc...cccccccccccccccccccccccccccccc.......',
    '....................................ccccccccccccc.........ccccccc................',
  ],
] as const

/** Small puff, leaning tower, trailing bank. Pale by day and dim at night, so words stay readable over them. */
export function drawCloud(q: Ctx, C: Colors, x: number, y: number, kind: 0 | 1 | 2, theme: Theme): void {
  centred(
    q,
    CLOUDS[kind],
    x,
    y,
    theme === 'day' ? { a: C.cream[4], b: C.sky[4], c: C.sky[3] } : { a: C.sky[4], b: C.sky[3], c: C.sky[2] },
  )
}
