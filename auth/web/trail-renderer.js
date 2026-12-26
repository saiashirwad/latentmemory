// The trail is a textured ribbon. Its two edges and every upright plant
// share the same projection. Keep depth in clip.w for perspective-correct
// sampling of the ground between the cross sections.
const vertex = `#version 300 es
in vec3 position;
in vec3 texel;
out vec3 uv;
void main() {
  vec2 ndc = position.xy / vec2(768., -512.) + vec2(-1., 1.);
  gl_Position = vec4(ndc * position.z, 0., position.z);
  uv = texel;
}`
const fragment = `#version 300 es
precision highp float;
uniform sampler2D art;
in vec3 uv;
out vec4 color;
void main() {
  color = texture(art, uv.xy) * uv.z;
}`

// A clear border around each sprite keeps the smaller mip levels separate.
function pack(images) {
  const atlas = document.createElement('canvas')
  const coords = new Map()
  const border = 16, size = 2048
  atlas.width = atlas.height = size
  const ctx = atlas.getContext('2d')
  let x = border, y = border, bottom = 0
  for (const image of images.sort((a, b) => b.height - a.height)) {
    if (x + image.width + border > size) {
      y = bottom + 2 * border
      x = border
    }
    bottom = Math.max(bottom, y + image.height)
    if (bottom + border > size) return null
    ctx.drawImage(image, x, y)
    coords.set(image, [x / size, y / size, (x + image.width) / size, (y + image.height) / size])
    x += image.width + border * 2
  }
  return { atlas, coords }
}

function upload(gl, image, repeat, mirror = false) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, mirror ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE)
  if (mirror) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
  if (!repeat) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4)
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
  if (aniso && repeat) {
    const limit = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)
    gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, limit))
  }
  gl.generateMipmap(gl.TEXTURE_2D)
  return texture
}

export function trailRenderer(canvas, surface, images, lawn) {
  const packed = pack(images)
  const gl = packed && canvas.getContext('webgl2', { antialias: false, depth: false })
  if (!gl) return flatRenderer(canvas, surface, lawn)

  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const grass = lawn && upload(gl, lawn, true, true)
  const road = upload(gl, surface, true)
  const sheet = upload(gl, packed.atlas, false)
  const data = new Float32Array(2048 * 6 * 6)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW)
  for (const [key, offset] of [['position', 0], ['texel', 12]]) {
    const loc = gl.getAttribLocation(program, key)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, offset)
  }

  let count = 0
  function point(x, y, z, u, v, opacity) {
    data[count++] = x
    data[count++] = y
    data[count++] = z
    data[count++] = u
    data[count++] = v
    data[count++] = opacity
  }
  function draw(texture, mode) {
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count)
    gl.drawArrays(mode, 0, count / 6)
    count = 0
  }
  return {
    begin() { gl.clear(gl.COLOR_BUFFER_BIT) },
    sprite(image, x, y, width, height, opacity = 1, lean = 0) {
      const [u, v, right, bottom] = packed.coords.get(image)
      point(x + lean, y, 1, u, v, opacity)
      point(x, y + height, 1, u, bottom, opacity)
      point(x + width + lean, y, 1, right, v, opacity)
      point(x + width + lean, y, 1, right, v, opacity)
      point(x, y + height, 1, u, bottom, opacity)
      point(x + width, y + height, 1, right, bottom, opacity)
    },
    ribbon(sections, field) {
      draw(sheet, gl.TRIANGLES)
      if (grass) {
        for (const { y, z, left, right, v, opacity } of field) {
          point(0, y, z, left, v, opacity)
          point(canvas.width, y, z, right, v, opacity)
        }
        draw(grass, gl.TRIANGLE_STRIP)
      }
      for (const { x, y, z, v, opacity } of sections) {
        point(x, y, z, 0, v, opacity)
        point(x + surface.width / z, y, z, 1, v, opacity)
      }
      draw(road, gl.TRIANGLE_STRIP)
    },
    end() { draw(sheet, gl.TRIANGLES) },
  }
}

// Without WebGL use the same cross sections, sampled once per screen row.
function flatRenderer(canvas, surface, lawn) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  // Canvas implementations vary in how they downsample an image. Keep
  // small versions of foliage for the horizon on the software path too.
  const sprites = new Map()
  function filtered(image, width) {
    let variants = sprites.get(image)
    if (!variants) {
      variants = [image]
      sprites.set(image, variants)
    }
    let level = 0
    while (variants[level].width > Math.max(6, width * 1.55)) {
      if (!variants[level + 1]) {
        const last = variants[level]
        const small = document.createElement('canvas')
        small.width = Math.ceil(last.width / 2)
        small.height = Math.ceil(last.height / 2)
        small.getContext('2d').drawImage(last, 0, 0, small.width, small.height)
        variants.push(small)
      }
      level++
    }
    return variants[level]
  }
  // Match MIRRORED_REPEAT on the software path with one mirrored tile.
  let grass
  if (lawn) {
    const tile = document.createElement('canvas')
    tile.width = lawn.width * 2
    tile.height = lawn.height * 2
    const c = tile.getContext('2d')
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        c.setTransform(x, 0, 0, y, x < 0 ? tile.width : 0, y < 0 ? tile.height : 0)
        c.drawImage(lawn, 0, 0)
      }
    }
    grass = ctx.createPattern(tile, 'repeat')
  }
  const levels = [surface]
  while (levels.at(-1).height > 64) {
    const prev = levels.at(-1)
    const small = document.createElement('canvas')
    small.width = Math.ceil(prev.width * 0.75)
    small.height = prev.height / 2
    small.getContext('2d').drawImage(prev, 0, 0, small.width, small.height)
    levels.push(small)
  }
  return {
    begin() { ctx.clearRect(0, 0, canvas.width, canvas.height) },
    sprite(image, x, y, width, height, opacity = 1) {
      ctx.globalAlpha = opacity
      const sprite = filtered(image, width)
      ctx.setTransform(width / sprite.width, 0, 0, height / sprite.height, x, y)
      ctx.drawImage(sprite, 0, 0)
      ctx.resetTransform()
    },
    ribbon(sections, field) {
      if (grass) {
        ctx.fillStyle = grass
        let i = 1
        for (let y = Math.ceil(field[0].y); y < canvas.height; y++) {
          while (i < field.length - 1 && field[i].y < y) i++
          const a = field[i - 1], b = field[i]
          const m = (y - a.y) / (b.y - a.y)
          const u = a.left + (b.left - a.left) * m
          const v = a.v + (b.v - a.v) * m
          const w = canvas.width / (a.right + (b.right - a.right) * m - u)
          ctx.globalAlpha = a.opacity + (b.opacity - a.opacity) * m
          ctx.setTransform(w / lawn.width, 0, 0, 1, -u * w, y - v * lawn.height)
          ctx.fillRect(u * lawn.width, v * lawn.height, canvas.width * lawn.width / w, 1)
        }
        ctx.resetTransform()
      }
      let i = 1
      for (let y = Math.ceil(sections[0].y); y < canvas.height; y++) {
        while (i < sections.length - 1 && sections[i].y < y) i++
        const a = sections[i - 1], b = sections[i]
        const mix = (y - a.y) / (b.y - a.y)
        const z = a.z + (b.z - a.z) * mix
        const texture = levels[Math.min(levels.length - 1, Math.max(0, Math.round(2 * Math.log2(z))))]
        const v = a.v + (b.v - a.v) * mix
        ctx.globalAlpha = a.opacity
        ctx.drawImage(texture, 0, (v % 1) * (texture.height - 1), texture.width, 1,
          a.x + (b.x - a.x) * mix, y, surface.width / z, 1)
      }
    },
    end() { ctx.globalAlpha = 1 },
  }
}
