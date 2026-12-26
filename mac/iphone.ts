import {X509Certificate} from 'node:crypto'
import {join} from 'node:path'
import {ByteSize, Cause, Effect, Schema} from 'effect'
import {runCommand} from './command.ts'
import {InputError} from './records.ts'

const Device = Schema.Struct({
  hardwareProperties: Schema.Struct({deviceType: Schema.String, reality: Schema.String, udid: Schema.String}),
  connectionProperties: Schema.Struct({tunnelState: Schema.String}),
})
const decodeDevices = Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({
  result: Schema.Struct({devices: Schema.Array(Device)}),
})))

// Keep the installed identity stable across releases.
export const bundleId = 'dev.texoport.latentmemory.space'

export function chooseDevice(devices: readonly (typeof Device.Type)[], requested?: string) {
  const phones = devices.filter(({hardwareProperties: hw, connectionProperties: connection}) =>
    hw.reality === 'physical' && hw.deviceType === 'iPhone' && connection.tunnelState === 'connected'
    && (!requested || requested === hw.udid))
  if (!phones.length) throw new InputError('Connect and unlock your iPhone. Trust this Mac and enable Developer Mode.')
  if (phones.length !== 1) throw new InputError('Several phones connected. Use lm iphone --device UDID.')
  return phones[0].hardwareProperties.udid
}

function signingTeam(ids: string, certificates: string) {
  const teams = new Set<string>()
  for (const pem of certificates.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? []) {
    const certificate = new X509Certificate(pem)
    const team = /^OU=([A-Z0-9]{10})$/m.exec(certificate.subject)?.[1]
    if (team && ids.includes(certificate.fingerprint.replaceAll(':', ''))) teams.add(team)
  }
  if (teams.size !== 1) throw new InputError('Sign in to Xcode and use lm iphone --team TEAM_ID to select your development team.')
  return Array.from(teams)[0]
}

export const installIPhone = Effect.fn('installIPhone')(function*(options: {
  device?: string, team?: string,
}) {
  const list = yield* runCommand('xcrun', ['devicectl', 'list', 'devices', '--quiet', '--json-output', '-', '--timeout', '15'],
    {limit: ByteSize.mebibytes(16)}).pipe(Effect.flatMap(decodeDevices))
  const device = yield* Effect.try(() => chooseDevice(list.result.devices, options.device))
  let team = options.team
  if (!team) {
    const ids = yield* runCommand('security', ['find-identity', '-v', '-p', 'codesigning'])
    const certificates = yield* runCommand('security', ['find-certificate', '-a', '-c', 'Apple Development', '-p'])
    team = yield* Effect.try(() => signingTeam(ids, certificates))
  }
  if (!/^[A-Z0-9]{10}$/.test(team)) {
    return yield* new InputError('Check the development team.')
  }
  const root = join(import.meta.dirname, '..')
  const output = join(root, '.build/iphone')
  const app = join(output, 'Build/Products/Release-iphoneos/LatentMemory.app')
  const run = (name: string, args: string[]) => runCommand(name, args, {cwd: root, inherit: true})
  yield* run('xcodebuild', ['-quiet', '-project', 'LatentMemory.xcodeproj', '-scheme', 'LatentMemory',
    '-configuration', 'Release', '-destination', 'platform=iOS,id=' + device, '-derivedDataPath', output,
    '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration',
    'DEVELOPMENT_TEAM=' + team, 'PRODUCT_BUNDLE_IDENTIFIER=' + bundleId, 'build'])
  yield* run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', device, app, '--timeout', '90'])
  yield* run('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', device, bundleId, '--timeout', '30'])
}, Effect.mapError(failure => {
  const error = Cause.isUnknownError(failure) ? failure.cause : failure
  return error instanceof InputError ? error : new InputError('Could not install the Spaces app. Check Xcode signing and device access.')
}))
