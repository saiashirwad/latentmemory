// Think ahead has two scripts for the same scene. /product shows the second one.
const ahead = {
  id: 'ahead',
  tab: 'Think ahead',
  headline: 'Your agent prompts you.',
  line: 'Pin a decision, talk it through while walking, and your agent reads it.',
  mutters: ['Hmm, not sure.', 'Let me think about this.'],
  leave: 'Going for a quick walk.',
  stroll: 'Feels good out here.',
  sky: 'What a clear sky.',
  bird: 'Hey there, little bird.',
  idea: 'Wait, that’s a thought.',
  // The question he settles. The other three wait for another walk.
  answers: [3],
} as const

export const engineering = {
  ...ahead,
  questions: [
    'Paginate with cursors or offsets?',
    'Rate limit per user or IP?',
    'Run migrations on boot or deploy?',
    'Retry failed webhooks inline or queue them?',
  ],
  // The bird leaves and comes back, which is what gives him the idea.
  returns: true,
  ramble: [
    'It left and came back later.',
    'Instead of standing there waiting.',
    'Maybe wait and retry inline, uh…',
    'no, that ties up the worker.',
    'Try once, and if it fails,',
    'queue it for later instead.',
    'With longer waits each time.',
  ],
  home: 'I’m done. Figured it out.',
  reply: 'Got your notes. Ready to continue.',
} as const

export const product = {
  ...ahead,
  questions: [
    'Keep the audio after transcribing?',
    'Cap how many questions pile up?',
    'Show question text while walking?',
    'Should the app send reminders?',
  ],
  returns: false,
  ramble: [
    'It just sings when it wants.',
    'Nobody pings it to start.',
    'Maybe one quiet reminder, uh…',
    'no, wait, even that feels pushy.',
    'Better with no reminders at all.',
    'The questions just wait quietly.',
    'Until I start a walk.',
  ],
  home: 'No reminders. Wait until I walk.',
  reply: 'Got it. No reminders, noted.',
} as const

export const back = {
  id: 'back',
  tab: 'Think back',
  headline: 'Can you still explain it?',
  line: '',
  // Hours into a document, he saves the hard parts to explain later.
  studying: [
    'Okay, transaction bloat makes sense.',
    'This Raft part is still fuzzy.',
    'Save both for my walk.',
  ],
  leave: 'Can I explain this from memory?',
  // On the walk his phone asks, he presses record, and he explains it from memory.
  recalls: [
    {
      question: 'Why do long Postgres transactions cause bloat?',
      spoken: [
        'Uh, something with MVCC, right?',
        'Long transactions hold an old snapshot.',
        'So vacuum can’t reclaim dead tuples.',
      ],
    },
    {
      question: 'How does Raft prevent split brain?',
      spoken: [
        'Hmm, it needs a majority, right?',
        'Each node votes once per term.',
        'What if the old leader disconnects…',
      ],
    },
  ],
  home: 'I think I understand it all. Can you go through my notes?',
  // One thing he knows, and one worth another look.
  replies: [
    'You clearly understand why long transactions cause bloat.',
    'Revisit Raft split brain. You trailed off on a disconnected old leader.',
  ],
} as const

export type Use = typeof engineering | typeof product | typeof back
