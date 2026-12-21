import { expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { readRelease, releaseTemplate } from './release.mjs'

const secret = generateSecretKey()
const publisher = getPublicKey(secret)
const template = releaseTemplate(28, '0.1.4', 'a'.repeat(40))
const signed = finalizeEvent({ ...template }, secret)

it('accepts only a newer signed deployment, including builds with the same version', () => {
  const cached = JSON.parse(JSON.stringify(signed))
  expect(readRelease(cached, publisher, 27)).toMatchObject({ sequence: 28, version: '0.1.4' })
  expect(readRelease(cached, publisher, 28)).toBeNull()
  expect(readRelease(cached, publisher, 29)).toBeNull()
  expect(readRelease(cached, '', 27)).toBeNull()
})

it('does not trust a relay, another signer, or a mutated previously verified event', () => {
  expect(readRelease(finalizeEvent({ ...template }, generateSecretKey()), publisher, 27)).toBeNull()
  const replacement = releaseTemplate(29, '0.1.4', 'a'.repeat(40))
  expect(readRelease({ ...signed, content: replacement.content }, publisher, 27)).toBeNull()
  expect(readRelease({ ...signed, sig: '0'.repeat(128) }, publisher, 27)).toBeNull()
})

it('rejects signed links, unrelated announcements, invalid numbers and future events', () => {
  for (const change of [
    { content: JSON.stringify({ ...JSON.parse(template.content), url: 'https://example.org' }) },
    { content: JSON.stringify({ ...JSON.parse(template.content), sequence: 28.5 }) },
    { tags: [['d', 'other']] }, { kind: 1 }, { created_at: template.created_at + 3600 },
  ]) {
    expect(readRelease(finalizeEvent({ ...template, ...change }, secret), publisher, 27)).toBeNull()
  }
})
