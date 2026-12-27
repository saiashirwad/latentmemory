// Both walks start with four questions at the desk. `answers` are the ones settled by the time he's home.
export const uses = [
  {
    id: 'ahead',
    tab: 'Think ahead',
    headline: 'Your agent prompts you.',
    line: 'Pin a decision, talk it through while walking, and your agent reads it.',
    questions: [
      'Paginate with cursors or offsets?',
      'Rate limit per user or IP?',
      'Run migrations on boot or deploy?',
      'Retry failed webhooks inline or queue them?',
    ],
    answers: [3],
    mutters: ['Hmm, not sure.', 'Let me think about this.'],
    leave: 'Going for a quick walk.',
    // An idea arrives on the way, so he takes his phone out and records it.
    stroll: 'Feels good out here.',
    idea: 'Oh, wait a second.',
    thoughts: [
      'Maybe try it once inline?',
      'If that fails, queue it.',
      'Then retry with exponential backoff.',
    ],
    sky: 'What a clear sky.',
    settled: 'Okay, that makes sense now.',
    home: 'I’m done. Figured it out.',
    reply: 'Got your notes. Ready to continue.',
  },
  {
    id: 'back',
    tab: 'Think back',
    headline: 'Can you still explain it?',
    line: 'Go for a walk and talk through something you learned, from memory.',
    questions: [
      'Why do LSM trees need compaction?',
      'How does Raft prevent split brain?',
      'Why does TCP need slow start?',
      'Why do long Postgres transactions cause bloat?',
    ],
    answers: [1, 3],
    mutters: ['Okay, I think I get this.'],
    leave: 'Let’s see if I can recall it.',
    // His phone asks, he presses record, and he explains it from memory.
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
          'So only one candidate can win.',
        ],
      },
    ],
    settled: 'Nice, that’s really clear now.',
    home: 'I’m back. Got both straight now.',
    reply: 'Got it. I kept your reasoning.',
  },
] as const
export type Use = (typeof uses)[number]
