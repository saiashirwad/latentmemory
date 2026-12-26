import { ease, stop, review, save, next, reset } from './performance.js'
import { createWalker } from './walker.js'
import { createTrail } from './trail.js'
import { treeline } from './treeline.js'
import { undergrowth } from './undergrowth.js'

const s = document.getElementById('welcome'),
  $ = (q) => s.querySelector(q),
  a = $('audio'),
  mic = $('.mic'),
  reduced = matchMedia('(prefers-reduced-motion:reduce)')
// Keep the horizon and mountains on the still plate. The ambient effects use
// half-resolution coordinates. The ground and walker use the full 1536 x 1024.
const plate = $('.world'),
  view = $('.ambient'),
  terrain = $('.terrain'),
  walk = createWalker(s)
const scale = view.width / 768

// Cache tight cutouts once. Feather the edges inside each bounding box so that
// a moving branch blends back into its stationary trunk.
function cutout(x, y, width, height, outline, feather) {
  const image = document.createElement('canvas')
  image.width = width * scale
  image.height = height * scale
  const ctx = image.getContext('2d')
  ctx.filter = 'blur(' + feather * scale + 'px)'
  ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale)
  ctx.fill(new Path2D(outline))
  ctx.resetTransform()
  ctx.filter = 'none'
  ctx.globalCompositeOperation = 'source-in'
  ctx.drawImage(plate, -x * scale, -y * scale)
  return { image, x, y, width, height }
}

function forest(ctx) {
  const branches = cutout(0, 0, 285, 137, 'M-8 -9H209L281 83L256 120L211 95L131 65L113 124L0 130Z', 4)
  // Separate crowns stop above the undergrowth and the trail.
  const firs = [
    [184, 84, 30, 191],
    [209, 124, 19, 205],
    [236, 144, 19, 217],
    [266, 158, 19, 228],
    [299, 201, 14, 251],
  ].map(([x, y, r, base]) =>
    cutout(x - r, y, r * 2, base - y, `M${x - 4} ${y + 3}h8L${x + r - 3} ${base - 6}H${x - r + 3}Z`, 2),
  )
  return (t) => {
    ctx.save()
    ctx.translate(66, 0)
    ctx.rotate(0.009 * Math.sin(t * 0.89) + 0.003 * Math.sin(t * 1.57))
    ctx.drawImage(branches.image, -66, -2, 285, 139)
    ctx.restore()
    firs.forEach(({ image, x, y, width, height }, i) => {
      const wind = Math.sin(t * 0.96 - i * 0.54) + 0.32 * Math.sin(t * 1.73 - i * 0.28)
      ctx.save()
      ctx.translate(x, y + height)
      ctx.transform(1, 0, wind * 0.017, 1, 0, 0)
      ctx.drawImage(image, 0, -height, width, height)
      ctx.restore()
    })
  }
}

function sky(ctx) {
  const clouds = [
    cutout(398, 54, 160, 63, 'M409 98L519 66L544 72L455 101L411 108Z', 4),
    cutout(538, 23, 230, 57, 'M551 72L713 34L759 41L665 61L570 76Z', 4),
    cutout(267, 77, 61, 43, 'M273 93L305 89L322 110L276 106Z', 3),
  ]
  // Use the positions of actual bright points in the painting.
  ctx.drawImage(plate, 0, 0, 768, 512)
  const { data, width } = ctx.getImageData(0, 0, view.width, 128)
  const stars = []
  for (let y = 2; y < 126; y += 2) {
    for (let x = 545; x < 1370; x += 2) {
      const i = 4 * (y * width + x)
      if (data[i] < 167 || data[i + 1] < 200 || (x > 650 && x < 805 && y > 105)) continue
      if (stars.some((p) => Math.hypot(p.x - x / scale, p.y - y / scale) < 6)) continue
      stars.push({ x: x / scale, y: y / scale, phase: x * 3 + y, rate: 1 + (x % 13) * 0.095 })
    }
  }
  return (t) => {
    clouds.forEach(({ image, x, y, width, height }, i) => {
      ctx.drawImage(image, x + (i === 2 ? 3 : 7) * Math.sin(0.17 * t + i * 2), y, width, height)
    })
    ctx.save()
    ctx.fillStyle = '#fffde2'
    for (const { x, y, phase, rate } of stars) {
      const glow = (0.5 + 0.5 * Math.sin(phase + t * rate)) ** 4
      if (glow < 0.02) continue
      ctx.globalAlpha = glow * 0.17
      ctx.beginPath()
      ctx.arc(x, y, 2.4, 0, 2 * Math.PI)
      ctx.fill()
      ctx.globalAlpha = glow * 0.89
      ctx.beginPath()
      ctx.ellipse(x, y, 0.65, 1.4, 0, 0, 2 * Math.PI)
      ctx.fill()
    }
    ctx.restore()
  }
}

// A few reflected points drift parallel to the shore. Paths sit on the water
// side of the rocks. Keep the far bank sparser than the foreground inlet.
function shoreline(ctx) {
  const banks = [
    [
      [322, 232],
      [342, 233],
      [379, 234],
    ],
    [
      [383, 224],
      [421, 224],
      [537, 224],
      [644, 225],
      [755, 226],
    ],
    [
      [342, 307],
      [356, 304],
      [385, 299],
      [417, 294],
    ],
    [
      [355, 312],
      [377, 321],
      [404, 336],
      [434, 343],
      [467, 349],
    ],
    [
      [523, 355],
      [572, 380],
      [600, 398],
      [639, 402],
      [702, 411],
    ],
  ]
  const lights = []
  let seed = 91
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const bank of banks) {
    for (let i = 1; i < bank.length; i++) {
      const [x, y] = bank[i - 1],
        dx = bank[i][0] - x,
        dy = bank[i][1] - y
      const distant = y < 250
      const count = Math.ceil(Math.hypot(dx, dy) / (distant ? 10 : 6))
      for (let n = 0; n < count; n++) {
        lights.push({
          x,
          y,
          dx,
          dy,
          offset: (n + random()) / count,
          depth: random() * (distant ? 7 : 3),
          phase: random() * Math.PI * 2,
          rate: 0.65 + random() * 0.88,
          size: (0.55 + random() * 1.3) * (distant ? 0.72 : 1),
        })
      }
    }
  }
  return (t) => {
    ctx.save()
    ctx.fillStyle = '#daffda'
    for (const p of lights) {
      const phase = p.phase + t * p.rate
      const intensity = (0.5 + 0.5 * Math.sin(phase)) ** 3
      if (intensity < 0.025) continue
      const u = Math.max(0, Math.min(1, p.offset + (Math.sin(phase * 0.64) * 4) / p.dx))
      const x = p.x + p.dx * u,
        y = p.y + p.dy * u + p.depth + 0.65 * Math.cos(phase)
      ctx.globalAlpha = intensity * 0.16
      ctx.beginPath()
      ctx.ellipse(x, y, p.size * 2.5, 1.45, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = intensity * 0.9
      ctx.beginPath()
      ctx.ellipse(x, y, p.size, 0.52, 0, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
}

function composeLandscape() {
  const ctx = view.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  const layers = [sky(ctx), forest(ctx), shoreline(ctx)]
  return (t) => {
    ctx.clearRect(0, 0, 768, 512)
    for (const layer of layers) layer(t)
  }
}
let draw, travel,
  moving = !reduced.matches
// The dry voice only, sampled every 50 ms. Footsteps never move the jaw.
const speech =
  '00000000000246666525531289741664000654332210000000144001457653313321000000000000000000000002421242100011668bb113427666400000017aa88450f77643212200000000001025008bbeffed773ceb8de95000987530000000000000000000000027cc8510000002cd5000000000027fffbc8201210000000238ffe710039ec8535ff60469a86635abcb96999886222533221443012110000000033589ffeb742ae416d98858ca8620000003fffbba98b61bccb958233544221100000000000000357636f612495161138a5015444334322201000000000000000000'
function voiceLevel(t) {
  const pos = t * 20,
    i = Math.floor(pos),
    f = pos - i
  const sample = (n) => parseInt(speech[n] || '0', 16) / 15
  return ((1 - f) * sample(i) + f * sample(i + 1) + sample(i - 1) + sample(i + 1)) / 3
}
function controls(label, playing = false) {
  s.classList.toggle('playing', playing)
  mic.setAttribute('aria-label', label)
}
const lines = [
  [0.56, 'I just read about this,'],
  [2.46, 'like, two days ago.'],
  [4.52, 'Okay, see that tree?'],
  [6.24, 'I’m already past it.'],
  [7.74, 'But the Moon’s still right there.'],
  [10.5, 'Oh, right.'],
  [11.83, 'Parallax.'],
  [12.84, 'So, one step changes the angle I see the tree from.'],
  [16.24, 'But the Moon’s so far away,'],
  [17.93, 'that angle barely changes.'],
  [20.08, 'So it looks like it’s walking with me.'],
]
const first = $('h2').textContent
const second = 'When you lean into a turn on a bike, what keeps you from falling over?'
$('.draft').textContent = lines.map(([, line]) => line).join(' ')
const finger = $('#finger'),
  shot = $('.shot')
let touch
function press(t) {
  const saving = t > review + 1
  const contact = saving ? save : stop
  const dt = t - contact
  const approach = saving ? 0.76 : 0.91
  const retreat = saving ? 0.85 : 0.69
  if (dt < -approach || dt > retreat) {
    finger.hidden = true
    return
  }
  // Follow the phone on the way in. Hold the contact point as the screen
  // changes, then open the wrist along a different arc on the way out.
  if (dt < 0.10 || touch?.contact !== contact) {
    const scene = shot.getBoundingClientRect()
    const target = mic.getBoundingClientRect()
    touch = {
      contact,
      x: ((target.left + target.width / 2 - scene.left) / scene.width) * 100,
      y: ((target.top + target.height / 2 - scene.top) / scene.height) * 100,
    }
  }
  const away = dt < 0 ? ease(-0.02, -approach, dt) : ease(0.09, retreat, dt)
  const arc = Math.sin(Math.PI * away) * (dt < 0 ? 1 : -1)
  const roll = (saving ? -9 : -5) + away * 15 + 6 * arc
  const contactScale = 1 - 0.045 * Math.exp(-(((dt - 0.03) / 0.09) ** 2))
  finger.hidden = false
  finger.style.left = touch.x - 1.1 + away * (saving ? 16 : 12) + 3.4 * arc + '%'
  finger.style.top = touch.y - 2.25 + away * 38 - arc + '%'
  finger.style.transform = 'rotate(' + roll + 'deg) scale(' + contactScale + ')'
}

function paint(t) {
  const advancing = t >= next && t < reset
  s.classList.toggle('recording', t < stop + 0.12)
  s.classList.toggle('transcribing', t >= stop + 0.12 && t < review)
  s.classList.toggle('reviewing', t >= review && t < next)
  s.classList.toggle('pressing', moving && [stop, save].some(tap => t >= tap - 0.03 && t < tap + 0.11))
  s.classList.toggle('next', advancing)
  s.classList.toggle('returning', t > reset - 0.26)
  const prompt = advancing ? second : first
  if ($('h2').textContent !== prompt) $('h2').textContent = prompt
  const spoken = lines.findLast(([start]) => t >= start)
  const caption = t >= reset ? '' : advancing ? 'You can edit your answers until the walk ends.'
    : spoken && t < review ? '“' + spoken[1] + '”' : ''
  if ($('#demo-caption').textContent !== caption) $('#demo-caption').textContent = caption
  const stamp = '00:' + String(Math.floor(t)).padStart(2, '0')
  if ($('time').textContent !== stamp) $('time').textContent = stamp
  mic.style.setProperty('--amp', moving ? voiceLevel(t) : 0)
}
let raf,
  last = 0
function schedule() {
  cancelAnimationFrame(raf)
  const idle = !s.classList.contains('started')
  if (!s.hidden && !document.hidden && (!a.paused || (moving && idle))) {
    raf = requestAnimationFrame(frame)
  }
}
function frame(now) {
  const t = a.currentTime
  if (!a.paused) paint(t)
  if (moving) {
    const camera = walk(now, t, !a.paused, voiceLevel(t + 0.045), true)
    travel?.(camera)
    if (!a.paused) press(t)
  }
  if (moving && draw && now - last >= 1000 / 30) {
    last = now
    draw(now / 1000)
  }
  schedule()
}
function ready() {
  if (!s.hidden && !document.hidden && moving && !draw && plate.complete && plate.naturalWidth) {
    draw = composeLandscape()
    travel = createTrail(terrain, plate, treeline(plate), undergrowth(plate))
    if (draw) draw(performance.now() / 1000)
  }
  s.classList.toggle('motion', moving)
  view.hidden = !moving || !draw
  terrain.hidden = !moving || !travel
  schedule()
}
reduced.addEventListener('change', () => {
  moving = !reduced.matches
  if (!moving) {
    finger.hidden = true
    walk(performance.now(), a.currentTime, false, 0, false)
  }
  ready()
})
terrain.addEventListener('webglcontextlost', event => {
  event.preventDefault()
  travel = null
  terrain.hidden = true
})
terrain.addEventListener('webglcontextrestored', () => {
  draw = null
  ready()
})
plate.onload = ready
ready()
a.onplay = () => {
  paint(a.currentTime)
  s.classList.add('started')
  controls('Pause', true)
  ready()
}
a.onpause = () => {
  controls('Resume')
  schedule()
}
a.onended = () => {
  paint(reset + 0.5)
  s.classList.remove('returning')
  finger.hidden = true
  s.classList.remove('started')
  controls('Replay walk')
  schedule()
}
mic.onclick = () => {
  if (!a.paused) {
    a.pause()
    return
  }
  if (a.ended) a.currentTime = 0
  a.play().catch(() => {
    controls('Try again')
    $('#demo-caption').textContent = 'Audio unavailable. Please try again.'
    s.classList.add('started')
  })
}

new MutationObserver(() => {
  if (s.hidden) a.pause()
  ready()
}).observe(s, { attributes: true, attributeFilter: ['hidden'] })
document.getElementById('help').addEventListener('click', () => a.pause())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) a.pause()
  ready()
})
