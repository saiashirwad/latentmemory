// All times are in seconds relative to the start of one answer.
export const stop = 22.46
export const review = 23.08
export const save = 26.77
export const next = save + 0.12
export const round = 31.2

export function ease(from, to, t) {
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)))
  return u * u * (3 - 2 * u)
}

// Heel strikes in recall.mp3. The walk slows down during review.
// Include the neighboring footfalls when interpolating across a new question.
export const contacts = [
  0.27, 0.87, 1.49, 2.09, 2.70, 3.34, 4.00, 4.64, 5.26, 5.85,
  6.43, 7.04, 7.65, 8.29, 8.93, 9.60, 10.25, 10.88, 11.51, 12.10,
  12.67, 13.25, 13.82, 14.41, 14.99, 15.56, 16.16, 16.75, 17.34, 17.94,
  18.52, 19.12, 19.73, 20.35, 20.97, 21.60, 22.29, 23.04, 23.81, 24.59,
  25.38, 26.14, 26.87, 27.56, 28.22, 28.85, 29.46, 30.07, 30.76,
]

export function steps(elapsed) {
  const cycle = Math.floor(elapsed / round)
  const t = elapsed - cycle * round
  let i = 0
  while (i < contacts.length && contacts[i] < t) i++
  const left = contacts[i - 1] ?? contacts.at(-1) - round
  const right = contacts[i] ?? contacts[0] + round
  return cycle * contacts.length + i - 1 + (t - left) / (right - left)
}
