import {Schema} from 'effect'

export const Text = Schema.NonEmptyString.check(Schema.isPattern(/\S/), Schema.isPattern(/^[^\0]*$/))
const Timestamp = Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/),
  Schema.makeFilter(value => Number.isFinite(Date.parse(value))))
const base = {id: Text, createdAt: Timestamp}
export const study = {
  hint: Schema.optionalKey(Text.annotate({description: 'A small nudge in Markdown. Optional fenced mermaid diagrams. Avoid giving away the answer.'})),
  answer: Schema.optionalKey(Text.annotate({description: 'Reference answer in Markdown, including optional fenced mermaid diagrams. Omit for open-ended prompts.'})),
}
export type Study = Pick<typeof Card.Type, keyof typeof study>

// SQL represents an absent field as NULL. Omit it from both Space writes and agent results.
export function withStudy<T extends Record<string, unknown>>(row: T) {
  const {hint, answer, ...fields} = row
  return {...fields, ...(hint == null ? {} : {hint}), ...(answer == null ? {} : {answer})}
}

export const Card = Schema.Struct({...base, ...study, notebook: Text, prompt: Text, context: Schema.String})
export const Attempt = Schema.Struct({...base, sessionId: Text, cardId: Text, transcript: Text})
export const Assessment = Schema.Struct({...base, attemptId: Text, feedback: Text})
export const Question = Schema.Struct({
  ...base, ...study, notebook: Text, threadId: Text, prompt: Text, quote: Text, reason: Text, brief: Schema.String,
})
// A receipt is keyed by the reply it acknowledges. A resolution is keyed
// by the other question that reply covers. Neither duplicates a transcript.
export const Receipt = Schema.Struct(base)
export const Resolution = Schema.Struct({...base, attemptId: Text})
export const tables = {
  cards: Card, attempts: Attempt, assessments: Assessment,
  questions: Question, replies: Attempt, receipts: Receipt, resolutions: Resolution,
}
export type Table = keyof typeof tables
export type Row = (typeof tables)[Table]['Type']

export type Publish = (kind: Exclude<Table, 'attempts' | 'replies'>, row: Row) => void

export class InputError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
