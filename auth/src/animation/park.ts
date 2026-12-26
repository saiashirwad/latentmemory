import { playWalk } from './player'
import { meadow } from './meadow.js'
import { pathMaterial } from './trail.js'

export async function mountPark(vista: HTMLElement, signal: AbortSignal) {
  const scene = vista.closest<HTMLElement>('#welcome')!
  const terrain = vista.querySelector<HTMLCanvasElement>('.terrain')!
  const plate = vista.querySelector<HTMLImageElement>('.world')!
  const sand = vista.querySelector<HTMLImageElement>('.sand')!
  const tree = vista.querySelector<HTMLImageElement>('.tree')!
  const oak = vista.querySelector<HTMLImageElement>('.oak')!
  const walker = vista.querySelector<HTMLImageElement>('.person')!

  const [path, ...art] = await Promise.allSettled([
    sand.decode().then(() => pathMaterial(sand, signal)),
    plate.decode(), tree.decode(), oak.decode(), walker.decode(),
  ])
  if (signal.aborted) return

  // A failed texture still leaves the painted backdrop and phone usable.
  function initialize() {
    if (path.status === 'fulfilled' && art.every(image => image.status === 'fulfilled')) {
      return meadow(terrain, plate, path.value, tree, oak)
    }
  }

  let render = initialize()
  let lastDistance: number | undefined
  const refresh = playWalk(scene, signal, ({ distance, lift, sway }) => {
    // Only the walker breathes at rest. The camera is tied to the recording.
    if (distance === lastDistance) return
    if (render) {
      render(distance, lift, sway)
      terrain.hidden = false
    }
    if (lastDistance === undefined) vista.dataset.ready = ''
    lastDistance = distance
  })

  terrain.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    terrain.hidden = true
    render = undefined
    lastDistance = undefined
  }, { signal })
  terrain.addEventListener('webglcontextrestored', () => {
    render = initialize()
    refresh()
  }, { signal })
}
