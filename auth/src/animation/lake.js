import { playWalk } from './player'
import { createTrail } from './trail.js'
import { treeline } from './treeline.js'
import { undergrowth } from './undergrowth.js'

export function mountLake(scene, signal) {
  // Keep the horizon and mountains on the still plate. The ambient effects use
  // half-resolution coordinates. The ground and walker use the full 1536 x 1024.
  const plate = scene.querySelector('.world')
  const view = scene.querySelector('.ambient')
  const terrain = scene.querySelector('.terrain')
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
  let draw, travel, last = 0
  const refresh = playWalk(scene, signal, (camera, now, moving) => {
    if (moving && !scene.hidden && !document.hidden && !draw && plate.complete && plate.naturalWidth) {
      draw = composeLandscape()
      travel = createTrail(terrain, plate, treeline(plate), undergrowth(plate))
    }
    view.hidden = !moving || !draw
    terrain.hidden = !moving || !travel
    if (!moving) return
    travel?.(camera)
    if (draw && now - last >= 1000 / 30) {
      last = now
      draw(now / 1000)
    }
  }, true)
  terrain.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    travel = null
    terrain.hidden = true
  }, { signal })
  terrain.addEventListener('webglcontextrestored', () => {
    draw = null
    refresh()
  }, { signal })
  plate.addEventListener('load', refresh, { signal })
}
