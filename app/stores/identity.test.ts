import 'fake-indexeddb/auto'
import { createPinia, setActivePinia } from 'pinia'
import { expect, it } from 'vitest'
import { setDb, TelepattyDb } from '~~/core/db'
import { useIdentityStore } from './identity'

it('can start again after disabling the passphrase lock and reloading', async () => {
  const db = new TelepattyDb('identity-remove-lock-test')
  setDb(db)
  setActivePinia(createPinia())
  try {
    const identity = useIdentityStore()
    const { pk, sk } = await identity.create('Test')
    await identity.setLock('test passphrase')
    expect((await db.identity.get('me'))?.sk).toBe('')
    identity.lockNow()
    expect(identity.ready).toBe(false)
    expect(await identity.unlock('test passphrase')).toBe(true)
    await identity.removeLock()

    setActivePinia(createPinia())
    const reloaded = useIdentityStore()
    await reloaded.bootstrap()
    expect(reloaded).toMatchObject({ pk, skHex: sk, ready: true, hasLock: false })
  } finally {
    setDb(null)
    await db.delete()
  }
})
