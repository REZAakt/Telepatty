import 'fake-indexeddb/auto'
import { createPinia, setActivePinia } from 'pinia'
import { expect, it } from 'vitest'
import { setDb, TelepattyDb } from '~~/core/db'
import { useContactsStore } from './contacts'

it('saves relay addresses from a reactive request and keeps them when renaming the friend', async () => {
  const db = new TelepattyDb('contacts-relay-test')
  const pk = 'a'.repeat(64)
  const relays = ['wss://example.test']
  setDb(db)
  setActivePinia(createPinia())
  try {
    const contacts = useContactsStore()
    await contacts.addRequest(pk, 'Friend', 'in', relays)
    await contacts.ensureFriend(pk, 'Friend', contacts.incomingRequests[0]?.relays)
    await contacts.rename(pk, 'New name')
    expect(await db.friends.get(pk)).toMatchObject({ nickname: 'New name', relays })
  } finally {
    setDb(null)
    await db.delete()
  }
})
