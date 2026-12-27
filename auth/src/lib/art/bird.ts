import { sprite, type Colors, type Ctx, type Point, type Theme } from './palette.ts'

export interface BirdPose {
  action: 'perch' | 'sing' | 'peck' | 'hop' | 'fly'
  dir: 1 | -1
}

/** Rows face right. `left` and `top` place them from the point between the feet, and so does `beak`, its tip. */
type Part = { left: number; top: number; rows: readonly string[]; beak?: readonly [number, number] }

// Lowercase is a fixed tone: a-e feathers, p-s breast, w-y belly, H Y G beak, k eye, L legs.
// The light stays at the upper left when the bird turns round, so capitals swap with it:
// V O D U run from the back's edge inward, N M W from the front's; F and B light the breast front and back, E is its edge.
function inks(C: Colors, dir: 1 | -1, shut: boolean): Record<string, string> {
  const [a, b, c, d, e] = C.bird,
    [p, q, r, s] = C.breast,
    white = shut ? c : C.cream[4],
    pupil = shut ? c : C.iron[0],
    beak = { H: C.gold[3], Y: C.gold[2], G: C.gold[1] },
    plain = {
      a,
      b,
      c,
      d,
      e,
      p,
      q,
      r,
      s,
      w: C.cream[1],
      x: C.cream[2],
      y: C.cream[3],
      k: C.iron[0],
      L: C.gold[1],
    }
  return dir > 0
    ? {
        ...plain,
        ...beak,
        V: b,
        O: c,
        D: d,
        U: e,
        N: b,
        M: c,
        W: c,
        F: r,
        B: s,
        E: q,
        '1': white,
        '2': pupil,
      }
    : {
        ...plain,
        ...beak,
        V: a,
        O: a,
        D: c,
        U: c,
        N: c,
        M: d,
        W: e,
        F: s,
        B: r,
        E: r,
        '1': pupil,
        '2': white,
      }
}

// ---------- perched, in parts so it can breathe and look about ----------
const HEAD: Part = {
  left: -5,
  top: -13,
  beak: [5, -10],
  rows: ['..OObNN....', '.ODddMMN...', 'ODUDdMWMN..', 'ODDDc12MNHY', 'VDDcckkrrG.'],
}
const HEAD_FRONT: Part = {
  left: -5,
  top: -13,
  beak: [-1, -8],
  rows: ['..OObNN..', '.ODddMMN.', 'ODUDdMWMN', 'O12ccc12N', 'VkkcHckkN', '..crGr...'],
}
const HEAD_BACK: Part = {
  left: -7,
  top: -13,
  beak: [-7, -10],
  rows: ['....OObNN..', '...ODddMMN.', '..ODUDdMMMN', 'YHOD12cMMMN', '.GrrkkccMMN'],
}
const BODY: Part = {
  left: -8,
  top: -8,
  rows: [
    '..VbcccccrrrE.',
    '.VcDddMbrBsFrE',
    '.VDdMMcbBBsFFE',
    'VbbbcccbBBrFFE',
    'VcccbbbaxqrrE.',
    'Vaaaaaawyyyx..',
  ],
}
/** Breathed out: a row shorter, and a little wider for it. */
const BODY_LOW: Part = {
  left: -8,
  top: -7,
  rows: ['..VbccccrrrrE.', '.VcDddMbrBsFrE', 'VbDdMMcbBBsFFE', 'VcccbbbaxqrrrE', 'Vaaaaaawyyyyx.'],
}
const LEGS: Part = { left: -2, top: -2, rows: ['L..L.', 'LL.LL'] }
const TAIL: Part = { left: -10, top: -2, rows: ['.bbba', 'bbba.'] }
const TAIL_LEVEL: Part = { left: -11, top: -5, rows: ['bbbb', 'aaab'] }
const TAIL_UP: Part = { left: -11, top: -8, rows: ['bb..', 'bbb.', 'abbb', '.aab'] }

// ---------- hopping ----------
/** Off the ground its wings flick open. */
const BODY_AIR: Part = {
  left: -9,
  top: -8,
  rows: [
    '...VbcccccrrrE.',
    'VbbcDddMbrBsFrE',
    'VcDDdMMcbBBsFFE',
    '.accdccbaBBrFFE',
    '..aaaaaaaxqrrE.',
    '.bbaaaawyyyyx..',
    'bba............',
  ],
}
const LEGS_LONG: Part = { left: -2, top: -2, rows: ['L..L.', 'L..L.', '.L..L'] }
const LEGS_TUCKED: Part = { left: -3, top: -2, rows: ['LL.LL'] }

// ---------- singing: chest out, chin up ----------
const SING_SHUT: Part = {
  left: -6,
  top: -14,
  beak: [5, -12],
  rows: [
    '...OObNN....',
    '..ODddMMN...',
    '.ODUDdMWMN.Y',
    '.ODDDc12MNHG',
    '.VDDcckkrrG.',
    '.VDcccrrrrr.',
    'VbcccrrBFFrE',
  ],
}
const SING_HALF: Part = {
  left: -6,
  top: -14,
  beak: [5, -12],
  rows: [
    '...OObNN....',
    '..ODddMMN...',
    '.ODUDdMWMNHY',
    '.ODDDc12MHp.',
    '.VDDcckkrrGG',
    '.VDcccrrrrr.',
    'VbcccrBFFFrE',
  ],
}
const SING_WIDE: Part = {
  left: -6,
  top: -14,
  beak: [5, -13],
  rows: [
    '...OObNN....',
    '..ODddMMN.HY',
    '.ODUDdMWMNYp',
    '.ODDDc12Mpp.',
    '.VDDcckkrrGG',
    '.VDccrrrrrr.',
    'VbccrrBFFFrE',
  ],
}
const CHEST: Part = {
  left: -8,
  top: -7,
  rows: ['.VcDddMbBBsFFE.', '.VDdMMcbBBssFFE', 'VbbbcccbrBsFFrE', 'VcccbbbaqrrrrE.', 'Vaaaaaawyyyyx..'],
}

// ---------- pecking and preening ----------
const LEAN: Part = {
  left: -9,
  top: -12,
  beak: [8, -8],
  rows: [
    '..........OObN....',
    '.........ODddMMN..',
    'b.......ODUdMMWMN.',
    'bb..bbbbcDDdM12MN.',
    '.abbcDDdccDcckkcHY',
    '..VcDdddccccrrrrG.',
    '..VDddMcbrrBsFrE..',
    '.VbbbccbrBBsFFE...',
    '.VcccbbarBBsFrE...',
    '..aaaaaqqrrrrE....',
    '...wyyyxL..L......',
    '.......LL.LL......',
  ],
}
const PECK: Part = {
  left: -9,
  top: -12,
  beak: [5, -1],
  rows: [
    'bb...............',
    'abb..............',
    '.abbbbb..........',
    '..VcDDdcb........',
    '..VDddddcbONN....',
    '.VcDddMccODddMN..',
    '.VbbddMcbDUdMWMN.',
    '.VccbbbccDDdMcMN.',
    '..abcccbaccc12cN.',
    '...aaaaqrrcckkcN.',
    '....wyyxqrrrrrHG.',
    '.......LL.LL..Y..',
  ],
}
const PECK_HIT: Part = {
  left: -9,
  top: -13,
  beak: [6, -1],
  rows: [
    'bb...............',
    'bbb..............',
    '.abb.............',
    '..abbbbb.........',
    '..VbcDDdcb.......',
    '..VcDddddcb......',
    '..VDdddMccbOON...',
    '..VbbddMcbDddMMN.',
    '..VccbbccDUdMMWMN',
    '...aabbbcDDdc12cN',
    '....wxqqrrDcckkcN',
    '.....wyL.rLrrrrHG',
    '.......LL.LL...Y.',
  ],
}
const PREEN: Part = {
  left: -9,
  top: -12,
  beak: [-6, -7],
  rows: [
    '.......OObNN....',
    '......ODddMMN...',
    '.....ODUdMMMMN..',
    '....ODDdcMMMMN..',
    '...VckkccMMMbrE.',
    '..VYHrcccccbrrrE',
    '.VDDGrccbbBsFFFE',
    '.VDdMcbbcbBssFFE',
    '.VbbccccbrBsFFrE',
    '..aaaaaawyyyyrE.',
    '.bba...L..L.....',
    'bba....LL.LL....',
  ],
}
/** The same, tugging one feather up. */
const PREEN_TUG: Part = {
  left: -9,
  top: -11,
  beak: [-6, -6],
  rows: [
    '.......OObNN....',
    '......ODddMMN...',
    '.....ODUdMMMMN..',
    '..b.ODDdcMMMMNE.',
    '..bVckkccMMMbrrE',
    '.VdYHrcccccbFFFE',
    '.VDDGrccbbBssFFE',
    '.VbbccccbrBsFFrE',
    '..aaaaaawyyyyrE.',
    '.bba...L..L.....',
    'bba....LL.LL....',
  ],
}

// ---------- flying: one tucked body, a near and a far wing ----------
const FLIER: Part = {
  left: -9,
  top: -11,
  beak: [8, -8],
  rows: [
    '..........OObNN...',
    '.........ODddMMN..',
    '......bccDUDdMWMN.',
    'bbbbbccccDDc12MNHY',
    '.aabbbccccDckkrrG.',
    'aaa..aabbccrrrrE..',
    '......axqrrrBsFE..',
    '.......wyyyrrE....',
  ],
}
/** The top of the stroke, where a raised wing shows its pale underside. */
const WING_UP: Part = {
  left: -8,
  top: -18,
  rows: [
    '...bb......',
    '..bddb.....',
    '.bcdedb....',
    'bbccdedb...',
    '..bccdedb..',
    '.bbccdeedb.',
    '...bccddedb',
    '..bbbccddeb',
    '....bbccddb',
    '......bbccb',
    '........bb.',
  ],
}
const WING_FALLING: Part = {
  left: -9,
  top: -16,
  rows: [
    '.bbb........',
    'bcddbb......',
    '.bcdeddb....',
    'bbccdeeddb..',
    '..bccdeeddb.',
    '.bbbccdeeddb',
    '...bbccddddb',
    '..bbbbccccdb',
    '.....bbbbccb',
    '.........bb.',
  ],
}
const WING_LEVEL: Part = {
  left: -8,
  top: -9,
  rows: ['.....bbbbc.', '..bbbddddcb', '.bccdddddcb', 'bccccddddb.', '.bbcccccb..', '...abbbb...'],
}
const WING_DOWN: Part = {
  left: -5,
  top: -8,
  rows: [
    '..bccb...',
    '.bcdddb..',
    '.bcdddcb.',
    'bbcddddb.',
    '..bcdddcb',
    '.bbccdddb',
    '...bccddb',
    '..abbccdb',
    '.....bccb',
    '......aa.',
  ],
}
const WING_FOLDING: Part = {
  left: -8,
  top: -9,
  rows: [
    '.....bbbb..',
    '....bcdddb.',
    '...bcddddcb',
    '..bcdddddb.',
    '.bbcdddcb..',
    '..bcccbb...',
    '.abcbb.....',
    '..aa.......',
  ],
}
const WING_RISING: Part = {
  left: -9,
  top: -14,
  rows: [
    '.....bbb....',
    '....bcddb...',
    '...bcdddcb..',
    '..bccdddcb..',
    '.bccdbcddcb.',
    'bbcdbbbcddcb',
    '..bbb.bbccdb',
    '.bb.....bccb',
    '.........bb.',
  ],
}
const FAR_UP: Part = {
  left: 0,
  top: -16,
  rows: ['....aa', '...abb', '..aabb', '..abbb', '.aabbb', '.abbb.', 'aabbb.'],
}
const FAR_DOWN: Part = { left: 2, top: -4, rows: ['abb..', 'aabb.', '.abbb', '..abb', '...aa'] }
/** One wingbeat. The body lifts as the wings press down. */
const BEAT: readonly { near: Part; far?: Part; lift: number }[] = [
  { near: WING_UP, far: FAR_UP, lift: 0 },
  { near: WING_FALLING, lift: 1 },
  { near: WING_LEVEL, lift: 2 },
  { near: WING_DOWN, far: FAR_DOWN, lift: 2 },
  { near: WING_FOLDING, lift: 1 },
  { near: WING_RISING, lift: 0 },
]

type Loop<T> = readonly (readonly [seconds: number, item: T])[]
const SONG: Loop<Part> = [
  [0.08, SING_HALF],
  [0.14, SING_WIDE],
  [0.08, SING_HALF],
  [0.07, SING_SHUT],
  [0.07, SING_HALF],
  [0.18, SING_WIDE],
  [0.07, SING_HALF],
  [0.16, SING_SHUT],
]
// Two quick pecks, a look up, then a feather to put straight.
const FORAGE: Loop<Part> = [
  [0.1, LEAN],
  [0.09, PECK],
  [0.07, PECK_HIT],
  [0.1, PECK],
  [0.07, PECK_HIT],
  [0.09, PECK],
  [0.12, LEAN],
  [0.7, HEAD],
  [0.12, HEAD_FRONT],
  [0.22, PREEN],
  [0.12, PREEN_TUG],
  [0.14, PREEN],
  [0.12, PREEN_TUG],
  [0.14, PREEN],
  [0.12, PREEN_TUG],
  [0.3, PREEN],
  [0.1, HEAD_FRONT],
  [0.6, HEAD],
]
const HOP: Loop<{ height: number; legs: Part; body: Part }> = [
  [0.09, { height: 0, legs: LEGS, body: BODY_LOW }],
  [0.05, { height: 1, legs: LEGS_LONG, body: BODY_AIR }],
  [0.06, { height: 3, legs: LEGS_TUCKED, body: BODY_AIR }],
  [0.09, { height: 4, legs: LEGS_TUCKED, body: BODY_AIR }],
  [0.05, { height: 2, legs: LEGS_LONG, body: BODY_AIR }],
  [0.08, { height: 0, legs: LEGS, body: BODY_LOW }],
  [0.14, { height: 0, legs: LEGS, body: BODY }],
]
const LOOK: Loop<Part> = [
  [2.9, HEAD],
  [0.09, HEAD_FRONT],
  [1.3, HEAD_BACK],
  [0.09, HEAD_FRONT],
  [2.3, HEAD],
  [1.2, HEAD_FRONT],
  [1.7, HEAD],
]
const FLICK: Loop<Part> = [
  [3.7, TAIL],
  [0.06, TAIL_LEVEL],
  [0.1, TAIL_UP],
  [0.06, TAIL_LEVEL],
  [0.08, TAIL],
  [0.06, TAIL_LEVEL],
  [0.1, TAIL_UP],
  [0.08, TAIL_LEVEL],
]
function playing<T>(loop: Loop<T>, clock: number): T {
  let time = clock % loop.reduce((sum, [seconds]) => sum + seconds, 0)
  return (loop.find(([seconds]) => (time -= seconds) < 0) ?? loop[0]!)[1]
}

/**
 * A small round songbird. (x, y) is between its feet, whose lowest pixel is y - 1; in flight it is the same point,
 * so it can land where it perches. A hop leaves the ground by itself. Start the clock with an action to play it from
 * its first frame. Returns the tip of its beak.
 */
export function drawBird(q: Ctx, C: Colors, x: number, y: number, pose: BirdPose, clock: number): Point {
  const { action, dir } = pose,
    keys = inks(C, dir, action === 'perch' && clock % 3.3 < 0.12),
    tip = { x: Math.round(x), y: Math.round(y) },
    feet = { ...tip }
  const put = ({ left, top, rows, beak }: Part, lift = 0) => {
    sprite(
      q,
      rows,
      dir > 0 ? feet.x + left : feet.x - left - rows[0]!.length + 1,
      feet.y + top - lift,
      keys,
      dir < 0,
    )
    if (!beak) return
    tip.x = feet.x + dir * beak[0]
    tip.y = feet.y + beak[1] - lift
  }

  if (action === 'fly') {
    const { near, far, lift } = BEAT[Math.floor(clock / 0.066) % BEAT.length]!
    if (far) put(far, lift)
    put(FLIER, lift)
    put(near, lift)
  } else if (action === 'hop') {
    const { height, legs, body } = playing(HOP, clock)
    if (!height) put(TAIL)
    put(legs, height)
    put(body, height)
    put(HEAD, body === BODY_LOW ? -1 : height)
  } else if (action === 'sing') {
    const head = playing(SONG, clock)
    put(TAIL, head === SING_WIDE ? 1 : 0)
    put(LEGS)
    put(CHEST)
    put(head)
  } else {
    const pecking = action === 'peck',
      part = playing(pecking ? FORAGE : LOOK, clock),
      upright = part === HEAD || part === HEAD_FRONT || part === HEAD_BACK,
      low = !pecking && clock % 2.6 > 1.5
    if (upright) {
      put(pecking ? TAIL : playing(FLICK, clock))
      put(LEGS)
      put(low ? BODY_LOW : BODY)
    }
    put(part, low ? -1 : 0)
  }
  return tip
}

const NOTES = [
  ['..n..', '..nn.', '..n.n', '..n.n', '..n..', 'hnn..', 'nnn..'],
  ['.....nnn', '..nnnnnn', '..nnn..n', '..n....n', '..n....n', '..n..hnn', 'hnn..nnn', 'nnn.....'],
] as const

/** A music note centred on (x, y): 0 is a single quaver, 1 a beamed pair. */
export function drawNote(q: Ctx, C: Colors, x: number, y: number, kind: 0 | 1, theme: Theme): void {
  const rows = NOTES[kind],
    keys = theme === 'day' ? { n: C.bird[1], h: C.bird[3] } : { n: C.bird[4], h: C.cream[4] }
  sprite(q, rows, Math.round(x) - (rows[0].length >> 1), Math.round(y) - (rows.length >> 1), keys)
}
