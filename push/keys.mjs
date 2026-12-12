import { generateKeyPairSync } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

if (!existsSync('.dev.vars')) {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const jwk = privateKey.export({ format: 'jwk' })
  writeFileSync('.dev.vars', "VAPID_PRIVATE='" + JSON.stringify(jwk) + "'\n", { flag: 'wx', mode: 0o600 })
}
const match = readFileSync('.dev.vars', 'utf8').match(/^VAPID_PRIVATE='(.+)'$/m)
let key
try { key = JSON.parse(match?.[1]) } catch { throw new Error('Cannot read VAPID_PRIVATE in .dev.vars') }
const encoded = Buffer.concat([Buffer.from([4]), Buffer.from(key.x, 'base64url'), Buffer.from(key.y, 'base64url')])
console.log('TELEPATTY_PUSH_KEY=' + encoded.toString('base64url'))
