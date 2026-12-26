// Sample the original painting once. The blue-green sky between the needles
// is much brighter in the green channel than the pine silhouettes.
function specimen(image, x, y, width, height, outline, needles) {
  const sprite = document.createElement('canvas')
  sprite.width = width
  sprite.height = height
  const ctx = sprite.getContext('2d')
  ctx.translate(-x, -y)
  ctx.clip(new Path2D(outline))
  ctx.drawImage(image, 0, 0)
  if (needles) {
    const pixels = ctx.getImageData(0, 0, width, height)
    const data = pixels.data
    for (let i = 0; i < data.length; i += 4) {
      const sky = Math.max(0, Math.min(1, (data[i + 1] - 25) / 24))
      data[i + 3] *= 1 - sky
      data[i + 1] = Math.min(data[i + 1], 28)
      data[i + 2] = Math.min(data[i + 2], 32)
    }
    ctx.putImageData(pixels, 0, 0)
  }
  return sprite
}

export function treeline(image) {
  const bark = specimen(image, 40, 0, 112, 430,
    'M47 430 Q72 207 93 0 H150 Q133 149 127 280 Q122 355 128 430Z')
  const bough = specimen(image, 226, 13, 329, 239,
    'M226 77L234 13L293 59L347 65L423 69L552 127V190L497 250L404 235L365 177L303 149L277 117L250 122Z', true)
  const twig = specimen(image, 215, 171, 154, 114,
    'M216 192L223 171L310 214L342 226L354 239L368 265L320 285L251 254Z', true)
  const pine = specimen(image, 306, 175, 133, 305,
    'M314 480L308 356L343 269L351 263L372 175L394 260L401 299L423 375L437 477Z', true)

  // Root positions are in world space. A tree enters among the dark pines
  // near the bend and leaves beyond the left edge before its depth wraps.
  const trees = [
    // depth, left of the vanishing point, height, spread
    [0.95, 710, 1510, 1.05],
    [2.38, 595, 1280, 0.89],
    [4.65, 820, 1450, 1.15],
    [6.84, 625, 1620, 0.95],
    [8.4, 930, 1320, 1.08],
    [10.7, 670, 1390, 0.98],
  ]
  const cycle = 12
  // Repeat the sway on the same seam as the camera, even when the caller
  // resets distance after a complete loop.
  const phase = 2 * Math.PI / cycle
  const fade = (value) => {
    const t = Math.min(1, Math.max(0, value))
    return t * t * (3 - 2 * t)
  }
  return (ctx, { distance, height: eyeHeight, x: eyeX }) => {
    const travel = distance % cycle
    const depth = trees.map(([start, left, height, spread]) => ({
      start, left, height, spread, z: (start + cycle - travel) % cycle,
    })).sort((a, b) => b.z - a.z)
    for (const {start, left, height, spread, z} of depth) {
      if (z <= 0.35 || z >= 5.75) continue
      const x = 388 - (left * 0.48 + 340 + eyeX) / z
      const y = 540 + eyeHeight / z
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(1 / z, 1 / z)
      ctx.globalAlpha *= fade((5.75 - z) / 1.65)
      ctx.transform(1, 0, 0.004 * Math.sin(phase * 8 * travel + start), 1, 0, 0)
      ctx.drawImage(pine, -184 * spread, -height, 368 * spread, height)
      ctx.restore()
    }
    for (const {start, left, height, spread, z: base} of depth) {
      const z = base + 0.42
      if (z <= 0.5 || z >= 4.3) continue
      const x = 388 - (left + 239 + eyeX) / z
      const y = 540 + eyeHeight / z
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(1 / z, 1 / z)
      ctx.globalAlpha *= fade((4.3 - z) / 1.3)
      ctx.transform(1, 0, -0.034 * Math.sin(start), 1, 0, 0)
      const wind = 5 * Math.sin(phase * 10 * travel + start)
      ctx.drawImage(twig, 3, -height + 394 + wind, 357 * spread, 228)
      ctx.drawImage(bough, 28, -height + wind, 762 * spread, 430)
      ctx.drawImage(bough, 30, -height - 753 + wind, 849 * spread, 486)
      ctx.drawImage(bark, -94 * spread, -1460, 225 * spread, 1460)
      ctx.scale(1, -1)
      ctx.drawImage(bark, -94 * spread, 1457, 225 * spread, 1460)
      ctx.restore()
    }
  }
}
