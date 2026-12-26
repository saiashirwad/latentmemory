import { createWalker } from './walker.js'
import { createPhone, type Phase } from './phone'
import { createPress } from './tap.js'
import { subject, questions, answers, voiceLevel } from './narration'
import { stop, review, next, round, steps } from './performance.js'

type Camera = ReturnType<ReturnType<typeof createWalker>>
type Landscape = (camera: Camera, now: number, moving: boolean) => void
type Animate = (now: number, elapsed: number, started: boolean, moving: boolean, volume: number) => boolean

const transcripts = answers.map(lines => lines.map(([, text]) => text).join(' '))

// One clock drives the phone, voice, gesture and camera in every setting.
export function playWalk(scene: HTMLElement, signal: AbortSignal, landscape: Landscape, idleWalk = false) {
  const finger = scene.querySelector<HTMLImageElement>('#finger')!
  const walk = createWalker(scene, signal, idleWalk ? steps : (t: number) => steps(t) - steps(0))
  const press = createPress(finger, scene.querySelector('.shot'), scene.querySelector('.mic'), answers.length)
  return playDemo(scene, signal, (now, elapsed, started, moving, volume) => {
    const camera = walk(now, elapsed, started || !idleWalk, volume, moving)
    landscape(camera, now, moving)
    if (started && moving) return press(elapsed)
    finger.hidden = true
    return false
  })
}

// A phone can run by itself, without the walker, hand, or landscape.
export function playDemo(scene: HTMLElement, signal?: AbortSignal, animate?: Animate) {
  const track = scene.querySelector('audio')!
  const caption = scene.querySelector('#demo-caption')!
  const phone = createPhone(scene.querySelector<HTMLElement>('.phone')!)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let started = false
  let frame: number
  let phase: Phase | undefined

  function paint(now: number) {
    const moving = !reduced.matches
    const elapsed = started ? track.currentTime : 0
    const index = Math.min(answers.length - 1, Math.floor(elapsed / round))
    const t = elapsed - index * round
    const advancing = t >= next
    const state = !started || advancing ? 'ready' : t < stop + .12 ? 'recording'
      : t < review ? 'transcribing' : 'reviewing'
    if (state !== phase) {
      if (phase) scene.classList.remove(phase)
      scene.classList.add(state)
      phase = state
    }
    const volume = (offset: number) => moving && phase === 'recording' ? voiceLevel(t + offset, index) : 0
    const line = answers[index].findLast(([at]) => at <= t)
    const words = advancing ? 'You can edit your answers until the walk ends.'
      : phase === 'recording' && line ? '“' + line[1] + '”' : ''
    if (caption.textContent !== words) caption.textContent = words
    phone.show({
      topic: subject, question: questions[index + Number(advancing)],
      transcript: phase === 'reviewing' ? transcripts[index] : '',
      phase, hasAnswers: index > 0 || advancing, seconds: t, amplitude: volume(0),
      pressing: animate?.(now, elapsed, started, moving, volume(.045)) ?? false,
    })
    if (!scene.hidden && !document.hidden && (!track.paused || (animate && moving && !started))) {
      frame = requestAnimationFrame(paint)
    }
  }

  function schedule() {
    cancelAnimationFrame(frame)
    if (!signal?.aborted) frame = requestAnimationFrame(paint)
  }

  function playback(label: string) {
    scene.classList.toggle('playing', !track.paused)
    scene.classList.toggle('started', started)
    phone.playback(label, !track.paused)
    if (started && track.paused) cancelAnimationFrame(frame)
    else schedule()
  }

  track.addEventListener('play', () => { started = true; playback('Pause') }, { signal })
  track.addEventListener('pause', () => playback('Resume'), { signal })
  track.addEventListener('seeked', () => {
    if (track.paused && !track.ended) {
      started = track.currentTime > 0
      playback(started ? 'Resume' : 'Play walk')
      schedule()
    }
  }, { signal })
  track.addEventListener('ended', () => { started = false; playback('Replay walk') }, { signal })
  phone.button.addEventListener('click', () => {
    if (!track.paused) {
      cancelAnimationFrame(frame)
      track.pause()
      return
    }
    if (track.ended) track.currentTime = 0
    track.play().catch(() => {
      if (signal?.aborted) return
      phone.playback('Try again', false)
      scene.classList.add('started')
      caption.textContent = 'Audio unavailable. Please try again.'
    })
  }, { signal })

  function visibility() {
    if (scene.hidden || document.hidden) track.pause()
    schedule()
  }
  const observer = new MutationObserver(visibility)
  observer.observe(scene, { attributeFilter: ['hidden'] })
  document.addEventListener('visibilitychange', visibility, { signal })
  reduced.addEventListener('change', schedule, { signal })
  document.getElementById('help')?.addEventListener('click', () => track.pause(), { signal })
  signal?.addEventListener('abort', () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
    track.pause()
  }, { once: true })
  playback('Play walk')
  return schedule
}
