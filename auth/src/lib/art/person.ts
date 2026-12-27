import { sprite, type Colors, type Ctx, type Point } from './palette.ts'

export interface PersonPose {
  action: 'stand' | 'walk' | 'sit' | 'rise'
  dir: 1 | -1
  phase: number
  transition: number
  phone: number
  typing: boolean
  talking: boolean
  happy: boolean
  lookUp: boolean
  recording: boolean
}
/** Art px he covers in one full two-step cycle. A planted foot moves back an eighth of it each frame. */
export const STRIDE = 32

/** Hand-placed rows, and where their top left pixel sits: x from the body's centre, y from the ground. */
type Part = readonly [x: number, y: number, rows: readonly string[]]

// Each material's letters run dark to light. The far arm and leg are the same drawings, one step darker.
const INKS = [
  ['skin', 'abcde'],
  ['hair', 'hijkl'],
  ['coat', 'ABCDE'],
  ['trousers', 'pqrst'],
  ['shoe', 'PQRST'],
  ['cream', 'vwxyz'],
  ['rose', 'mnuoO'],
  ['iron', 'FGHIJ'],
  ['lamp', 'VWXYZ'],
] as const
const inks = (C: Colors, shade = 0) =>
  Object.fromEntries(
    INKS.flatMap(([name, letters]) =>
      [...letters].map((letter, i) => [letter, C[name][Math.max(0, i - shade)]!] as const),
    ),
  )

// ---------- head ----------
// Eye, cheek and mouth go on top, and so do the loose locks, so they can bounce.
const HEAD: Part = [
  -7,
  -44,
  [
    '.......jjjhh....',
    '.....ijkkkjjhh..',
    '..iijjkkkkjjjjh.',
    '.ijkjijkjjjkkjhh',
    '.jkjjijjjjjjkkih',
    'ijjjiijjjiijjjih',
    'ijjiijkjihhijjih',
    'hjiiijkjihddiih.',
    'hiiiijjjihddddh.',
    '.hiiijihddddddb.',
    '.hiiihddcdddddb.',
    '..hiihdbcddddddb',
    '..hihhcdcdddddb.',
    '.....hbccddddbb.',
    '.......bcdddb...',
    '........bbbbb...',
  ],
]
const HEAD_UP: Part = [
  -7,
  -44,
  [
    '.....ijjjhh.....',
    '....ijkkkjjhh...',
    '..jijkkkkjjkjh..',
    '.ijkjjkkjjjkkjh.',
    '.jkjiijjjjjjkhh.',
    'ijkjiijjiijhhdb.',
    'ijjiijkjihhdddb.',
    'ijjiijkjhddddddb',
    'hjiiijjihddddddb',
    'hiiiijihddddddb.',
    'hiiiihddcddddda.',
    '.hiiihdbcddddb..',
    '.hiihhcdccddddb.',
    '..hih.bbccdddb..',
    '...h....bccbb...',
    '........bbc.....',
  ],
]
// Cowlick and nape: at rest, lifted as he drops, pressed down as he rises, and thrown back when he looks up.
const LOCKS: readonly (readonly Part[])[] = [
  [
    [-3, -44, ['i.', 'ji']],
    [-4, -31, ['h']],
  ],
  [
    [-4, -45, ['i..', 'ij.', '.ji']],
    [-6, -32, ['h..', '.hh']],
  ],
  [
    [-4, -43, ['iji']],
    [-4, -31, ['h', 'h']],
  ],
  [[-5, -44, ['i..', 'iji']]],
]
// Every feature comes twice: for the level head, then for the head tilted up.
const EYES = {
  open: [
    [4, -35, ['hh', 'hh', 'hi']],
    [4, -37, ['hh', 'hh', 'hi']],
  ],
  shut: [
    [4, -35, ['dd', 'cc', 'hh']],
    [4, -37, ['dd', 'cc', 'hh']],
  ],
  down: [
    [4, -35, ['cc', 'hh', 'hh']],
    [4, -37, ['cc', 'hh', 'hh']],
  ],
  smile: [
    [3, -34, ['.hhb', 'h...']],
    [3, -36, ['.hhb', 'h...']],
  ],
} as const satisfies Record<string, readonly Part[]>
const BLUSH: readonly Part[] = [
  [2, -31, ['oo']],
  [2, -34, ['oo']],
]
const GLOW: readonly Part[] = [
  [1, -32, ['oo']],
  [1, -35, ['oo']],
]
// Closed, just open, wide, round, smiling.
const MOUTHS: readonly (readonly Part[])[] = [
  [
    [6, -31, ['a']],
    [6, -34, ['.a']],
  ],
  [
    [5, -31, ['ma']],
    [5, -33, ['ma']],
  ],
  [
    [5, -31, ['mmb', 'nb.']],
    [5, -33, ['mm.', 'nm.']],
  ],
  [
    [6, -31, ['m']],
    [6, -33, ['m']],
  ],
  [
    [4, -32, ['c..', '.aa']],
    [5, -34, ['c.a', '.a.']],
  ],
]
const TALK = [1, 2, 0, 2, 3, 1, 2, 0, 3, 1]

// ---------- body ----------
const CHEST = [
  '....DEE......',
  '...CEEDDbb...',
  '..BDBDEEDcD..',
  '.BDDDBBDEyEB.',
  '.CDDDDCBDyDB.',
  'BDDDCCCCBxBCA',
  'BDDCCCCCCBCCA',
]
// The hem lags a frame behind his step: bunched as he lands, at rest, stretched as he rises.
const TORSOS: readonly Part[] = [
  [
    -6,
    -30,
    [
      ...CHEST,
      'BDCCCCCCCBCBA',
      'BCCCCCCAAAABA',
      'BCCCCCCDDDCBA',
      'BBCCCBBCCCBA.',
      'BCDCDCCBCBCA.',
      '.ABABABABABA.',
    ],
  ],
  [
    -6,
    -30,
    [
      ...CHEST,
      'BDCCCCCCCBCCA',
      'BDCCCCCCCBCBA',
      'BCCCCCCAAAABA',
      'BCCCCCCDDDCBA',
      '.BBCCBBCCCBA.',
      '.BCDCDCCBCBA.',
      '..ABABABABA..',
    ],
  ],
  [
    -6,
    -30,
    [
      ...CHEST,
      'BDCCCCCCCBCCA',
      'BDCCCCCCCBCBA',
      'BDCCCCCCCBCBA',
      'BCCCCCCAAAABA',
      'BCCCCCCDDDCBA',
      '.BCCCCBBCCBA.',
      '.BBCDCDCBCBA.',
      '..ABABABABA..',
    ],
  ],
]
const STAND: Part = [
  -5,
  -16,
  [
    '.pqqqqppppp..',
    '.qrrrqpqqqp..',
    '.qsrrqpqqqp..',
    '.qsrrqpqrqp..',
    '.qsrrqpqrqp..',
    '.qrsrqpqrqp..',
    '.qrsrqpqqqp..',
    '..rsrqp.qqp..',
    '..rsrqp.qqp..',
    '..rsrqp.qqp..',
    '..rsrqp.qqp..',
    '.sttsrqqrrq..',
    '.QSTSR.RRQ...',
    'QSTTSSQ.RSRQ.',
    'QSSSTTSQRSSQ.',
    'PQQQQQQPQQQQ.',
  ],
]
// One leg through a whole cycle: heel strike, down, passing, up, toe off, lift, swing, reach.
// While it bears weight, each drawing sets the shoe 4 px further back.
const LEGS: readonly Part[] = [
  [
    -3,
    -18,
    [
      'qrrrqp..........',
      '.qrrrqp.........',
      '.qssrrqp........',
      '..qssrrqp.......',
      '...qssrrqp......',
      '...qrssrrp......',
      '....qrssrqp.....',
      '.....qrssrp.....',
      '.....qrssrqp....',
      '......qrssrp....',
      '.......qrsrqp...',
      '.......rssrqp...',
      '.......sttsrq.R.',
      '........sttrRSTR',
      '........QSTTTSSQ',
      '........QSSTSSQ.',
      '........QSSQQQ..',
      '........PQQ.....',
    ],
  ],
  [
    -3,
    -18,
    [
      'qrrrqp......',
      '.qrrrqp.....',
      '.qssrqp.....',
      '..qssrqp....',
      '..qsssrqp...',
      '...qssrqp...',
      '...qrssrqp..',
      '....qssrqp..',
      '....qrssqp..',
      '....qrsrqp..',
      '....rssrqp..',
      '....rssrq...',
      '....rsrqp...',
      '....sttsrq..',
      '.....QSTSR..',
      '....QSTTSSQ.',
      '....QSSSTTSQ',
      '....PQQQQQQQ',
    ],
  ],
  [
    -3,
    -18,
    [
      'qrrrqp..',
      'qrrrqp..',
      'qsrrqp..',
      'qsrrqp..',
      'qssrqp..',
      'qssrqp..',
      '.rsrqp..',
      '.rsrqp..',
      '.rsrqp..',
      '.rsrqp..',
      '.rsrqp..',
      '.rsrqp..',
      '.rsrqp..',
      'sttsrq..',
      '.QSTSR..',
      'QSTTSSQ.',
      'QSSSTTSQ',
      'PQQQQQQQ',
    ],
  ],
  [
    -7,
    -18,
    [
      '....qrrrqp',
      '....qsrrqp',
      '....qsrrqp',
      '...qrsrrqp',
      '...qssrqp.',
      '...qsrrqp.',
      '..qrsrrqp.',
      '..qssrqp..',
      '..qsrrqp..',
      '..rsrqp...',
      '.rssrqp...',
      '.rsrqp....',
      '.rsrqp....',
      'sttsrq....',
      '.QSTSR....',
      'QSTTSSQ...',
      'QSSSTTSQ..',
      'PQQQQQQQ..',
    ],
  ],
  [
    -12,
    -18,
    [
      '.........qrrrqp',
      '.........qsrrqp',
      '.........qsrrqp',
      '........qrsrrqp',
      '........qssrrp.',
      '........qssrqp.',
      '.......qrssrqp.',
      '......qrssrrqp.',
      '.....qrssrrqp..',
      '...qrssrrqp....',
      '..stssrqqp.....',
      '.Qsttsrqp......',
      'QSSsttqp.......',
      'QSSTsq.........',
      'PQSSTTS........',
      '..PQSSTR.......',
      '....PQSTR......',
      '......PQQ......',
    ],
  ],
  [
    -12,
    -18,
    [
      '.........qrrrqp..',
      '.........qsrrqp..',
      '.........qsrrqp..',
      '.........qssrrqp.',
      '..........qssrqp.',
      '..........qssrqp.',
      '.........qrssrrp.',
      '.......qqrsssrrqp',
      '.....qqrrssrrrqp.',
      '...strrsssrrqqp..',
      '..Qsttsrrrqqpp...',
      '.QSSstsrqpp......',
      '.QSSTtsp.........',
      '.PQSSTT..........',
      '..PQSSTR.........',
      '....PQSTR........',
      '......PQQ........',
    ],
  ],
  [
    -4,
    -18,
    [
      '.qrrrqp.....',
      '.qsrrrqp....',
      '..qssrrqp...',
      '...qssrrqp..',
      '....qssrrqp.',
      '.....qssrrp.',
      '.....qrssrqp',
      '.....qrssrqp',
      '....qrssrqp.',
      '...qrssrqp..',
      '..sttsrqp...',
      '..Qsttsq....',
      '.QSTSSR.....',
      '.QSSTTSSQ...',
      '.PQSSSTTSQ..',
      '...PQQQQQQ..',
    ],
  ],
  [
    -3,
    -18,
    [
      'qrrrqp........',
      'qssrrqp.......',
      '.qsssrrqp.....',
      '..qsssrrqp....',
      '....qsssrrqp..',
      '.....qsssrqp..',
      '.....qrssrqp..',
      '......qrsrqp..',
      '......qrsrqp..',
      '......qrsrqp..',
      '......rssrq...',
      '......sttsrq..',
      '.......QSTSR..',
      '......QSTTSSTR',
      '......QSSSTTSQ',
      '......PQQQQQQ.',
    ],
  ],
]
const HANG: Part = [
  -4,
  -27,
  [
    '.DED.',
    'DEEDB',
    'DEDCB',
    'DDDCB',
    'CDDCB',
    'CDCCB',
    'CDCCB',
    'CDCCB',
    'CCCBA',
    '.BBBA',
    '.DDCB',
    '.ddcb',
    '.ddcb',
    '..cb.',
  ],
]
// The arm's swing, from fully back to fully forward.
const SWING: readonly Part[] = [
  [
    -11,
    -27,
    [
      '........DED.',
      '.......DEEDB',
      '......DDEDCB',
      '......DEDDCB',
      '.....DDDDCB.',
      '.....DDDCCB.',
      '....DDDCCB..',
      '...CDDCCBA..',
      '...BDCCBA...',
      '..DDBBBA....',
      '.ddCCB......',
      '.ddcB.......',
      '..cb........',
    ],
  ],
  [
    -8,
    -27,
    [
      '.....DED.',
      '....DEEDB',
      '....DEDCB',
      '....DDDCB',
      '...DDDDCB',
      '...DDDCCB',
      '...CDDCB.',
      '..CDDCCB.',
      '..CDCCBA.',
      '..BBBBA..',
      '.DDDCB...',
      '.ddccB...',
      '.ddcb....',
      '..cb.....',
    ],
  ],
  HANG,
  [
    -4,
    -27,
    [
      '.DED......',
      'DEEDB.....',
      'DEDCB.....',
      'DDDDCB....',
      'CDDDCB....',
      'CDDDCCB...',
      '.CDDDCB...',
      '.CCDDCCB..',
      '..BCDDCB..',
      '...BBBBDd.',
      '....ACCddd',
      '......cddc',
      '.......bb.',
    ],
  ],
  [
    -4,
    -27,
    [
      '.DED.........',
      'DEEDB........',
      'DEDDCB.......',
      'CDDDCB.......',
      'CDDDCCB......',
      '.CDDDCCB.....',
      '.BCDDDCCB....',
      '..BCDDDCBDd..',
      '...BCCDBDddd.',
      '....ABBBCddcb',
      '......AA..bb.',
    ],
  ],
]

// Seated, with the hem resting at y -16. Thighs slope over the edge of the seat.
const SIT_TORSO: Part = [
  -7,
  -27,
  [
    '.....DEE......',
    '....CEEDDbb...',
    '...BDBDEEDcD..',
    '..BDDDBBDEyEB.',
    '.BCDDDDCBDyDB.',
    '.BDDDCCCCBxBCA',
    '.BDDCCCCCCBCCA',
    '.BDCCCCCCCBCA.',
    '.BDCCCCCCBBBA.',
    '.BCCCCCCBCBA..',
    '.ABCCBCBA.....',
    '..AABBA.......',
  ],
]
const TYPE_TORSO: Part = [
  -7,
  -27,
  [
    '.......DEE......',
    '......CEEDDbb...',
    '.....BDBDEEDcD..',
    '....BDDDBBDEyEB.',
    '...BDDDDDCBDyDB.',
    '..BDDDCCCCCBxBCA',
    '..BDDCCCCCCCBCCA',
    '.BDDCCCCCCCCBCA.',
    '.BDCCCCCCCCBBA..',
    '.BCCCCCCCBCBA...',
    '.ABCCBCBBA......',
    '..AABBAA........',
  ],
]
const SIT_NEAR: Part = [
  -4,
  -21,
  [
    '...rrss..........',
    '..qrssssss.......',
    '..qrrsssssss.....',
    '..qqrrrrsssss....',
    '..qqqrrrrrssssr..',
    '..pqqqqrrrrrsssr.',
    '...ppqqqqrrrrssrp',
    '.....pppqqrrrsrrp',
    '........pqrrssrqp',
    '.........qrssrqp.',
    '.........qrsrrqp.',
    '.........rssrqp..',
    '.........rsrrqp..',
    '.........rsrqp...',
    '.........rsrqp...',
    '........sttsrq...',
    '.........BDCB....',
    '.........QSTSR...',
    '........QSTTSSQ..',
    '........QSSSTTSQ.',
    '........PQQQQQQQ.',
  ],
]
const SIT_FAR: Part = [
  0,
  -22,
  [
    '.rrrs............',
    'rrrssss..........',
    'qrrrrssss........',
    'qqrrrrrssss......',
    'qqqqrrrrrssss....',
    '.qqqqqrrrrrsss...',
    '...qqqqqrrrrssr..',
    '......qqqqrrrsrp.',
    '........qqrrssrp.',
    '.........qrrsrqp.',
    '.........qrssrqp.',
    '.........qrssrqp.',
    '.........qrsrrqp.',
    '..........rsrrqp.',
    '..........rsrrqp.',
    '..........rssrqp.',
    '.........sttsrq..',
    '..........BDCB...',
    '..........QSTSR..',
    '.........QSTTSSQ.',
    '.........QSSSTTSQ',
    '.........PQQQQQQQ',
  ],
]
const LAP: Part = [
  -4,
  -27,
  [
    '.DED.........',
    'DEEDB........',
    'DEDCB........',
    'DDDCB........',
    'CDDDCBB......',
    'CDDDDCCCDdd..',
    'BCCDDDDCDddc.',
    '.BBCCCCBBcdc.',
    '..ABBBBA.bb..',
  ],
]
const TYPE: readonly Part[] = [
  [
    -4,
    -27,
    [
      '.DED.............',
      'DEEDB............',
      'DEDDCB...........',
      'CDDDDCBB.........',
      'CDDDDDDCCCB......',
      'BCCDDDDDDDCCB....',
      '.BBCCDDDDDDCDdd..',
      '...ABBCCCCCCDdddc',
      '......ABBBB.cc.cb',
    ],
  ],
  [
    -4,
    -27,
    [
      '.DED.............',
      'DEEDB............',
      'DEDDCB...........',
      'CDDDDCBB.........',
      'CDDDDDDCCCCB.....',
      'BCCDDDDDDDDCDdd..',
      '.BBCCDDDDDCCDdddc',
      '...ABBCCCCBBcc.cb',
      '......ABBB.......',
    ],
  ],
]
// The phone: hand in the pocket, halfway up, held where he can talk to it.
const PHONE: readonly Part[] = [
  [
    -4,
    -27,
    [
      '.DED......',
      'DEEDB.....',
      'DEDCB.....',
      'DDDCB.....',
      'CDDDCB....',
      'CDDDDCB...',
      'BCDDDDCCdd',
      '.BCCDDCCdc',
      '..ABBBBAA.',
      '....AAA...',
    ],
  ],
  [
    -4,
    -27,
    [
      '.DED.............',
      'DEEDB............',
      'DEDCB........FFF.',
      'DDDCB.......FYYF.',
      'CDDDCB......FYYF.',
      'CDDDDCCCCDCdddYF.',
      'BCDDDDDDDDCddddF.',
      '.BCCDDDDCCBccdc..',
      '..ABBCCCBB..bb...',
      '....AABA.........',
    ],
  ],
  [
    -4,
    -31,
    [
      '............FFFF.',
      '............FYYF.',
      '............FYYF.',
      '............FYYF.',
      '.DED........FYXF.',
      'DEEDB......ddYXFd',
      'DEDCB......dddddc',
      'DDDCB.....DCdddc.',
      'CDDCCB...DDCBcb..',
      'CDDDCCCCDDDCB....',
      'BCDDDDDDDDCB.....',
      '.BCDDDDDCCB......',
      '..BBCCCBBA.......',
      '....ABBA.........',
    ],
  ],
]

/** The record light, on the raised phone's screen. */
const RECORD: Part = [9, -29, ['uu', 'uu']]

// ---------- getting up ----------
const CROUCH = [
  '.rrs..........',
  'qrrsss........',
  'qrrssss.......',
  'qqrrssss......',
  'pqrrrssss.....',
  'qqrrrrssss....',
  '.pqqqrrrsss...',
  '...pqqrrrssr..',
  '....ppqqrrsrp.',
  '......pqrrsrp.',
  '......qrrssqp.',
  '......qrsrrp..',
  '......qrsrqp..',
  '.....qrsrrp...',
  '.....qrsrqp...',
  '.....rsrqp....',
  '....sttsrq....',
  '.....BDCB.....',
  '.....QSTSR....',
  '....QSTTSSQ...',
  '....QSSSTTSQ..',
  '....PQQQQQQQ..',
]
const UNFOLD = [
  'qrrrqp...',
  'qrrrqp...',
  'qssrrqp..',
  '.qssrqp..',
  '.qrssrqp.',
  '..qrssqp.',
  '..qrssqp.',
  '..qrsrqp.',
  '.qrssrp..',
  '.qrsrqp..',
  '.rsrqp...',
  '.rsrqp...',
  'sttsrq...',
  '.QSTSR...',
  'QSTTSSQ..',
  'QSSSTTSQ.',
  'PQQQQQQQ.',
]
type Rise = { head: readonly [number, number]; torso: Part; near: Part; far: Part; arm: Part }
// Lean in with hands on knees, lift off, nearly there. Sitting down plays it backwards.
const RISE: readonly Rise[] = [
  {
    head: [4, 5],
    torso: [
      -7,
      -25,
      [
        '.........DEE......',
        '.......CEEDDDbb...',
        '......BDDBDEEDcD..',
        '.....BDDDDBBDEyEB.',
        '....BDDDDDCCBDyDB.',
        '...BDDDDCCCCCBxBCA',
        '...BDDCCCCCCCBCCA.',
        '...ABCCCCCCCCBBBA.',
        '..qrqABCCCBCBA....',
        '..pqqqpABBA.......',
      ],
    ],
    near: SIT_NEAR,
    far: SIT_FAR,
    arm: [
      -4,
      -27,
      [
        '.DED.........',
        'DEEDB........',
        'DEDDCB.......',
        'CDDDDCB......',
        'BCDDDDCB.....',
        '.BCCDDDCDdd..',
        '..BBCCCCDddc.',
        '....ABBB.cdb.',
      ],
    ],
  },
  {
    head: [3, 3],
    torso: [
      -7,
      -27,
      [
        '........DEE......',
        '......CEEDDbb....',
        '.....BDBDEEDcD...',
        '....BDDDBBDEyEB..',
        '...BDDDDDCBDyDB..',
        '..BDDDDCCCCBxBCA.',
        '..BDDDCCCCCCBCCA.',
        '..BDDCCCCCAAABA..',
        '..BDCCCCCCDDBBA..',
        '..qABCCBBCCCBA...',
        '..qrqABABABBA....',
      ],
    ],
    near: [-3, -22, CROUCH],
    far: [1, -22, CROUCH],
    arm: SWING[3]!,
  },
  {
    head: [1, 1],
    torso: [
      -6,
      -29,
      [
        '.....DEE......',
        '....CEEDDbb...',
        '...BDBDEEDcD..',
        '..BDDDBBDEyEB.',
        '.BCDDDDCBDyDB.',
        '.BDDDCCCCBxBCA',
        '.BDDCCCCCCBCCA',
        '.BDCCCCCCCBCA.',
        'BDCCCCCCCCBCA.',
        'BCCCCCCAAAABA.',
        'BCCCCCCDDDCBA.',
        '.BBCCBBCCCBA..',
        '.BCDCDCCBCBA..',
        '..ABABABABA...',
      ],
    ],
    near: [-4, -17, UNFOLD],
    far: [1, -17, UNFOLD],
    arm: HANG,
  },
]

// ---------- drawing ----------
/** Breathing out drops one row at the chest, so hands and hem stay where they rest. */
const exhale = ([x, y, rows]: Part, row: number): Part => [x, y + 1, rows.filter((_, i) => i !== row)]
// Frame by frame through the walk: arm swing, then each step's rise and fall, loose hair and hem.
const ARMS = [0, 0, 1, 3, 4, 4, 3, 1],
  BOB = [1, 1, 0, 0],
  BOUNCE = [1, 0, 2, 0],
  HEMS = [0, 1, 2, 1]
// Hands take uneven turns, as they do on a real keyboard.
const KEYS = [0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1]

/**
 * Draws him around the middle column `x`, soles on `ground`. Facing left is the mirror image of right.
 * Typing, his fingertips land at `ground - 16`, 11 to 18 px in front of `x`.
 * Returns the point just above his head, over his mouth, where speech starts.
 */
export function drawPerson(
  q: Ctx,
  C: Colors,
  x: number,
  ground: number,
  pose: PersonPose,
  clock: number,
): Point {
  const { dir } = pose,
    near = inks(C),
    far = inks(C, 1),
    middle = Math.round(x),
    floor = Math.round(ground),
    step = pose.action === 'rise' ? Math.min(4, Math.floor(pose.transition * 4.2 + 0.4)) : 4,
    phone = pose.phone < 0.15 ? undefined : PHONE[pose.phone < 0.4 ? 0 : pose.phone < 0.75 ? 1 : 2],
    out = Math.sin(clock * 1.9) < 0.3
  const put = ([dx, dy, rows]: Part, right = 0, down = 0, keys = near) => {
    const left = dx + right
    sprite(q, rows, middle + (dir > 0 ? left : 1 - left - rows[0]!.length), floor + dy + down, keys, dir < 0)
  }
  // How far the head and shoulders have moved from the standing drawing.
  let hx = 0,
    hy = 0
  const head = (bounce = 0) => {
    const up = pose.lookUp ? 1 : 0,
      blink = clock % 4.3 < 0.13 || (clock % 12.9 > 0.27 && clock % 12.9 < 0.38),
      // He looks down to read the phone, and up again to talk.
      reads = phone && !pose.talking && !up,
      eyes = pose.happy ? 'smile' : blink ? 'shut' : reads ? 'down' : 'open',
      mouth = pose.talking ? TALK[Math.floor(clock * 9) % TALK.length]! : pose.happy ? 4 : 0
    put(up ? HEAD_UP : HEAD, hx, hy)
    for (const lock of LOCKS[up ? 3 : bounce]!) put(lock, hx, hy)
    put((pose.happy ? GLOW : BLUSH)[up]!, hx, hy)
    put(EYES[eyes][up], hx, hy)
    put(MOUTHS[mouth]![up]!, hx, hy)
  }
  const arm = (rest: Part, right = hx, down = hy) => {
    put(phone ?? rest, right, phone ? hy : down)
    if (phone === PHONE[2] && pose.recording && clock % 1 < 0.6) put(RECORD, right, hy)
  }
  if (pose.action === 'walk') {
    const time = (((pose.phase % 1) + 1) % 1) * 8,
      frame = Math.floor(time),
      other = (frame + 4) % 8,
      beat = frame % 4,
      // The body glides on through each frame. The legs hang back by as much, so a planted foot stays put.
      hold = (Math.round(x + dir * (0.5 - (time % 1)) * (STRIDE / 8)) - middle) * dir
    hy = BOB[beat]!
    // Swung back, the far arm is out of sight.
    if (ARMS[other]! > 1) put(SWING[ARMS[other]!]!, 4, hy, far)
    put(LEGS[other]!, hold + 1, 0, far)
    put(LEGS[frame]!, hold - 1)
    put(TORSOS[HEMS[beat]!]!, 0, hy)
    head(BOUNCE[beat])
    arm(SWING[ARMS[frame]!]!)
  } else if (pose.action === 'sit' || step === 0) {
    const typing = pose.typing && !phone,
      key = KEYS[Math.floor(clock * 9) % KEYS.length]!,
      torso = typing ? TYPE_TORSO : SIT_TORSO,
      rest = typing ? TYPE[key]! : LAP,
      lean = typing ? 2 : 0
    // Content, he sways a little.
    hx = lean + Number(pose.happy && Math.sin(clock * 1.3) > 0)
    hy = out ? 4 : 3
    if (typing) put(TYPE[1 - key]!, lean + 4, 3, far)
    put(SIT_FAR, 0, 0, far)
    put(SIT_NEAR)
    put(out ? exhale(torso, 6) : torso)
    head()
    arm(out ? exhale(rest, 2) : rest, lean, 3)
  } else if (step < 4) {
    const rise = RISE[step - 1]!
    ;[hx, hy] = rise.head
    if (step === 1) put(rise.arm, hx + 4, hy - 1, far)
    put(rise.far, 0, 0, far)
    put(rise.near)
    put(rise.torso)
    head()
    arm(rise.arm)
  } else {
    if (out) hy = 1
    put(STAND)
    put(out ? exhale(TORSOS[1]!, 7) : TORSOS[1]!)
    head()
    arm(HANG)
  }
  return { x: middle + dir * (6 + hx), y: floor - 46 + hy }
}
