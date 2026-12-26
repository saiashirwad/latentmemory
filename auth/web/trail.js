import { trailRenderer } from './trail-renderer.js'

// One unit of depth reaches the foot of the picture. The camera, path and
// both verges travel around a continuous 12-unit stretch of shoreline.
const span = 12
const horizon = 470
const focal = 1024 - horizon
const nearWidth = 764
const mapHeight = 4096
const bankLeft = 920
const clamp = x => Math.min(1, Math.max(0, x))
function smooth(x) {
  const u = clamp(x)
  return u * u * (3 - 2 * u)
}

function route(z) {
  const a = (z + 4.85) * 2 * Math.PI / span
  return 279 * Math.sin(a + 0.82) - 177 * Math.sin(2 * a + 0.47) - 55 * Math.sin(3 * a + 0.68)
}
function rise(z) {
  const a = z * 2 * Math.PI / span
  return 28 * Math.sin(a + 1.2) + 19 * Math.sin(2 * a - 0.7)
}

function project(camera, z) {
  return 478 + (route(camera.distance + z) - camera.x) / z
}
function base(camera, z) {
  return horizon + (camera.height - rise(camera.distance + z)) / z
}

// More cross sections in the foreground. No two sections are pinned to
// the painting, so the same bend grows from the horizon to the near verge.
function ribbon(camera, sections) {
  for (let i = 0; i < sections.length; i++) {
    const row = sections[i]
    const z = 0.8 + 10.6 * (1 - i / (sections.length - 1)) ** 1.55
    row.x = project(camera, z) - bankLeft / z
    row.y = base(camera, z)
    row.z = z
    row.v = (camera.distance + z) / span
    row.opacity = smooth((11.4 - z) / 3.8) * (1 - 0.23 * smooth((z - 3) / 6))
  }
}

// Build a repeating ground texture from the painted trail, leaving out the
// large stones. Those have their own footprints and are projected separately.
export function pathMaterial(image, sand = [198, 187, 150], shoulders = true) {
  const texture = document.createElement('canvas')
  const period = 484
  texture.width = nearWidth
  texture.height = period
  const ctx = texture.getContext('2d', { willReadFrequently: true })
  const strip = [
    [705, 368, 564], [754, 413, 665], [800, 449, 727], [850, 460, 752],
    [894, 489, 850], [945, 507, 859], [981, 477, 960], [1024, 445, 976],
  ]
  for (let row = 0; row < period + 116; row++) {
    const y = 1022 - row * 0.49
    const i = strip.findIndex(([py]) => py > y)
    const a = strip[i - 1], b = strip[i]
    const u = (y - a[0]) / (b[0] - a[0])
    const left = a[1] + u * (b[1] - a[1])
    const right = a[2] + u * (b[2] - a[2])
    ctx.globalAlpha = row < period ? 1 : 1 - smooth((row - period) / 116)
    ctx.drawImage(image, left, y, right - left, 1, 0, row % period, nearWidth, 1)
  }
  // Lay out the shadows once, over the length of the walk. Vary their
  // angle and spacing in world space so the same pattern doesn't scroll
  // past on every few steps. Sample the original grain in the lit areas.
  const sample = ctx.getImageData(0, 0, nearWidth, period).data
  const ground = document.createElement('canvas')
  ground.width = 1600
  ground.height = mapHeight
  const out = ground.getContext('2d')
  // Both shoulders belong to the same texture as the trail. Prefilter
  // leaf litter with the sand so their boundary never breaks into specks.
  if (shoulders) {
    out.fillStyle = '#082720'
    out.fillRect(0, 0, ground.width, mapHeight)
    out.globalAlpha = 0.3
    for (let y = 0; y < mapHeight; y += 256) {
      for (let x = 0; x < ground.width; x += 320) {
        out.drawImage(image, 0, 555, 295, 280, x, y, 320, 256)
      }
    }
    out.globalAlpha = 1
  }
  const pixels = out.createImageData(nearWidth, mapHeight)
  const data = pixels.data
  let seed = 92
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < mapHeight; y++) {
    const angle = y * 2 * Math.PI / mapHeight
    const margin = 30 + 20 * Math.sin(3 * angle) + 9 * Math.cos(16 * angle) + 4 * Math.sin(47 * angle)
    const tilt = 0.072 * Math.cos(angle * 2) + 0.04
    const depth = y * 11 * period / mapHeight + 22 * Math.sin(5 * angle)
    const gap = 81 * Math.sin(3 * angle) + 46 * Math.cos(4 * angle)
    const sun = 0.075 * Math.sin(4 * angle) + 0.05 * Math.cos(6 * angle)
    for (let x = 0; x < nearWidth; x++) {
      const i = 4 * (y * nearWidth + x)
      const px = Math.floor(0.81 * x + 74 + gap * 0.56)
      const py = (Math.floor(depth + x * tilt) + period) % period
      const j = 4 * (py * nearWidth + px)
      const grain = (random() - 0.5) * 16 + (random() - 0.5) * 9
      const edge = Math.min(x, nearWidth - x) - margin + grain * 0.45
      const shade = 0.58 + 0.42 * smooth(edge / 74)
      for (let k = 0; k < 3; k++) {
        const light = sample[j + k] * 0.72 + sand[k] * 0.28
        data[i + k] = (light * (1 + sun) + grain) * shade
      }
      data[i + 3] = 255 * smooth((edge + 9) / 28)
    }
  }
  const path = document.createElement('canvas')
  path.width = nearWidth
  path.height = mapHeight
  path.getContext('2d').putImageData(pixels, 0, 0)
  out.drawImage(path, bankLeft - nearWidth / 2, 0)
  out.globalCompositeOperation = 'destination-in'
  const edges = out.createLinearGradient(0, 0, ground.width, 0)
  edges.addColorStop(0, '#0000')
  edges.addColorStop(0.16, '#000')
  edges.addColorStop(0.89, '#000')
  edges.addColorStop(1, '#0000')
  out.fillStyle = edges
  out.fillRect(0, 0, ground.width, mapHeight)
  return ground
}

// Continue open water under the whole near shore. The fade follows the
// painted bank, above the first leaves on each side of the reflection.
function water(image) {
  const lake = document.createElement('canvas')
  lake.width = 1086
  lake.height = 520
  const ctx = lake.getContext('2d')
  // Sample in two bands to keep the short, horizontal brush strokes. The
  // second band is offset so no reflected seam ever crosses the inlet.
  ctx.drawImage(image, 838, 472, 698, 234, 0, 60, lake.width, 286)
  const lower = document.createElement('canvas')
  lower.width = lake.width
  lower.height = 252
  const near = lower.getContext('2d')
  near.drawImage(image, 905, 517, 631, 187, 0, 0, lower.width, lower.height)
  const soft = near.createLinearGradient(0, 0, 0, 78)
  soft.addColorStop(0, '#0000')
  soft.addColorStop(1, '#000')
  near.globalCompositeOperation = 'destination-in'
  near.fillStyle = soft
  near.fillRect(0, 0, lower.width, lower.height)
  ctx.drawImage(lower, 0, 268)
  const mask = ctx.getImageData(0, 60, lake.width, 195)
  for (let x = 0; x < lake.width; x++) {
    const bank = 19 + 52 * (1 - smooth(x / 244)) + Math.max(0, x - 280) * 0.16
    for (let y = 0; y < 195; y++) {
      mask.data[4 * (y * lake.width + x) + 3] *= smooth((y - bank) / 42) * smooth(x / 66)
    }
  }
  ctx.putImageData(mask, 0, 60)

  // Fill the old painted bend with the neighboring forest floor. The
  // moving ribbon now reveals and conceals this inlet on every turn.
  const thicket = document.createElement('canvas')
  thicket.width = 268
  thicket.height = 185
  const bush = thicket.getContext('2d')
  bush.filter = 'blur(7px)'
  bush.fill(new Path2D('M-32 28L64 10L138 33L207 63L195 97L143 142L-30 176Z'))
  bush.filter = 'none'
  bush.globalCompositeOperation = 'source-in'
  bush.drawImage(image, 179, 372, 282, 213, 0, 0, 268, 185)
  ctx.drawImage(thicket, 0, 0)
  return lake
}

function verge(art) {
  let seed = 841
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const items = []
  function scatter(sprites, count, offset, jitter, size, side) {
    for (let i = 0; i < count; i++) {
      const sprite = sprites[Math.floor(random() * sprites.length)]
      const width = Math.min(size * (0.65 + 0.62 * random()), 263 * sprite.width / sprite.height)
      items.push({
        sprite, width, height: width * sprite.height / sprite.width,
        lateral: side * (offset + (random() - 0.5) * jitter),
        z: (i + random()) * span / count,
      })
    }
  }
  for (const side of [-1, 1]) {
    scatter(art.rocks, 23, 509, 107, 280, side)
    scatter(art.shrubs, 33, 508, 119, 205, side)
    scatter(art.grass, 105, 362, 66, 119, side)
    scatter(art.pebbles, 14, 273, 146, 55, side)
    scatter(art.pebbles, 22, 196, 373, 14, side)
  }
  scatter(art.shrubs.slice(0, 2), 54, 481, 134, 178, -1)
  scatter(art.grass, 64, 484, 107, 126, 1)
  scatter(art.grass, 140, 359, 89, 72, -1)
  scatter(art.grass, 142, 357, 105, 81, 1)
  scatter(art.shrubs.slice(0, 2), 47, 651, 104, 232, -1)
  scatter(art.shrubs.slice(0, 2), 57, 763, 215, 286, -1)
  scatter(art.shrubs.slice(0, 2), 63, 1112, 314, 335, -1)
  // Taller wildflowers mark the outer edge of the bank. They overlap the
  // lake and pass under the wrist instead of staying fixed on the painting.
  for (const z of [1.21, 3.86, 8.55, 10.07]) {
    items.push({ sprite: art.flowers, width: 280, height: 252, lateral: 584, z })
  }
  items.sort((a, b) => b.z - a.z)
  return (sprite, camera) => {
    // A circular list keeps far-to-near order through the wrap. Recycle
    // only after the tops of the tallest plants have cleared the frame.
    const eye = camera.distance % span
    let start = items.findIndex(item => item.z < eye)
    if (start < 0) start = 0
    for (let i = 0; i < items.length; i++) {
      const item = items[(i + start) % items.length]
      const z = (item.z - eye + span) % span
      if (z < 0.1 || z > 11.4) continue
      const scale = 1 / z, y = base(camera, z)
      const left = project(camera, z) + (item.lateral - item.width / 2) * scale
      const width = item.width * scale, height = item.height * scale
      if (left > 1536 || left + width < 0 || y - height > 1024) continue
      const opacity = smooth((11.4 - z) / 2.4) * smooth((z - 0.1) / 0.24)
      sprite(item.sprite, left, y - height, width, height, opacity)
    }
  }
}

export function createTrail(canvas, image, trees, plants) {
  const lake = water(image)
  const items = verge(plants)
  const sections = Array.from({ length: 240 }, () => ({}))
  const images = [lake, ...trees.images, ...Object.values(plants).flat()]
  const renderer = trailRenderer(canvas, pathMaterial(image), images)
  if (!renderer) return null
  return ({distance, lift, sway, sincePlay}) => {
    const camera = {
      distance: distance % span,
      height: focal + rise(distance) - lift,
      x: route(distance + 0.82) - 141 + sway,
    }
    if (sincePlay != null && sincePlay < 1.78) {
      // On a right turn, plant the pine closer to the path so that its
      // crown starts behind the phone. Keep this world offset for the pass.
      const start = distance - sincePlay
      camera.pineOffset = Math.min(644, (962 - 478) * 2.09 + route(start + 0.82) - 141 - route(start + 2.09))
    }
    renderer.begin()
    renderer.sprite(lake, 450, 504, lake.width, lake.height)
    trees.draw(renderer.sprite, camera, project, base, sincePlay)
    ribbon(camera, sections)
    renderer.ribbon(sections)
    items(renderer.sprite, camera)
    renderer.end()
  }
}
