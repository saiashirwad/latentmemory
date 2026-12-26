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
    [0.59, 'Um, my first thought was yes.'],
    [3.99, 'Wait, I did this with a timeout last week.'],
    [7.58, 'The request kept running.'],
    [10.0, 'Oh, right.'],
    [10.78, 'Dropping the handle just detaches the task.'],
    [13.47, 'Tokio still owns it.'],
    [15.04, 'So if I actually want to stop it,'],
    [17.14, 'I’d keep the handle, call abort,'],
    [19.54, 'and then await it to see how it finished.'],
  ],
  [
    [0.46, 'Oh, I ran into this with that job queue.'],
    [4.76, 'Um…'],
    [5.91, 'When the task wakes up,'],
    [7.57, 'it might be on a different thread.'],
    [9.83, 'That’s why the future has to be Send.'],
    [12.56, 'And the guard I get from the standard library isn’t.'],
    [16.16, 'So I’d pop the job inside a little block.'],
    [19.28, 'That drops the guard before I await anything.'],
  ],
]

// Dry voice sampled every 50 ms. Footsteps never move the jaw or mic rings.
const speech = [
  '00000000000049cddca97300000000005aa21efd350ffff2039bdb94310000037dfffe465443000012afd7112100000000006db46ff36f736a69129bb87bfff724adb21102564100000000004a8d214ff4314a1026fffa731100000000000000000000000cffebcffb96000011fff1896d5adea7986159323415cd424412328ff91120000000002ff31cea5437cbbcdfc534200000000001bc98fffff122acacf8042233fff10798100000001ba128a11b98b9646654000000024fffef538aaa50000000018a6ffc6795fffe994000163557986ff86017b64122100000000000000000000000',
  '0000000003fffffeb7200000000affdfeabba2792ac65520b603ea315dffa112165532200000000000000000000000008cba87751000000000000001efef3337ffe44013bd3243ff920000005c878dea3329abab87630b612862016ca410000000000005ffb55ee58119705988844352452568b621100000000000001b9bc26fffffe54288413cbc400118664342cb88a337989237775228743321000000000000026cd9cfd102ff501c43aeeff510388658cb5a679a7207ffb20000000000001ff42cff0339729ffffe8000026318eeda9a79ff404677303221000000000000000000000000',
]
export function voiceLevel(t: number, answer: number) {
  const pos = t * 20,
    i = Math.floor(pos),
    f = pos - i
  const sample = (n: number) => parseInt(speech[answer][n] || '0', 16) / 15
  return ((1 - f) * sample(i) + f * sample(i + 1) + sample(i - 1) + sample(i + 1)) / 3
}
