import { ease, steps, next, reset, stop, save } from './performance.js'

// The illustration is the rest pose. Positions, pivots and depths are in the
// original 1536 x 1024 camera frame, with positive z towards the viewer.
const sin = Math.sin
const TAU = 2 * Math.PI
const pulse = (time, peak, width) => Math.exp(-(((time - peak) / width) ** 2))

// One gait cycle is two steps. Transfer weight once per stride, absorb an
// impact twice, then let the neck and bent wrist settle at different rates.
function pose(clock, stride, effort, t, voice, talking) {
  const breath = sin(clock * 1.58 + 0.24 * sin(clock * 0.71))
  const weight = sin(stride) * effort
  const impact = (lag) => {
    const step = (stride - lag) * 2
    return (Math.cos(step) + 0.21 * Math.cos(2 * step - 0.58)) * effort
  }
  // He tracks the passing pine, looks up to the Moon, then looks back
  // to check the transcript. The hand follows the gaze with a small delay.
  const pine = talking * (ease(3.1, 4.65, t) - ease(6.32, 7.6, t))
  const moon = talking * (ease(6.5, 8.1, t) - ease(10.6, 12.38, t)
    + 0.56 * (ease(15.75, 16.98, t) - ease(19.1, 20.85, t)))
  const glance = talking * (ease(3.58, 5.39, t) - ease(10.8, 13.7, t)
    + 0.49 * (ease(16.3, 17.45, t) - ease(19.5, 21.37, t)))
  const nod = talking * (pulse(t, 11.25, 0.19) - 0.44 * pulse(t, 11.53, 0.23) +
    0.64 * pulse(t, 12.19, 0.27) + 0.34 * pulse(t, 21.46, 0.34))
  const read = talking * (ease(20.97, 22.35, t) - ease(next + 1.54, reset + 0.3, t))
  const reach = talking * (pulse(t, stop, 0.55) + pulse(t, save, 0.51))
  const press = talking * (pulse(t, stop + 0.06, 0.095) + pulse(t, save + 0.06, 0.095))
  const turn = 0.017 * weight + 0.019 * sin(0.91 * clock) - 0.115 * pine + 0.148 * moon - 0.068 * read
  const pitch = 0.01 * sin(stride * 2 - 0.9) * effort + 0.012 * breath +
    0.084 * nod - 0.123 * moon + 0.065 * read
  // Shoulder rotation feeds the elbow. Flexion compensates most of the
  // vertical displacement at the phone, especially as he reaches to tap.
  const shoulderX = 9 * weight
  const shoulderY = 6.4 * impact(0) - 2.2 * breath
  const elbow = 0.46 * shoulderX - 11 * sin(stride - 0.52) * effort
  const steady = 1 - 0.62 * read
  return {
    trunk: [shoulderX, shoulderY, 0.046 * sin(stride + 1.2) * effort, breath],
    head: [7.6 * sin(stride - 0.24) * effort + 9 * pine - 13 * moon,
      4.1 * impact(0.26) - 1.7 * breath - 13 * moon + 6 * read + 5 * nod, turn, pitch],
    detail: [voice, 0.011 * weight - 0.044 * nod + 0.071 * moon - 0.028 * read,
      1.85 * impact(0.55) + 0.8 * sin(clock * 3.2), reach],
    wrist: [
      steady * elbow - 17 * glance + 8 * read - 2.7 * press,
      steady * (0.29 * shoulderY + 3.3 * impact(0.49) + 2.5 * weight) - 1.4 * breath +
        58 * glance - 18 * read + 2 * reach + 3.3 * press,
      0.64 * sin(stride + 1.25) * effort * steady - 3.4 * glance + 1.7 * read,
      0.53 * impact(0.38) * steady + 6.8 * glance - 2.6 * read + 1.35 * press,
    ],
  }
}

// Pack two overlapping surfaces into the unused upper left and lower right
// of one texture. The neck has to continue *behind* the raised collar.
function textureArt(image) {
  const atlas = document.createElement('canvas')
  atlas.width = 768
  atlas.height = 1024
  const ctx = atlas.getContext('2d')
  ctx.save()
  ctx.translate(-1216, 0)
  ctx.clip(new Path2D(
    'M1235 0H1536V572H1493Q1466 525 1467 524Q1446 519 1436 485C1414 432 1409 392 1394 356' +
    'Q1376 323 1379 294L1364 282L1348 246L1305 215L1308 171L1264 184L1234 117Z'))
  ctx.drawImage(image, 0, 21)
  ctx.clip(new Path2D('M1216 0H1536V490L1467 522H1216Z'))
  ctx.drawImage(image, 0, 0)
  ctx.restore()

  // Retain individual rim-lit curls. Key just the cool sky in the gaps
  // between them, leaving the ear, jaw and collar completely opaque.
  const hair = ctx.getImageData(0, 0, 166, 296)
  const rgba = hair.data
  for (let i = 0; i < rgba.length; i += 4) {
    const sky = Math.min(rgba[i + 1], rgba[i + 2]) - rgba[i]
    const opacity = Math.max(0, Math.min(1, (24 - sky) / 10))
    rgba[i + 3] *= opacity
  }
  ctx.putImageData(hair, 0, 0)
  ctx.translate(-768, 0)
  ctx.clip(new Path2D(
    'M1536 492Q1447 532 1404 573Q1397 582 1394 608L1314 634Q1303 637 1280 685' +
    'Q1275 693 1278 706L1252 756Q1248 762 1243 808Q1120 822 1067 862' +
    'C996 901 938 920 868 1024H1536Z'))
  ctx.drawImage(image, 0, 0)
  return atlas
}

const vertex = `#version 300 es
in vec3 point;
uniform vec4 trunk, head, detail;
uniform float travel;
out vec2 uv;
out float light;

mat2 rotate(float angle) {
  float c = cos(angle), s = sin(angle);
  return mat2(c, s, -s, c);
}
float mound(vec2 offset) { return exp(-dot(offset, offset)); }

void main() {
  vec2 p = point.xy;
  vec3 delta;
  light = 1.0;
  if (point.z == 1.0) {
    // Model the volume of the skull, the projection of the ear and the
    // receding plane of the cheek. Hinge the mandible below the ear canal.
    float ear = mound((p - vec2(1434, 295)) / vec2(36, 91));
    float skull = mound((p - vec2(1470, 218)) / vec2(212, 262));
    float chin = smoothstep(305., 501., p.y) * (1. - smoothstep(1460., 1508., p.x));
    float muscle = mound((p - vec2(1440, 413)) / vec2(37, 64));
    vec3 rest = vec3(p - vec2(1494, 387), 158.*skull + 31.*ear - 88.*chin - 42.);
    vec3 v = rest;
    float opening = detail.x * (1. - ear);
    vec3 hinge = vec3(-87., -89., 89.);
    v -= hinge;
    v.yz = rotate(0.066 * opening * chin) * v.yz;
    v.xy = rotate(-0.032 * opening * chin) * v.xy;
    v += hinge;
    v.x -= 2.6 * muscle * opening;
    v.z += 4. * muscle * opening;

    // Pitch about the base of the skull. Blend the back of the neck into
    // the spine, while the jaw is free to pass behind the jacket.
    v.xz = rotate(head.z) * v.xz;
    v.yz = rotate(head.w) * v.yz;
    v.xy = rotate(detail.y) * v.xy;
    delta = v - rest + vec3(head.xy, 0.);
    float neck = smoothstep(339., 524., p.y) * smoothstep(1452., 1508., p.x);
    delta = mix(delta, vec3(trunk.xy, 0.), neck);
    float curl = (1. - smoothstep(1260., 1395., p.x)) * smoothstep(12., 119., p.y);
    delta.xy += curl * vec2(0.84, 1.) * detail.z;
    light += 0.074 * muscle * opening - 0.55 * head.z * skull;
    light -= 0.31 * smoothstep(467., 530., p.y + 0.5 * (p.x - 1470.) + delta.y - trunk.y);

    uv = vec2(min(319.5, p.x - 1216.), p.y);
  } else {
    float shoulder = mound((p - vec2(1115, 998)) / vec2(254, 176));
    float hood = 1. - smoothstep(612., 872., p.y);
    vec3 rest = vec3(p - vec2(1480, 827), 196.*shoulder + 66.*hood);
    vec3 v = rest;
    v.xz = rotate(-trunk.z) * v.xz;
    v.xy = rotate(0.0017 * trunk.x) * v.xy;
    delta = v - rest + vec3(trunk.xy, 0.);
    delta.y -= shoulder * (3. * trunk.w + 7. * detail.w);
    delta.x += 2.1 * hood * detail.z - 4. * shoulder * detail.w;
    light += 0.5 * trunk.z * shoulder + 0.009 * trunk.w * hood;
    uv = p - vec2(768., 0.);
    // Skip the head in the upper left of the atlas.
    uv.x = max(uv.x, 350. * (1. - smoothstep(580., 616., p.y)));
  }
  // Filtered moonlight passes from the front of the face to the shoulder.
  float angle = 6.2831853 * (travel + 0.00045 * (500. - p.y) - 0.0006 * (p.x - 1420.)) / 12.;
  light *= 1. + 0.055 * sin(4. * angle) + 0.035 * cos(6. * angle);

  // Project relative to the painting's original perspective.
  vec2 pos = vec2(768.,512.) + (p + delta.xy - vec2(768.,512.)) * (2350. / (2350. - delta.z));
  // Keep the fabric and hair continuous where the painting ends. The
  // unseen margin of mesh must never pull a single edge texel into view.
  pos.x = mix(pos.x, p.x, smoothstep(1498., 1536., p.x));
  pos.y = mix(pos.y, p.y, max(1. - smoothstep(0., 40., p.y), smoothstep(974., 1024., p.y)));
  gl_Position = vec4((pos - vec2(1152., 512.)) / vec2(384., -512.), 0., 1.);
  uv /= vec2(768.,1024.);
}`

const fragment = `#version 300 es
precision highp float;
uniform sampler2D art;
in vec2 uv;
in float light;
out vec4 color;
void main() {
  color = texture(art, uv);
  color.rgb *= light;
}`

function renderer(gl, image) {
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

  const points = [], triangles = []
  function surface(left, top, bottom, step, layer) {
    const columns = Math.ceil((1584 - left) / step)
    const rows = Math.ceil((bottom - top) / step)
    for (let y = 0; y <= rows; y++) {
      for (let x = 0; x <= columns; x++) {
        const i = points.length / 3
        points.push(left + x * step, top + y * step, layer)
        if (x && y) triangles.push(i, i - 1, i - columns - 1, i - 1, i - columns - 2, i - columns - 1)
      }
    }
  }
  surface(1216, 0, 576, 6, 1)
  surface(854, 480, 1024, 12, 0)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(points), gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(triangles), gl.STATIC_DRAW)
  const attribute = gl.getAttribLocation(program, 'point')
  gl.enableVertexAttribArray(attribute)
  gl.vertexAttribPointer(attribute, 3, gl.FLOAT, false, 0, 0)

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, textureArt(image))
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const travel = gl.getUniformLocation(program, 'travel')
  const uniforms = ['trunk', 'head', 'detail'].map(key => [key, gl.getUniformLocation(program, key)])
  return (frame, distance) => {
    gl.uniform1f(travel, distance % 12)
    gl.clear(gl.COLOR_BUFFER_BIT)
    for (const [key, location] of uniforms) gl.uniform4fv(location, frame[key])
    gl.drawElements(gl.TRIANGLES, triangles.length, gl.UNSIGNED_SHORT, 0)
  }
}

export function createWalker(scene) {
  const image = scene.querySelector('.person')
  const canvas = scene.querySelector('.portrait')
  const arm = scene.querySelector('.arm')
  let phase, entry, startDistance
  let render, last, clock = 0, stride = 0, talking = 0, mouth = 0

  // Keep the poster until both texture and program are ready. On devices
  // without WebGL we can still animate the wrist and the body's weight shift.
  function initialize() {
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false })
    render = gl && renderer(gl, image)
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    render = null
    canvas.hidden = true
    image.hidden = false
  })
  canvas.addEventListener('webglcontextrestored', initialize)
  if (image.complete && image.naturalWidth) initialize()
  else image.addEventListener('load', initialize, { once: true })

  return (now, time, speaking, volume, moving) => {
    const dt = last === undefined ? 0 : Math.min(0.06, (now - last) / 1000)
    last = now
    if (!moving) {
      clock = stride = talking = mouth = 0
      phase = undefined
    } else {
      clock += dt
      if (speaking) {
        // Continue from the idle pose. Phase-lock to the recorded footsteps
        // over two steps, without teleporting the camera when Play is hit.
        if (phase === undefined) {
          entry = stride / Math.PI - steps(time)
          phase = Math.round(entry)
          startDistance = stride * 0.225 / TAU
        }
        stride = Math.PI * (steps(time) + entry + (phase - entry) * ease(0, 1.23, time))
      } else {
        phase = undefined
        stride += dt * TAU * (0.82 + 0.032 * sin(clock * 1.12) + 0.018 * sin(clock * 2.54))
      }
    }
    // A short attack and longer release keep plosives from snapping the jaw.
    talking += (Number(speaking && moving) - talking) * (1 - Math.exp(-dt * 5))
    const target = speaking && moving ? Math.min(1, Math.sqrt(volume * 1.8)) : 0
    mouth += (target - mouth) * (1 - Math.exp(-dt * (target > mouth ? 29 : 15)))
    const distance = (stride - 0.086 * sin(2 * stride)) * 0.225 / TAU
    const frame = pose(clock, stride, moving ? 0.79 + 0.21 * talking : 0, time, mouth, talking)
    const [x, y, roll, tilt] = frame.wrist
    // Same canopy shadows as the jacket shader, with the hand slightly ahead.
    const angle = TAU * (distance + 0.14) / 12
    scene.style.setProperty('--shadow', (0.09 - 0.055 * sin(4 * angle) - 0.035 * Math.cos(6 * angle)).toFixed(3))
    arm.style.transform = `translate(${-5.5 + x / 15.36}%, ${-2 + y / 10.24}%) perspective(110cqw)
      rotateY(${18 + roll}deg) rotateX(${12 + tilt}deg) rotateZ(${-9 + roll}deg) scale(0.755)`
    if (render) {
      render(frame, distance)
      canvas.hidden = false
      image.hidden = true
    } else {
      const [dx, dy] = frame.head
      image.style.transform = `translate(${dx / 15.36}%, ${dy / 10.24}%) rotate(${frame.detail[1]}rad) scale(1.18)`
    }
    // Walk through the weight transfer. The camera settles with each heel
    // strike, while the character is framed relative to the camera.
    return {
      distance,
      sway: 2.5 * sin(stride - 0.3),
      sincePlay: speaking ? distance - startDistance : null,
      lift: 0.71 * Math.cos(2 * stride - 0.48),
    }
  }
}
