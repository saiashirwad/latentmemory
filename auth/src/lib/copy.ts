// Each walk has ten lines: the agent asks, eight spoken lines, then the agent replies.
export const uses = [
  {
    id: 'ahead',
    tab: 'Think ahead',
    headline: 'Your agent prompts you.',
    line: 'Pin a decision, talk it through while walking, and your agent reads it.',
    walk: [
      'Retry failed webhooks inline or queue them?',
      'Inline feels simpler at first.',
      'What if their endpoint hangs?',
      'Then our worker sits blocked.',
      'And a restart loses retries.',
      'Oh. Try once, queue failures.',
      'Put backoff in the queue.',
      'Dead letter after five tries.',
      'Done. Queue the failed webhooks.',
      'Read it. Updating the plan.',
    ],
  },
  {
    id: 'back',
    tab: 'Think back',
    headline: 'Can you still explain it?',
    line: 'Go for a walk and talk through something you learned, from memory.',
    walk: [
      'Why do long Postgres transactions cause bloat?',
      'Something about MVCC and vacuum.',
      'Updates leave dead tuples behind.',
      'Normally vacuum cleans them up.',
      'Why would vacuum skip them?',
      'Oh, a snapshot stays open.',
      'Vacuum can’t reclaim past it.',
      'So dead tuples pile up.',
      'Back. Think I got it.',
      'Right. Kept your whole explanation.',
    ],
  },
] as const
export type Use = (typeof uses)[number]
