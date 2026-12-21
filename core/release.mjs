import { verifyEvent } from 'nostr-tools/pure'

export const RELEASE_KIND = 30078
export const RELEASE_TAG = 'telepatty:github-pages:stable:v1'
export const RELEASE_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://offchain.pub',
]

export function validPublisher(key) {
  return typeof key === 'string' && /^[0-9a-f]{64}$/.test(key)
}

export function releaseTemplate(sequence, version, commit) {
  if (!Number.isSafeInteger(sequence) || sequence < 1 ||
    typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version) ||
    typeof commit !== 'string' || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error('Invalid release metadata')
  }
  return {
    kind: RELEASE_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags: [['d', RELEASE_TAG]],
    content: JSON.stringify({ sequence, version, commit }),
  }
}

export function readRelease(raw, publisher, current) {
  if (!validPublisher(publisher) || !Number.isSafeInteger(current) || current < 0 || !raw) return null
  try {
    const { id, pubkey, kind, created_at, tags, content, sig } = raw
    if (kind !== RELEASE_KIND || pubkey !== publisher ||
      typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id) ||
      typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig) ||
      !Number.isSafeInteger(created_at) || created_at <= 0 || created_at > Date.now() / 1000 + 600 ||
      !Array.isArray(tags) || tags.length !== 1 || !Array.isArray(tags[0]) ||
      tags[0].length !== 2 || tags[0][0] !== 'd' || tags[0][1] !== RELEASE_TAG ||
      typeof content !== 'string' || content.length > 200) return null
    const { sequence, version, commit } = JSON.parse(content)
    if (sequence <= current || releaseTemplate(sequence, version, commit).content !== content) return null
    const event = { id, pubkey, kind, created_at, tags, content, sig }
    return verifyEvent(event) ? { sequence, version, event } : null
  } catch {
    return null
  }
}
