export type Phase = 'ready' | 'recording' | 'transcribing' | 'reviewing'

interface PhoneFrame {
  topic: string
  question: string
  transcript: string
  phase: Phase
  hasAnswers: boolean
  seconds: number
  amplitude: number
  pressing: boolean
}

// The hand targets the actual button, even when the review dock changes width.
export function createPhone(root: HTMLElement) {
  const button = root.querySelector<HTMLButtonElement>('.mic')!
  const subject = root.querySelector('.subject')!
  const prompt = root.querySelector('h2')!
  const draft = root.querySelector('.draft')!
  const clock = root.querySelector('time')!

  function setText(element: Element, text: string) {
    if (element.textContent !== text) element.textContent = text
  }

  function show({ topic, question, transcript, phase, hasAnswers, seconds, amplitude, pressing }: PhoneFrame) {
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

  function playback(label: string, playing: boolean) {
    button.setAttribute('aria-label', label)
    root.toggleAttribute('data-playing', playing)
  }

  return { button, show, playback }
}
