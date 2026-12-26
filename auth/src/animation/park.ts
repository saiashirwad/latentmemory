import { playWalk } from './player'
import { meadow } from './meadow.js'
import { weather } from './weather.js'

export function mountPark(scene: HTMLElement, name: string, signal: AbortSignal) {
  const ambient = scene.querySelector<HTMLCanvasElement>('.ambient')!
  const terrain = scene.querySelector<HTMLCanvasElement>('.terrain')!
  const plate = scene.querySelector<HTMLImageElement>('.world')!
  const sample = scene.querySelector<HTMLImageElement>('.paint')!
  const trees = scene.querySelector<HTMLImageElement>('.trees')!
  const atmosphere = import.meta.env.LOCAL_STUDIES && name !== 'elm' ? weather(ambient, name) : null
  let render: ReturnType<typeof meadow> | undefined
  let clock = 0
  let last = 0

  const refresh = playWalk(scene, signal, ({ distance, lift, sway }, now, moving) => {
    clock += Math.min(.05, (now - last) / 1000)
    last = now
    ambient.hidden = !moving || !atmosphere
    if (moving && atmosphere) atmosphere(clock)
    if (render) {
      render(distance, lift, sway)
      terrain.hidden = false
    }
  })

  function initialize() {
    if (signal.aborted) return
    render = meadow(terrain, plate, sample, trees, name)
    refresh()
  }

  terrain.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    terrain.hidden = true
    render = undefined
  }, { signal })
  terrain.addEventListener('webglcontextrestored', initialize, { signal })
  // The painted backdrop and phone remain usable if a texture fails to decode.
  Promise.all([plate.decode(), sample.decode(), trees.decode()]).then(initialize, () => {})
}
