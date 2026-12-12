import { expect, it } from 'vitest'
import { generateIdentity } from './crypto'
import { pushHash, pushToken } from './push'

it('derives a matching opaque route only for the intended direction and peer', async () => {
  const a = generateIdentity()
  const b = generateIdentity()
  const c = generateIdentity()
  const token = await pushToken(a.sk, b.pk, b.pk)
  expect(token).toMatch(/^[a-f0-9]{64}$/)
  expect(await pushToken(b.sk, a.pk, b.pk)).toEqual(token)
  expect(await pushToken(b.sk, a.pk, a.pk)).not.toEqual(token)
  expect(await pushToken(c.sk, b.pk, b.pk)).not.toEqual(token)
  expect(await pushHash(token)).not.toEqual(token)
})
