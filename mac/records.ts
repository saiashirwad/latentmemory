import {Schema} from 'effect'

export const Text = Schema.NonEmptyString.check(Schema.isPattern(/\S/), Schema.isPattern(/^[^\0]*$/))
const Timestamp = Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/),
  Schema.makeFilter(value => Number.isFinite(Date.parse(value))))
const base = {id: Text, createdAt: Timestamp}
export const Card = Schema.Struct({...base, notebook: Text, prompt: Text, context: Schema.String})
export const Attempt = Schema.Struct({...base, sessionId: Text, cardId: Text, transcript: Text})
export const Assessment = Schema.Struct({...base, attemptId: Text, feedback: Text})
export const tables = {cards: Card, attempts: Attempt, assessments: Assessment}
export type Table = keyof typeof tables
export type Row = (typeof tables)[Table]['Type']

export class InputError extends Error {
  readonly status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
