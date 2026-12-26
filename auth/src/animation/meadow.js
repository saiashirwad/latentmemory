import { pathCenter, pathMaterial } from './trail.js'
import { trailRenderer } from './trail-renderer.js'
import { ease } from './performance.js'

// Bake the brushwork and shadows into a single, mipmapped surface.
const breadth = 5400
const depth = 18
function lawn(plate, trees) {
  const canvas = document.createElement('canvas')
  canvas.width = 2560
  canvas.height = 2880
  const { width: w, height: h } = canvas
  const c = canvas.getContext('2d')
  // Two by five adjoining swatches, mirrored along their shared edges.
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 2; col++) {
      c.save()
      c.translate(col * w, ((row + 1 - (row % 2)) * h) / 5)
      c.scale(col === 0 ? 1 : -1, row % 2 ? 1 : -1)
      c.drawImage(plate, 90, 650, 1356, 365, 0, 0, w / 2, h / 5)
      c.restore()
    }
  }
  let seed = 5749
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  // Shadow centers are the same fixed world points as the roots. Baking
  // them here keeps even the edges on the ground when a trunk passes us.
  for (const tree of trees) {
    c.save()
    c.translate(w * (0.5 + tree.x / breadth), (h * tree.z) / depth)
    c.scale(tree.h / 1700, tree.h / 1700)
    function shade(x, y, rx, ry, color) {
      c.save()
      c.translate(x, y)
      c.scale(rx, ry)
      const gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1)
      gradient.addColorStop(0, color)
      gradient.addColorStop(1, '#16211c00')
      c.fillStyle = gradient
      c.fillRect(-1, -1, 2, 2)
      c.restore()
    }
    shade(-46, -8, 244, 102, '#121f1e70')
    shade(0, 0, 101, 30, '#191d1685')
    shade(0, 0, 52, 9, '#151610e6')
    for (let i = 0; i < 28; i++)
      shade(rand() * 235 - 180, rand() * 82 - 49, 22 + rand() * 58, 12 + rand() * 23, '#19261e22')
    c.restore()
  }
  return canvas
}

// The trail curves through the grove, then meets the painted path on the horizon.
const horizon = 604
function curve(z) {
  const bend = 220 * Math.sin(0.64 * z + 0.18) + 117 * Math.sin(1.08 * z + 1.9 + 0.18)
  const turn = ease(14, 32, z)
  return (1 - turn) * bend + turn * 94 * z
}

export function meadow(terrain, plate, sand, elm, oak) {
  // Distance, lateral offset, height and sprite along the walk.
  const trees = [
    [1.92, 551, 1920, elm],
    [3.72, -896, 2150, elm],
    [5.39, 1010, 1860, elm],
    [7.81, -1460, 1930, oak],
    [10.3, 1122, 1640, elm],
    [13.2, -1550, 2300, elm],
    [15, 1090, 1860, elm],
  ]
    .map(([z, offset, h, image], i) => {
      const width = (h * image.naturalWidth) / image.naturalHeight
      const w = width * (image === oak ? 0.71 : 1) * [0.95, 1.14, 1, 0.9][i % 4]
      const root = (image === oak ? 370 : 185) / image.naturalWidth
      return { z, x: curve(z) + offset, h, w, root, base: 889 / image.naturalHeight, image }
    })
    .reverse()
  const ground = trailRenderer(terrain, pathMaterial(sand), [elm, oak], lawn(plate, trees))
  if (!ground) return
  const sections = Array.from({ length: 224 }, () => ({}))
  const field = Array.from({ length: 144 }, () => ({}))
  const center = 622
  return (distance, lift, sway) => {
    const eye = curve(distance + 0.9) + sway
    const xAt = z => center + (curve(z + distance) - eye) / z
    const yAt = z => horizon + (1024 - horizon - lift) / z
    // Invert the camera at both sides of each row. A point on the lawn
    // stays at (world X, world Z), even where the trail changes direction.
    for (let i = 0; i < field.length; i++) {
      const z = 1 / (1 / 72 + (i / (field.length - 1)) * 1.04)
      Object.assign(field[i], {
        z,
        y: yAt(z),
        v: (distance + z) / depth,
        left: 0.5 + (eye - center * z) / breadth,
        right: 0.5 + (eye + (1536 - center) * z) / breadth,
        opacity: ease(72, 23, z),
      })
    }
    for (let i = 0; i < sections.length; i++) {
      const z = 0.96 + 37 * (1 - i / (sections.length - 1)) ** 2.1
      Object.assign(sections[i], {
        x: xAt(z) - pathCenter / z,
        y: yAt(z),
        z,
        v: (distance + z) / 12,
        opacity: ease(37.5, 24, z),
      })
    }
    ground.begin()
    ground.ribbon(sections, field)
    for (const p of trees) {
      const z = p.z - distance
      if (z < 0.12 || z > 16) continue
      const x = center + (p.x - eye - p.w * p.root) / z
      const y = yAt(z) - (p.h * p.base) / z
      if (x > 1536 || x + p.w / z < 0 || y > 1024) continue
      ground.sprite(p.image, x, y, p.w / z, p.h / z, ease(16, 10, z))
    }
    ground.end()
  }
}
