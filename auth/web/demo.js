import { playWalk } from './player.js'
import { meadow } from './meadow.js'
import { weather } from './weather.js'

const name = document.body.dataset.walk
const welcome = document.querySelector('#welcome')
const find = selector => welcome.querySelector(selector)
const ambient = find('.ambient')
const terrain = find('.terrain')
const atmosphere = name === 'elm' ? null : weather(ambient, name)
const plate = find('.world')
const sample = find('.paint')
const trees = find('.trees')
let render, clock = 0, last = 0

const refresh = playWalk(welcome, ({distance, lift, sway}, now, moving) => {
  clock += Math.min(.05, (now - last) / 1000)
  last = now
  ambient.hidden = !moving || !atmosphere
  if (moving && atmosphere) atmosphere(clock)
  if (render) {
    render(distance, lift, sway)
    terrain.hidden = false
  }
}, { idleWalk: false })

function initialize() {
  render = meadow(terrain, plate, sample, trees, name)
  refresh()
}
terrain.addEventListener('webglcontextlost', event => {
  event.preventDefault()
  terrain.hidden = true
  render = null
})
terrain.addEventListener('webglcontextrestored', initialize)
Promise.all([plate.decode(), sample.decode(), trees.decode()]).then(initialize)
