import {execFileSync} from 'node:child_process'
import {X509Certificate} from 'node:crypto'
import {join} from 'node:path'
import {Effect} from 'effect'
import {InputError} from './records.ts'

interface Device {
  hardwareProperties: {deviceType: string, reality: string, udid: string}
  connectionProperties: {tunnelState: string}
}

const original = 'dev.texoport.latentmemory'

function devicectl(...args: string[]) {
  return JSON.parse(execFileSync('xcrun', ['devicectl', ...args, '--quiet', '--json-output', '-', '--timeout', '15'],
    {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024})).result
}

export function chooseDevice(devices: Device[], requested?: string) {
  const phones = devices.filter(({hardwareProperties: hw, connectionProperties: connection}) =>
    hw.reality === 'physical' && hw.deviceType === 'iPhone' && connection.tunnelState === 'connected'
    && (!requested || requested === hw.udid))
  if (!phones.length) throw new InputError('Connect and unlock your iPhone. Trust this Mac and enable Developer Mode.')
  if (phones.length !== 1) throw new InputError('Several phones connected. Use lm iphone --device UDID.')
  return phones[0].hardwareProperties.udid
}

function signingTeam() {
  const ids = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], {encoding: 'utf8'})
  const certificates = execFileSync('security', ['find-certificate', '-a', '-c', 'Apple Development', '-p'], {encoding: 'utf8'})
  const teams = new Set<string>()
  for (const pem of certificates.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? []) {
    const certificate = new X509Certificate(pem)
    const team = /^OU=([A-Z0-9]{10})$/m.exec(certificate.subject)?.[1]
    if (team && ids.includes(certificate.fingerprint.replaceAll(':', ''))) teams.add(team)
  }
  if (teams.size !== 1) throw new InputError('Sign in to Xcode and use lm iphone --team TEAM_ID to select your development team.')
  return Array.from(teams)[0]
}

export function chooseBundle(team: string, installed: string[], requested?: string) {
  if (requested) return requested
  if (installed.includes(original)) return original
  return 'app.latentmemory.t' + team.toLowerCase()
}

// A separate command keeps setup safe to repeat while the phone is away.
// An in-place installation preserves the sandbox and existing Keychain entries.
export const installIPhone = Effect.fn('installIPhone')(function*(options: {
  device?: string, team?: string, bundleId?: string,
}) {
  const device = yield* Effect.try(() => chooseDevice(devicectl('list', 'devices').devices, options.device))
  const team = yield* Effect.try(() => options.team || signingTeam())
  const bundleId = yield* Effect.try(() => {
    const apps: {bundleIdentifier: string}[] = devicectl('device', 'info', 'apps', '--device', device).apps
    return chooseBundle(team, apps.map(a => a.bundleIdentifier), options.bundleId)
  })
  if (!/^[A-Z0-9]{10}$/.test(team) || !/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(bundleId)) {
    return yield* Effect.fail(new InputError('Check the development team and app bundle ID.'))
  }
  const root = join(import.meta.dirname, '..')
  const output = join(root, '.build/iphone')
  const app = join(output, 'Build/Products/Release-iphoneos/LatentMemory.app')
  const run = (name: string, args: string[]) => Effect.try(() =>
    execFileSync(name, args, {cwd: root, stdio: ['ignore', 'inherit', 'inherit']}))
  yield* run('xcodebuild', ['-quiet', '-project', 'LatentMemory.xcodeproj', '-scheme', 'LatentMemory',
    '-configuration', 'Release', '-destination', 'platform=iOS,id=' + device, '-derivedDataPath', output,
    '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration',
    'DEVELOPMENT_TEAM=' + team, 'PRODUCT_BUNDLE_IDENTIFIER=' + bundleId, 'build'])
  yield* run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', device, app, '--timeout', '90'])
  yield* run('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', device, bundleId, '--timeout', '30'])
})
