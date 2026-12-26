// Copies src/shared/ and the flight test vectors to the server repo next door, so both sides run
// the same flight code. `npm run sync` after every change; `npm test` fails while they differ.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const here = fileURLToPath(new URL('..', import.meta.url))
const there = join(here, '..', 'Jet-clash-backend')
mkdirSync(join(there, 'src/shared'), { recursive: true })
for (const f of readdirSync(join(here, 'src/shared'))) copyFileSync(join(here, 'src/shared', f), join(there, 'src/shared', f))
copyFileSync(join(here, 'test/flight-vectors.json'), join(there, 'test/flight-vectors.json'))
console.log('shared code copied to', there)
