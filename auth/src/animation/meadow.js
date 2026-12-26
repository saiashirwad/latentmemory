import {pathMaterial} from './trail.js'
import {trailRenderer} from './trail-renderer.js'
import {ease} from './performance.js'

const palettes = {
  elm: {horizon: 604, phase: .18, earth: [238,203,158]},
  common: {horizon: 591, phase: 1.22, earth: [248,217,171]},
  pond: {horizon: 580, phase: -.96, earth: [217,164,113]},
  heather: {horizon: 580, phase: .21, earth: [216,168,198]},
  blossom: {horizon: 559, phase: 1.4, earth: [244,217,206]},
  ochre: {horizon: 557, phase: -.94, earth: [255,155,85]},
}

function canvas(w,h) {
  const image = document.createElement('canvas')
  image.width = w
  image.height = h
  return image.getContext('2d')
}

// Boundaries follow the gaps between the crowns. Leave a few pixels under
// each trunk for the soft contact shadow where the roots meet the lawn.
function specimen(sheet, name) {
  const bounds = {
    elm: [0,397,906, 'M0 0H418V330L383 399L376 514L345 561L310 659V906H0Z'],
    common: [323,777,906, 'M418 0H1032V375L1061 470L1082 508L1068 550L1084 620L1059 724V906H323V659L345 561L376 514L383 399L418 330Z'],
    pond: [1052,484,906, 'M1052 0H1536V906H1059V724L1084 620L1068 550L1082 508L1061 470L1052 410Z'],
    heather: [18,321,1000, 'M18 0H336V425L340 615L318 950H18Z'],
    blossom: [339,686,1000, 'M339 0H984V404L1025 487L972 570V980H339Z'],
    ochre: [979,557,1000, 'M979 0H1536V1000H979V610L1027 482L983 403Z'],
  }
  const [left,width,height,path] = bounds[name]
  const c = canvas(width,height)
  c.save()
  c.translate(-left,0)
  c.clip(new Path2D(path))
  c.drawImage(sheet,0,0)
  c.restore()
  const root = {elm:185,common:370,pond:244}[name] ?? width*.48
  return {image:c.canvas,root:root/width,base:height===906 ? 889/height : .955}
}

// Bake the brushwork and fallen leaves into a single, mipmapped surface.
// No screen-space grass, and no upright clumps riding on a still painting.
const breadth = 5400
const depth = 18
function lawn(plate, name, trees) {
  const c = canvas(2560,2880)
  const w = c.canvas.width, h = c.canvas.height
  // Two by five adjoining swatches, mirrored along their shared edges.
  for (let row=0; row<5; row++) {
    for (let col=0; col<2; col++) {
      c.save()
      c.translate(col*w,(row+1-row%2)*h/5)
      c.scale(col===0 ? 1 : -1,row%2 ? 1 : -1)
      c.drawImage(plate,90,650,1356,365,0,0,w/2,h/5)
      c.restore()
    }
  }
  let seed = 5749
  const rand = () => (seed = seed*16807%2147483647)/2147483647
  if (name === 'pond') {
    const leaves = ['#b06729','#8a5126','#e6ab49','#d18e41']
    for (let i=0; i<2150; i++) {
      c.save()
      c.translate(12+rand()*(w-24),12+rand()*(h-24))
      c.rotate(rand()*Math.PI)
      c.globalAlpha = .32 + rand()*.46
      c.fillStyle = leaves[i%4]
      c.beginPath()
      c.ellipse(0,0,1+rand()*3,.62+rand()*1.55,0,0,Math.PI*2)
      c.fill()
      c.restore()
    }
  }
  // Shadow centers are the same fixed world points as the roots. Baking
  // them here keeps even the edges on the ground when a trunk passes us.
  for (const tree of trees) {
    c.save()
    c.translate(w*(.5+tree.x/breadth),h*tree.z/depth)
    c.scale(tree.h/1700,tree.h/1700)
    function shade(x,y,rx,ry,color) {
      c.save()
      c.translate(x,y)
      c.scale(rx,ry)
      const gradient = c.createRadialGradient(0,0,0,0,0,1)
      gradient.addColorStop(0,color)
      gradient.addColorStop(1,'#16211c00')
      c.fillStyle=gradient
      c.fillRect(-1,-1,2,2)
      c.restore()
    }
    shade(-46,-8,244,102,'#121f1e70')
    shade(0,0,101,30,'#191d1685')
    shade(0,0,52,9,'#151610e6')
    for (let i=0;i<28;i++) shade(rand()*235-180,rand()*82-49,22+rand()*58,12+rand()*23,'#19261e22')
    c.restore()
  }
  return c.canvas
}

// Distances and lateral offsets are fixed to the route for both answers.
const planting = {
  elm: [[1.92,551,1920],[3.72,-896,2150],[5.39,1010,1860],[7.81,-1460,1930,'common'],[10.3,1122,1640],[13.2,-1550,2300],[15,1090,1860]],
  common: [[1.89,630,1810],[4.41,-1520,2050],[7.91,2650,2290],[11.5,-1950,1550,'elm'],[14.9,1690,2150]],
  pond: [[1.9,594,1630],[3.15,-900,1860],[6.7,-1160,1730],[9.1,2070,2130],[10.1,-2120,1690],[14.23,1270,1720]],
}
const originals = [[1.99,701,761],[3.5,-983,960],[6.23,-695,880],[8.64,970,762],[10.1,-832,693],[13.14,860,740]]

export function meadow(terrain, plate, sample, sheet, name) {
  const {horizon,phase,earth} = palettes[name]
  const curve = z => {
    const bend = 220*Math.sin(.64*z+phase)+117*Math.sin(1.08*z+1.9+phase)
    // Reach the bandstand or follow the bank instead of stopping mid-lawn.
    const destination = {common:208,pond:-227,elm:94}[name] ?? -80
    const turn = ease(14,32,z)
    return (1-turn)*bend + turn*destination*z
  }
  const species = new Map()
  const trees = (planting[name] || originals).map(([z,offset,h,kind=name],i)=>{
    if (!species.has(kind)) species.set(kind,specimen(sheet,kind))
    const {image,root,base} = species.get(kind)
    const width = h*image.width/image.height
    const w = width * (kind==='common' ? .71 : 1) * [.95,1.14,1,.9][i%4]
    return {z,x:curve(z)+offset,h,w,root,base,image}
  }).reverse()
  const surface = pathMaterial(sample,earth,false)
  const ground = trailRenderer(terrain,surface,[...species.values()].map(t=>t.image),lawn(plate,name,trees))
  if (!ground) return () => {}
  const sections = Array.from({length:224},()=>({}))
  const field = Array.from({length:144},()=>({}))
  const center = 622
  return (distance,lift,sway) => {
    const eye = curve(distance+.9)+sway
    const xAt = z=>center+(curve(z+distance)-eye)/z
    const yAt = z=>horizon+(1024-horizon-lift)/z
    // Invert the camera at both sides of each row. A point on the lawn
    // stays at (world X, world Z), even where the trail changes direction.
    for (let i=0; i<field.length; i++) {
      const z = 1/(1/72+i/(field.length-1)*1.04)
      Object.assign(field[i],{z,y:yAt(z),v:(distance+z)/depth,
        left:.5+(eye-center*z)/breadth, right:.5+(eye+(1536-center)*z)/breadth,
        opacity:ease(72,23,z)})
    }
    for (let i=0; i<sections.length; i++) {
      const z = .96+37*(1-i/(sections.length-1))**2.1
      Object.assign(sections[i],{x:xAt(z)-920/z,y:yAt(z),z,v:(distance+z)/12,opacity:ease(37.5,24,z)})
    }
    ground.begin()
    ground.ribbon(sections,field)
    for (const p of trees) {
      const z = p.z-distance
      if (z<.12 || z>16) continue
      const x = center+(p.x-eye-p.w*p.root)/z
      const y = yAt(z)-p.h*p.base/z
      if (x>1536 || x+p.w/z<0 || y>1024) continue
      ground.sprite(p.image,x,y,p.w/z,p.h/z,ease(16,10,z))
    }
    ground.end()
  }
}
