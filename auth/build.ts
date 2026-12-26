import {mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {clients} from './clients.ts'

const dist = new URL('./dist/', import.meta.url)
rmSync(dist, {recursive: true, force: true})
mkdirSync(dist)
for (const [name, metadata] of Object.entries(clients)) {
  writeFileSync(new URL(name + '.json', dist), JSON.stringify(metadata, null, 2) + '\n')
}
