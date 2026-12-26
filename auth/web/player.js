import { createWalker } from './walker.js'
import { createPhone } from './phone.js'
import { createPress } from './tap.js'
import { subject, questions, answers, voiceLevel } from './narration.js'
import { stop, review, next, round, steps } from './performance.js'

const transcripts = answers.map(lines => lines.map(([, text]) => text).join(' '))

// One clock drives the phone, voice, gesture and camera in every setting.
export function playWalk(scene, landscape, { idleWalk = true } = {}) {
  const finger = scene.querySelector('#finger')
  const walk = createWalker(scene, idleWalk ? steps : t => steps(t) - steps(0))
  return playDemo(scene, button => {
    const press = createPress(finger, scene.querySelector('.shot'), button, answers.length)
    return (now, elapsed, started, moving, volume) => {
      const camera = walk(now, elapsed, started || !idleWalk, volume, moving)
      landscape(camera, now, moving)
      if (started && moving) return press(elapsed)
      finger.hidden = true
      return false
    }
  })
}

// A phone can run by itself, without the walker, hand, or landscape.
export function playDemo(scene, attach) {
  const find = selector => scene.querySelector(selector)
  const track = find('audio')
  const caption = find('#demo-caption')
  const phone = createPhone(find('.phone'))
  const animate = attach?.(phone.button)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let started = false, frame, phase

  function paint(now) {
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
    const volume = offset => moving && phase === 'recording' ? voiceLevel(t + offset, index) : 0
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
    frame = requestAnimationFrame(paint)
  }
  function playback(label) {
    scene.classList.toggle('playing', !track.paused)
    scene.classList.toggle('started', started)
    phone.playback(label, !track.paused)
    if (started && track.paused) cancelAnimationFrame(frame)
    else schedule()
  }
  track.onplay = () => { started = true; playback('Pause') }
  track.onpause = () => playback('Resume')
  track.onseeked = () => {
    if (track.paused && !track.ended) {
      started = track.currentTime > 0
      playback(started ? 'Resume' : 'Play walk')
      schedule()
    }
  }
  track.onended = () => { started = false; playback('Replay walk') }
  phone.button.onclick = () => {
    if (!track.paused) {
      cancelAnimationFrame(frame)
      track.pause()
      return
    }
    if (track.ended) track.currentTime = 0
    track.play().catch(() => {
      phone.playback('Try again', false)
      scene.classList.add('started')
      caption.textContent = 'Audio unavailable. Please try again.'
    })
  }
  function visibility() {
    if (scene.hidden || document.hidden) track.pause()
    schedule()
  }
  new MutationObserver(visibility).observe(scene, { attributeFilter: ['hidden'] })
  document.addEventListener('visibilitychange', visibility)
  reduced.addEventListener('change', schedule)
  document.getElementById('help')?.addEventListener('click', () => track.pause())
  playback('Play walk')
  return schedule
}
