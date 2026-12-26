// Both answers come from one continuous read. The quiet intervals in the
// finished mix give the walker time to review, save, and read the next card.
export const subject = 'Async Rust'
export const questions = [
  'Does dropping a Tokio JoinHandle cancel the task?',
  'Why can’t I hold a std mutex guard across .await in tokio::spawn?',
  'When would you use spawn_blocking instead of spawn?',
]

export const answers: [start: number, words: string][][] = [
  [
    [0.40, 'Um, my first thought was yes.'],
    [4.04, 'Wait, I did this with a timeout last week.'],
    [7.75, 'The request kept running.'],
    [9.89, 'Oh, right.'],
    [10.74, 'Dropping the handle just detaches the task.'],
    [13.68, 'Tokio still owns it.'],
    [15.42, 'So if I actually want to stop it,'],
    [17.23, 'I’d keep the handle, call abort,'],
    [19.87, 'and then await it to see how it finished.'],
  ],
  [
    [0.55, 'Oh, I ran into this with that job queue.'],
    [3.79, 'Um…'],
    [5.68, 'When the task wakes up,'],
    [7.03, 'it might be on a different thread.'],
    [9.53, 'That’s why the future has to be Send.'],
    [12.76, 'And the guard I get from the standard library isn’t.'],
    [15.48, 'So I’d pop the job inside a little block.'],
    [19.39, 'That drops the guard before I await anything.'],
  ],
]

// Dry voice sampled every 50 ms. Footsteps never move the jaw or mic rings.
const speech = [
  '000000004affffffa8432100000000123bb33677fdec1a98658673334adfd96a9974210000000000476fd9741000012222100007b70ff45fcb5da60889ceeccc768b98943986130010000000000117bb60a4cc99508a904a66cfc63112000000000005ffffeabafff9410029eab0cdee834dfffaa63c8930703587bb4a97812075d9a9a911011110009ff53fffdaaf81affec8430000000000005fdfeed4decc6bacb99dbcef8a8cb94298000bcd3268e02a835ffff7ba800111100a7cb9b0c740ffdb98000007efdefffffc38d6eff9c35add7a8da85323a535b82000000000000000000000',
  '00000000000afffeddecbddced9742a9a4677306d998a10685565431000000000000000000017cecedbda83100000000000000000000000001cfee199ebbb33ec64b9b860100886bacdd23dddbc68935723257ea87240000000000000000008db672fcb77356f98ac98c896145acbd9d9733310000000000000000000000000afea00cdbcdbeb4ca332ebcd4dcc9e9ed8dd65daa9716ecb85572019cccacbbbaaa500000000ba405bbab706babeac8769be99b8c8c6a51a9bde76235000111100002bc42afbd65c4c7aaa9437656ffdab9999ed9965314431000000000000000000000000000',
]
export function voiceLevel(t: number, answer: number) {
  const pos = t * 20,
    i = Math.floor(pos),
    f = pos - i
  const sample = (n: number) => parseInt(speech[answer][n] || '0', 16) / 15
  return ((1 - f) * sample(i) + f * sample(i + 1) + sample(i - 1) + sample(i + 1)) / 3
}
