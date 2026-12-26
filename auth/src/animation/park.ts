import { playWalk } from './player'
import { meadow } from './meadow.js'

export function mountPark(scene: HTMLElement, signal: AbortSignal) {
  const terrain = scene.querySelector<HTMLCanvasElement>('.terrain')!
  const plate = scene.querySelector<HTMLImageElement>('.world')!
  const sand = scene.querySelector<HTMLImageElement>('.sand')!
  const tree = scene.querySelector<HTMLImageElement>('.tree')!
  const oak = scene.querySelector<HTMLImageElement>('.oak')!
  let render: ReturnType<typeof meadow> | undefined

  const refresh = playWalk(scene, signal, ({ distance, lift, sway }) => {
    if (render) {
      render(distance, lift, sway)
      terrain.hidden = false
    }
  })

  function initialize() {
    if (signal.aborted) return
    render = meadow(terrain, plate, sand, tree, oak)
    refresh()
  }

  terrain.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    terrain.hidden = true
    render = undefined
  }, { signal })
  terrain.addEventListener('webglcontextrestored', initialize, { signal })
  // The painted backdrop and phone remain usable if a texture fails to decode.
  Promise.all([plate, sand, tree, oak].map(image => image.decode())).then(initialize, () => {})
}
