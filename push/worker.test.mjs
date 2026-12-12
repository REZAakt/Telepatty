import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { generateKeyPairSync, createECDH, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { Queue, prepare, validSubscription, digest } from './queue.mjs'

const device = 'a'.repeat(64)
const topic = await digest('b'.repeat(64))
const event = 'c'.repeat(64)
const sub = {
  endpoint: 'https://web.push.apple.com/fake',
  keys: { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') },
}
const data = { device, subscription: sub, routes: [{ topic, muted: 0 }] }
const wake = { topic, event, ttl: 600 }
function create() {
  const db = new DatabaseSync(':memory:')
  const queue = new Queue((q,...args) => db.prepare(q).all(...args))
  assert.equal(queue.update('register', data, 0), 204)
  return queue
}

test('queue covers both orders of receipt and publish, plus retries of the same relay event', () => {
  for (const actions of [['seen','notify'], ['notify','seen']]) {
    const q = create()
    for (const action of actions) q.update(action, { ...wake, device }, 0)
    q.update('notify', wake, 500)
    assert.equal(q.due(6000).length, 0)
  }
  const q = create()
  q.update('notify', wake, 0)
  q.update('notify', wake, 500)
  assert.equal(q.due(4999).length, 0)
  const [job] = q.due(5000)
  assert.equal(job.topic, topic)
  q.finish(job, 503, 5000)
  assert.equal(q.due(6000).length, 0)
  q.finish(q.due(35000)[0], 201, 35000)
  q.update('notify', wake, 36000)
  assert.equal(q.due(45000).length, 0)
})

test('mute, unfriend, opt-out, expiration, device ownership and test alerts', () => {
  const q = create()
  assert.equal(q.update('register', { ...data, device: 'd'.repeat(64) }, 0), 409)
  q.update('notify', wake, 0)
  q.update('register', { ...data, routes: [{ topic, muted: 10000 }] }, 100)
  q.update('notify', wake, 200)
  assert.equal(q.due(5500).length, 0)
  q.update('notify', wake, 11000)
  assert.equal(q.due(16000).length, 1)
  q.update('register', { ...data, routes: [] }, 16000)
  assert.equal(q.due(17000).length, 0)
  q.update('test', { device }, 18000)
  const [job] = q.due(20000)
  assert.equal(job.topic, 'test')
  q.finish(job, 410, 20000)
  assert.equal(q.update('test', { device }, 22000), 404)
  q.update('register', data, 23000)
  q.update('notify', { ...wake, ttl: 2 }, 24000)
  assert.equal(q.due(30000).length, 0)
  q.update('notify', wake, 31000)
  q.update('remove', { device }, 32000)
  assert.equal(q.due(39000).length, 0)
})

test('only allow browser push endpoints and encrypt VAPID requests for Apple and FCM offline', async () => {
  for (const endpoint of ['https://localhost/a','http://web.push.apple.com/x','https://fcm.googleapis.com.example.org/x']) {
    assert.equal(validSubscription({ ...sub, endpoint }), false)
  }
  const key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' })
  for (const endpoint of [sub.endpoint, 'https://fcm.googleapis.com/fcm/send/mock']) {
    const subscription = { ...sub, endpoint }
    assert.ok(validSubscription(subscription))
    const result = await prepare({ VAPID_PRIVATE: JSON.stringify(key), APP_ORIGIN: 'https://telepatty.ir' }, subscription, { topic, event }, 60)
    assert.match(result.headers.get('authorization'), /^vapid /)
    assert.equal(result.headers.get('content-encoding'), 'aes128gcm')
    assert.equal(result.headers.get('ttl'), '60')
    assert.ok(!Buffer.from(result.body).includes(topic))
  }
})

test('a service worker without any open window shows a generic alert and opens the mapped chat', async () => {
  const listeners = {}
  let shown, opened, pending
  const scope = 'https://telepatty.ir/'
  const self = {
    registration: { scope, showNotification: async (title, options) => { shown = { title, ...options } } },
    addEventListener: (name, fn) => { listeners[name] = fn },
    clients: { matchAll: async () => [], openWindow: url => { opened = url } },
  }
  const caches = { open: async () => ({ match: async () => Response.json({ chats: { [topic]: device }, language: 'fa' }) }) }
  runInNewContext(readFileSync(new URL('../public/notification-click.js', import.meta.url), 'utf8'), { self, caches, URL })
  const waitUntil = p => { pending = p }
  listeners.push({ data: { json: () => ({ topic, body: 'private' }) }, waitUntil })
  await pending
  assert.equal(shown.body, 'پیام جدید دارید.')
  assert.equal(shown.tag, 'telepatty-incoming')
  listeners.notificationclick({ notification: { ...shown, close() {} }, waitUntil })
  await pending
  assert.equal(opened, scope + 'chat/' + device)
})
