import { ease } from './performance.js'

// Keep a transparent gutter for mipmaps on either side of the 764px tile.
export const pathCenter = 400

// Tile the painted sand along the route. Vary the shadow, grain and
// shape of the edges in world space to disguise the repeated tile.
export async function pathMaterial(image, signal) {
  const sand = [238, 203, 158]
  const nearWidth = image.naturalWidth
  const period = image.naturalHeight
  const mapHeight = 4096
  const texture = document.createElement('canvas')
  texture.width = nearWidth
  texture.height = period
  const ctx = texture.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(image, 0, 0)
  const sample = ctx.getImageData(0, 0, nearWidth, period).data
  const ground = document.createElement('canvas')
  ground.width = pathCenter * 2
  ground.height = mapHeight
  const out = ground.getContext('2d')
  const pixels = out.createImageData(nearWidth, mapHeight)
  const data = pixels.data
  let seed = 92
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let y = 0; y < mapHeight; y++) {
    // Build the trail while the larger illustrations download. Yield between
    // strips so the sign-in field stays responsive on slower machines.
    if (y && y % 256 === 0) {
      await new Promise(resolve => setTimeout(resolve, 0))
      signal.throwIfAborted()
    }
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
      const shade = 0.58 + 0.42 * ease(0, 74, edge)
      for (let k = 0; k < 3; k++) {
        const light = sample[j + k] * 0.72 + sand[k] * 0.28
        data[i + k] = (light * (1 + sun) + grain) * shade
      }
      data[i + 3] = 255 * ease(0, 28, edge + 9)
    }
  }
  out.putImageData(pixels, pathCenter - nearWidth / 2, 0)
  return ground
}
