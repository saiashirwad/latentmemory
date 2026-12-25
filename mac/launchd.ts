import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'

const label = 'app.latentmemory.sync'

type Settings = {home: string, port: number, tailscale: boolean, speech?: boolean}

export function agentPlist({home, port, tailscale, speech}: Settings) {
  const script = fileURLToPath(new URL('./lm.ts', import.meta.url))
  const config = {
    Label: label,
    ProgramArguments: [process.execPath, script, JSON.stringify({Serve: {tailscale, simulator_speech: !!speech}})],
    EnvironmentVariables: {
      LM_HOME: home, LM_PORT: String(port),
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin:/opt/homebrew/bin:/Applications/Tailscale.app/Contents/MacOS',
    },
    KeepAlive: true,
    ThrottleInterval: 15,
    StandardErrorPath: join(home, 'sync.log'),
  }
  return execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', '-'], {
    input: JSON.stringify(config),
  })
}

export async function launchAgent(options: Settings & {install: boolean}) {
  const folder = join(homedir(), 'Library/LaunchAgents')
  const path = join(folder, label + '.plist')
  const domain = 'gui/' + process.getuid!()
  const service = domain + '/' + label
  const launchctl = '/bin/launchctl'
  if (options.install) {
    mkdirSync(folder, {recursive: true})
    const staging = path + '.' + process.pid
    writeFileSync(staging, agentPlist(options), {mode: 0o600, flag: 'wx'})
    renameSync(staging, path)
  }
  if (spawnSync(launchctl, ['print', service], {stdio: 'ignore'}).status === 0) {
    execFileSync(launchctl, ['bootout', service])
  }
  if (options.install) {
    // bootout returns before launchd has necessarily released the label.
    for (let tries = 0; ; tries++) {
      const result = spawnSync(launchctl, ['bootstrap', domain, path], {encoding: 'utf8'})
      if (result.status === 0) break
      if (result.status !== 5 || tries >= 8) throw result.error ?? new Error(result.stderr)
      await delay(250)
    }
    console.error(`Installed ${path}\nListener log  ${join(options.home, 'sync.log')}`)
  } else {
    rmSync(path, {force: true})
    console.error('Removed the LaunchAgent. Local answers, cards and pairing token are unchanged.')
  }
}
