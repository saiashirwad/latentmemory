import { ease, round, save, stop } from './performance.js'

export function createPress(finger, shot, button, count) {
  const taps = []
  for (let i = 0; i < count; i++) {
    if (i) taps.push({ contact: i * round, saving: false })
    taps.push({ contact: i * round + stop, saving: false }, { contact: i * round + save, saving: true })
  }
  let touch
  return function press(elapsed) {
    const tap = taps.find(({contact}) => Math.abs(elapsed - contact) < 1)
    if (!tap) {
      finger.hidden = true
      return false
    }
    const {contact, saving} = tap
    const dt = elapsed - contact
    const approach = saving ? 0.76 : 0.91
    const retreat = saving ? 0.85 : 0.69
    if (dt < -approach || dt > retreat) {
      finger.hidden = true
      return false
    }
    // Follow the phone on the way in. Hold the contact point as the screen
    // changes, then open the wrist along a different arc on the way out.
    if (dt < 0.10 || touch?.contact !== contact) {
      const scene = shot.getBoundingClientRect()
      const target = button.getBoundingClientRect()
      touch = {
        contact,
        x: ((target.left + target.width / 2 - scene.left) / scene.width) * 100,
        y: ((target.top + target.height / 2 - scene.top) / scene.height) * 100,
      }
    }
    const away = dt < 0 ? ease(-0.02, -approach, dt) : ease(0.09, retreat, dt)
    const arc = Math.sin(Math.PI * away) * (dt < 0 ? 1 : -1)
    const roll = (saving ? -9 : -5) + away * 15 + 6 * arc
    const contactScale = 1 - 0.045 * Math.exp(-(((dt - 0.03) / 0.09) ** 2))
    finger.hidden = false
    finger.style.left = touch.x - 1.1 + away * (saving ? 16 : 12) + 3.4 * arc + '%'
    finger.style.top = touch.y - 2.25 + away * 38 - arc + '%'
    finger.style.transform = 'rotate(' + roll + 'deg) scale(' + contactScale + ')'
    return dt >= -0.03 && dt < 0.11
  }
}
