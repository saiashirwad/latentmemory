// The painting's path disappears around the bend at y=550. One unit of
// camera travel is the distance from the eye to the bottom of the frame.
// Project a point on the ground at z with y = horizon + focal / z.
const horizon = 540
const focal = 484
const nearWidth = 782
const top = 575
const clamp = x => Math.min(1, Math.max(0, x))
function smooth(x) {
  const u = clamp(x)
  return u * u * (3 - 2 * u)
}

// World space is a twelve-unit stretch of trail. The camera follows a point
// just ahead of the walker. Trees, stones, shadows and grass all retain their
// original x and z coordinates until they pass behind the camera.
const span = 12
const mapHeight = 512 * span
function curve(z) {
  const angle = z * 2 * Math.PI / span
  return 143 * Math.cos(angle) + 40 * Math.sin(angle * 2)
}

function project(camera, z) {
  const y = horizon + camera.height / z
  const x = 425 + (curve(camera.distance + z) - camera.x) / z
  if (y >= 661) return x
  // Match the receding end of the path with the painted pass in the hills.
  const pass = 414 + 184 * Math.exp(-(((y - 574) / 43) ** 2))
  return pass + (x - pass) * smooth((y - 593) / 68)
}

// Build a repeating ground texture from the painted trail, leaving out the
// large stones. Those have their own footprints and are projected separately.
function pathMaterial(image) {
  const texture = document.createElement('canvas')
  const period = focal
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
  ground.width = nearWidth
  ground.height = mapHeight + 64
  const out = ground.getContext('2d')
  const pixels = out.createImageData(nearWidth, mapHeight)
  const data = pixels.data
  const sand = [201, 190, 153]
  let seed = 92
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < mapHeight; y++) {
    const angle = y * 2 * Math.PI / mapHeight
    const margin = 12 + 9 * Math.cos(39 * angle) + 5 * Math.sin(93 * angle)
    const tilt = 0.072 * Math.cos(angle * 2) + 0.04
    const depth = y * 11 * period / mapHeight + 22 * Math.sin(5 * angle)
    const gap = 81 * Math.sin(3 * angle) + 46 * Math.cos(4 * angle)
    const sun = 0.075 * Math.sin(4 * angle) + 0.05 * Math.cos(6 * angle)
    for (let x = 0; x < nearWidth; x++) {
      const i = 4 * (y * nearWidth + x)
      const px = Math.floor(0.81 * x + 74 + gap * 0.56)
      const py = Math.floor(depth + x * tilt) % period
      const j = 4 * (py * nearWidth + px)
      const grain = (random() - 0.5) * 41 + (random() - 0.5) * 22
      const edge = Math.min(x, nearWidth - x) - margin + grain
      const shade = 0.68 + 0.32 * smooth(edge / 65)
      for (let k = 0; k < 3; k++) {
        const light = sample[j + k] * 0.72 + sand[k] * 0.28
        data[i + k] = (light * (1 + sun) + grain) * shade
      }
      data[i + 3] = 255 * smooth((edge + 9) / 28)
    }
  }
  out.putImageData(pixels, 0, 0)
  out.putImageData(pixels, 0, mapHeight, 0, 0, nearWidth, 64)

  // Prefilter more in depth than in width, just as the plane recedes.
  const levels = [ground]
  while (levels.length < 7) {
    const last = levels.at(-1)
    const level = document.createElement('canvas')
    level.width = Math.ceil(last.width / Math.SQRT2)
    level.height = last.height / 2
    level.getContext('2d').drawImage(last, 0, 0, level.width, level.height)
    levels.push(level)
  }
  return levels
}

function road(image) {
  const levels = pathMaterial(image)
  const rows = []
  for (let y = top; y < 1024; y++) {
    const s = (y + 0.5 - horizon) / focal
    const level = Math.min(levels.length - 1, Math.round(-2 * Math.log2(s)))
    rows.push({ y, texture: levels[level], step: 2 ** level, alpha: smooth((y - top) / 58) })
  }
  // Continuous leaf litter under the individual plants. The bank projects
  // from the same ground plane as the road, even in the gaps between rocks.
  const shoulder = document.createElement('canvas')
  shoulder.width = 1650
  shoulder.height = 514
  const soil = shoulder.getContext('2d')
  soil.fillStyle = '#051f1c'
  soil.fillRect(0, 0, 1650, 512)
  soil.globalAlpha = 0.41
  for (let i = 0; i < 5; i++) {
    soil.drawImage(image, 0, 555, 295, 280, i * 330, 0, 330, 256)
    soil.save()
    soil.translate(i * 330, 512)
    soil.scale(1, -1)
    soil.drawImage(image, 0, 555, 295, 280, 0, 0, 330, 256)
    soil.restore()
  }
  soil.globalAlpha = 1
  soil.drawImage(shoulder, 0, 0, 1650, 2, 0, 512, 1650, 2)
  const gradient = soil.createLinearGradient(1370, 0, 1650, 0)
  gradient.addColorStop(0, '#072421')
  gradient.addColorStop(0.68, '#072421')
  gradient.addColorStop(1, '#07242100')
  soil.globalCompositeOperation = 'destination-in'
  soil.fillStyle = gradient
  soil.fillRect(0, 0, 1650, 512)

  return (ctx, camera) => {
    for (const row of rows) {
      const z = camera.height / (row.y + 0.5 - horizon)
      const width = nearWidth / z
      const x = project(camera, z) - width / 2
      const v = (z + camera.distance) * 512 % mapHeight
      ctx.globalAlpha = row.alpha
      const edge = x + width + 306 / z
      const size = 1650 / z
      ctx.drawImage(shoulder, 0, v % 512, shoulder.width, 2, edge - size, row.y, size, 1)
      if (edge > size) ctx.drawImage(shoulder, 0, v % 512, 1200, 2, edge - size - 1200 / z, row.y, 1200 / z, 1)
      ctx.drawImage(row.texture, 0, v / row.step, row.texture.width, 1, x, row.y, width, 1)
    }
    ctx.globalAlpha = 1
  }
}

// The camera can now see water behind the original near bank. Continue the
// lake into the area revealed as shoreline rocks pass out of view.
function water(image) {
  const lake = document.createElement('canvas')
  lake.width = 1086
  lake.height = 430
  const ctx = lake.getContext('2d')
  ctx.drawImage(image, 898, 503, 638, 212, 0, 0, 650, 263)
  ctx.save()
  ctx.translate(1300, 0)
  ctx.scale(-1, 1)
  ctx.drawImage(image, 898, 503, 638, 212, 0, 0, 650, 263)
  ctx.restore()
  ctx.save()
  ctx.translate(0, 526)
  ctx.scale(1, -1)
  ctx.drawImage(lake, 0, 0)
  ctx.restore()
  const fade = ctx.createLinearGradient(0, 0, 0, 56)
  fade.addColorStop(0, '#0000')
  fade.addColorStop(1, '#000')
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, lake.width, lake.height)
  // Retain the reflection and the crisp brushwork over open water.
  const edge = ctx.createLinearGradient(420, 0, 607, 0)
  edge.addColorStop(0, '#000')
  edge.addColorStop(1, '#0000')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, lake.width, lake.height)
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
    scatter(art.grass, 105, 385, 70, 119, side)
    scatter(art.pebbles, 14, 273, 146, 55, side)
    scatter(art.pebbles, 22, 196, 373, 14, side)
  }
  scatter(art.shrubs.slice(0, 2), 54, 481, 134, 178, -1)
  scatter(art.grass, 64, 484, 107, 126, 1)
  scatter(art.grass, 140, 376, 89, 72, -1)
  scatter(art.grass, 142, 370, 105, 81, 1)
  scatter(art.shrubs.slice(0, 2), 47, 651, 104, 232, -1)
  scatter(art.shrubs.slice(0, 2), 57, 763, 215, 286, -1)
  scatter(art.shrubs.slice(0, 2), 63, 1112, 314, 335, -1)
  items.sort((a, b) => b.z - a.z)
  return (ctx, camera) => {
    // A circular list keeps far-to-near order through the wrap. Recycle
    // only after the tops of the tallest plants have cleared the frame.
    const eye = camera.distance % span
    let start = items.findIndex(item => item.z < eye)
    if (start < 0) start = 0
    for (let i = 0; i < items.length; i++) {
      const item = items[(i + start) % items.length]
      const z = (item.z - eye + span) % span
      if (z < 0.1 || z > 9.4) continue
      const scale = 1 / z, y = horizon + camera.height * scale
      const left = project(camera, z) + (item.lateral - item.width / 2) * scale
      const width = item.width * scale, height = item.height * scale
      if (left > 1536 || left + width < 0 || y - height > 1024) continue
      ctx.globalAlpha = smooth((y - 598) / 45) * smooth((z - 0.1) / 0.24)
      ctx.drawImage(item.sprite, left, y - height, width, height)
    }
    ctx.globalAlpha = 1
  }
}

export function createTrail(canvas, image, trees, plants) {
  const ctx = canvas.getContext('2d')
  const path = road(image), lake = water(image), foliage = verge(plants)
  return ({distance, lift, sway}) => {
    const camera = { distance, height: focal - lift, x: curve(distance + 0.65) - 237 + sway }
    ctx.clearRect(0, 0, 1536, 1024)
    ctx.drawImage(lake, 450, 594)
    trees(ctx, camera)
    path(ctx, camera)
    foliage(ctx, camera)
  }
}
