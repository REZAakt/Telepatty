import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'

if (process.env.CI || !process.stdout.isTTY) throw new Error('Run locally in a private terminal')
const secret = generateSecretKey()
console.log('Actions variable TELEPATTY_RELEASE_PUBKEY:', getPublicKey(secret))
console.log('Actions secret TELEPATTY_RELEASE_SECRET:', Buffer.from(secret).toString('hex'))
