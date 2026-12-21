import { readFile } from 'node:fs/promises'
import { SimplePool, finalizeEvent, getPublicKey } from 'nostr-tools'
import { RELEASE_RELAYS, readRelease, releaseTemplate, validPublisher } from '../core/release.mjs'

const publisher = process.env.TELEPATTY_RELEASE_PUBKEY
const secret = process.env.TELEPATTY_RELEASE_SECRET
if (!validPublisher(publisher) || !validPublisher(secret)) {
  throw new Error('Set TELEPATTY_RELEASE_PUBKEY and TELEPATTY_RELEASE_SECRET to a dedicated release key pair')
}
const key = Buffer.from(secret, 'hex')
if (getPublicKey(key) !== publisher) throw new Error('Release signer does not match the public key')
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const sequence = Number(process.env.TELEPATTY_RELEASE_NUMBER)
const event = finalizeEvent(releaseTemplate(sequence, version, process.env.TELEPATTY_RELEASE_COMMIT), key)
if (!readRelease(event, publisher, sequence - 1)) throw new Error('Invalid release announcement')

const pool = new SimplePool()
try {
  const results = await Promise.allSettled(pool.publish(RELEASE_RELAYS, event, { maxWait: 10_000 }))
  const accepted = results.filter(result => result.status === 'fulfilled').length
  if (!accepted) throw new Error('No relay acknowledged the release')
  console.log(`Release #${sequence}: ${accepted}/${results.length} relay acknowledgements`)
} finally {
  pool.destroy()
}
