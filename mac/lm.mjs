#!/usr/bin/env node
import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {runCLI, runMCP} from './agent.mjs'
import {buildSpeechHost, simulatorSpeech} from './simulator.mjs'
import {openStore} from './store.mjs'
import {pairingToken, serve, tailnetIP} from './sync.mjs'

const help = `Usage  node mac/lm.mjs <command>

  serve [--tailscale] [--simulator-speech]   Start the sync daemon
  install [--tailscale] [--simulator-speech] | uninstall  Manage login service
  pair [--copy]                          Print pairing details or copy an invitation
  mcp                                    Start the agent server over stdio
  notebooks                              List notebooks
  find [--query TEXT] [--notebook NAME]  Search cards
  add --prompt TEXT [--notebook NAME] [--context TEXT]
  sessions                               List walks, newest first
  review [--session-id ID] [--card-id ID] [--pending]
  assess --attempt-id ID --feedback TEXT`

process.umask(0o077)
const home = resolve(process.env.LM_HOME || join(homedir(), 'Library/Application Support/LatentMemory'))
const port = Number(process.env.LM_PORT ?? 8787)

async function main([command, ...args]) {
  if (!command || command === '--help' || command === 'help') return console.log(help)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid LM_PORT')
  mkdirSync(home, {recursive: true, mode: 0o700})
  if (command === 'pair') {
    const {values} = parseArgs({args, options: {copy: {type: 'boolean'}}})
    const token = pairingToken(home)
    const ip = await tailnetIP()
    const server = `http://${ip ?? '127.0.0.1'}:${port}`
    if (!ip) console.error('Tailscale unavailable. Loopback pairing works only on this Mac and Simulator.')
    if (values.copy) {
      const input = 'latentmemory://pair?' + new URLSearchParams({server, token})
      execFileSync('/usr/bin/pbcopy', {input})
      console.log('Copied a private pairing link for ' + server)
    } else {
      console.log(`Server  ${server}\nToken   ${token}`)
    }
    return
  }
  if (command === 'install' || command === 'uninstall') {
    const {values} = parseArgs({args, options: {tailscale: {type: 'boolean'}, 'simulator-speech': {type: 'boolean'}}})
    const {launchAgent} = await import('./launchd.mjs')
    if (command === 'install' && values['simulator-speech']) buildSpeechHost()
    return launchAgent({speech: values['simulator-speech'], install: command === 'install', tailscale: values.tailscale, home, port})
  }
  const store = openStore(join(home, 'memory.sqlite'))
  if (command === 'serve') {
    const {values} = parseArgs({args, options: {tailscale: {type: 'boolean'}, 'simulator-speech': {type: 'boolean'}}})
    return serve(store, pairingToken(home), port, values.tailscale, values['simulator-speech'] ? simulatorSpeech : null)
  }
  try {
    if (command === 'mcp') return await runMCP(store)
    console.log(JSON.stringify(runCLI(store, command, args), null, 2))
  } finally {
    store.close()
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
