import { nip44 } from 'nostr-tools'
import { bytesToHex } from './crypto'

export async function pushHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return bytesToHex(new Uint8Array(digest))
}

// A direction-specific capability. No Nostr identifier or conversation key leaves the browser.
export async function pushToken(sk: Uint8Array, peer: string, recipient: string): Promise<string> {
  const shared = nip44.v2.utils.getConversationKey(sk, peer)
  return pushHash('telepatty:push:v1:' + recipient + ':' + bytesToHex(shared))
}
