import {ByteSize, Effect, Stream} from 'effect'
import {ChildProcess} from 'effect/process'

type Options = {cwd?: string, inherit?: boolean, limit?: ByteSize.ByteSize}

// A child can emit valid JSON and still exit unsuccessfully. Drain stdout
// while it runs and only hand the result to the caller after a clean exit.
export const runCommand = Effect.fnUntraced(function*(name: string, args: string[], options: Options = {}) {
  const child = yield* ChildProcess.make(name, args, {
    cwd: options.cwd, stdin: 'ignore', forceKillAfter: '2 seconds',
    stdout: options.inherit ? 'inherit' : 'pipe', stderr: options.inherit ? 'inherit' : 'ignore',
  })
  const output = child.stdout.pipe(
    Stream.limitBytes(options.limit ?? ByteSize.mebibytes(1), () => Stream.fail(new Error('Command output too large'))),
    Stream.decodeText(),
    Stream.mkString,
  )
  const [text, code] = yield* Effect.zip(output, child.exitCode, {concurrent: true})
  if (code !== 0) return yield* Effect.fail(new Error('Command exited with status ' + code))
  return text
}, Effect.scoped)
