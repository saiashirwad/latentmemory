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

  // Build one lakeside pine at the scale of the closest pass. Use the
  // painted treetop, then overlap the boughs around a tapered trunk.
  const shorePine = document.createElement('canvas')
  shorePine.width = 448
  shorePine.height = 780
  const trunk = shorePine.getContext('2d')
  trunk.save()
  trunk.clip(new Path2D('M220 85L229 85Q226 431 250 780H191Q213 585 220 85Z'))
  trunk.fillStyle = '#071e20'
  trunk.fillRect(185, 85, 70, 695)
  trunk.drawImage(bark, 146, 20, 130, 760)
  trunk.restore()
  trunk.drawImage(pine, 133, 0, 182, 407)
  for (let i = 0; i < 13; i++) {
    const dir = i % 2 ? 1 : -1
    const span = 101 + i * 8 + 16 * Math.sin(2 * i)
    trunk.save()
    trunk.translate(222, 213 + i * 25)
    trunk.scale(dir, 1)
    trunk.rotate(-0.48 + 0.12 * Math.sin(4 * i))
    trunk.drawImage(i % 3 ? twig : bough, -18, -28, span, span * 0.63)
    trunk.restore()
  }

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
  function draw(sprite, camera, project, base, sincePlay) {
    const travel = camera.distance % cycle
    const depth = trees.map(([start, left, height, spread]) => ({
      start, left, height, spread, z: (start + cycle - travel) % cycle,
    })).sort((a, b) => b.z - a.z)
    for (const {start, left, height, spread, z} of depth) {
      if (z <= 0.35 || z >= 9.8) continue
      const x = project(camera, z) - (left * 0.48 + 422) / z
      const y = base(camera, z)
      const wind = 6 * Math.sin(phase * 8 * travel + start)
      sprite(pine, x - 184 * spread / z, y - height / z, 368 * spread / z,
        height / z, fade((9.8 - z) / 3.25), wind / z)
    }
    for (const {start, left, height, spread, z: root} of depth) {
      const z = root + 0.42
      if (z <= 0.5 || z >= 5.8) continue
      const x = project(camera, z) - (left + 337) / z
      const y = base(camera, z)
      const opacity = fade((5.8 - z) / 1.8)
      const wind = 5 * Math.sin(phase * 10 * travel + start)
      const lean = 44 * Math.sin(start)
      sprite(twig, x + (3 + lean) / z, y + (394 - height + wind) / z, 357 * spread / z, 228 / z, opacity)
      sprite(bough, x + (28 + lean) / z, y + (wind - height) / z, 762 * spread / z, 430 / z, opacity)
      sprite(bough, x + (30 + lean) / z, y + (wind - height - 753) / z, 849 * spread / z, 486 / z, opacity)
      sprite(bark, x - 94 * spread / z, y - 1800 / z, 225 * spread / z, 1800 / z, opacity, lean / z)
    }
    // Playback can begin on either bend. The pine becomes visible on the
    // lake side of the handset, never on the opposite side of the wrist.
    if (sincePlay != null && sincePlay < 1.78) {
      const z = 2.09 - sincePlay
      const x = project(camera, z) + camera.pineOffset / z
      const y = base(camera, z)
      if (x > 930) {
        sprite(shorePine, x - 224 / z, y - 780 / z, 448 / z, 780 / z,
          fade((x - 930) / 56) * fade(sincePlay / 0.14))
      }
    }
  }
  return { images: [pine, bark, twig, bough, shorePine], draw }
}
