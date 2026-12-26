import { createWalker } from './walker.js'
import { createPhone, type Phase } from './phone'
import { createPress } from './tap.js'
import { subject, questions, answers, voiceLevel } from './narration'
import { stop, review, next, round } from './performance.js'

type Camera = ReturnType<ReturnType<typeof createWalker>>
type Landscape = (camera: Camera) => void

const transcripts = answers.map(lines => lines.map(([, text]) => text).join(' '))

// One clock drives the phone, voice, gesture and camera.
export function playWalk(scene: HTMLElement, signal: AbortSignal, landscape: Landscape) {
  const finger = scene.querySelector<HTMLImageElement>('#finger')!
  const walk = createWalker(scene, signal)
  const press = createPress(finger, scene.querySelector('.shot'), scene.querySelector('.mic'), answers.length)
  const track = scene.querySelector('audio')!
  const caption = scene.querySelector('#demo-caption')!
  const phone = createPhone(scene.querySelector<HTMLElement>('.phone')!)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let started = false
  let idle = false
  let frame: number
  let phase: Phase | undefined

  function paint(now: number) {
    const moving = !reduced.matches
    if (!scene.hidden && !document.hidden && (!track.paused || (moving && !started))) {
      frame = requestAnimationFrame(paint)
    }
    // Keep the idle breathing and wrist motion without reapplying the phone UI.
    if (!started && idle) {
      landscape(walk(now, 0, 0, moving))
      return
    }
    idle = !started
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
    landscape(walk(now, elapsed, volume(.045), moving))
    const pressing = started && moving && press(elapsed)
    if (!started || !moving) finger.hidden = true
    phone.show({
      topic: subject, question: questions[index + Number(advancing)],
      transcript: phase === 'reviewing' ? transcripts[index] : '',
      phase, hasAnswers: index > 0 || advancing, seconds: t, amplitude: volume(0),
      pressing,
    })
  }

  function schedule() {
    cancelAnimationFrame(frame)
    if (!signal.aborted) frame = requestAnimationFrame(paint)
  }

  function playback(label: string) {
    scene.classList.toggle('playing', !track.paused)
    scene.classList.toggle('started', started)
    phone.playback(label, !track.paused)
    if (started && track.paused) cancelAnimationFrame(frame)
    else schedule()
  }

  track.addEventListener('play', () => {
    // The second hand first enters the frame at the end of the answer.
    if (!finger.src) finger.src = finger.dataset.src!
    started = true
    playback('Pause')
  }, { signal })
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
      if (signal.aborted) return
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
  signal.addEventListener('abort', () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
    track.pause()
  }, { once: true })
  playback('Play walk')
  return schedule
}
