// Only this adapter knows about the screen's DOM. The hand just needs
// the current primary button to aim a tap, regardless of the dock layout.
export function createPhone(root) {
  const find = selector => root.querySelector(selector)
  const button = find('.mic')
  const subject = find('.subject')
  const prompt = find('h2')
  const draft = find('.draft')
  const clock = find('time')
  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text
  }
  function show({ topic, question, transcript, phase, hasAnswers, seconds, amplitude, pressing }) {
    if (root.dataset.phase !== phase) root.dataset.phase = phase
    root.toggleAttribute('data-has-answers', hasAnswers)
    root.toggleAttribute('data-pressing', pressing)
    setText(subject, topic)
    setText(prompt, question)
    setText(draft, transcript)
    if (phase === 'recording') {
      setText(clock, '00:' + String(Math.floor(seconds)).padStart(2, '0'))
      button.style.setProperty('--amp', amplitude.toFixed(2))
    }
  }
  function playback(label, playing) {
    button.setAttribute('aria-label', label)
    root.toggleAttribute('data-playing', playing)
  }
  return { button, show, playback }
}
