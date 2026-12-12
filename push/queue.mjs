import { buildPushPayload } from '@block65/webcrypto-web-push'

const day = 86400000
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const providers = new Set(['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com'])
export function validSubscription(sub) {
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 2048) return false
  let url
  try { url = new URL(sub.endpoint) } catch { return false }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    providers.has(url.hostname) && url.pathname.length > 1 && !url.hash &&
    typeof sub.keys?.auth === 'string' && /^[\w-]{22}(==)?$/.test(sub.keys.auth) &&
    typeof sub.keys.p256dh === 'string' && /^B[\w-]{86}=?$/.test(sub.keys.p256dh)
}

export async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

export function vapid(env) {
  const { x, y, d } = JSON.parse(env.VAPID_PRIVATE)
  const decode = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'))
  const publicKey = btoa(String.fromCharCode(4) + decode(x) + decode(y))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return { subject: env.APP_ORIGIN, publicKey, privateKey: d }
}

export async function prepare(env, subscription, payload, ttl) {
  const req = await buildPushPayload({
    data: payload, options: { ttl, urgency: 'high', topic: payload.test ? 'test' : 'incoming' },
  }, subscription, vapid(env))
  return { endpoint: subscription.endpoint, headers: new Headers(req.headers), body: req.body }
}

// The SQL adapter is synchronous. Each mutation runs inside a storage transaction.
export class Queue {
  constructor(sql) {
    this.sql = sql
    sql('CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, endpoint TEXT UNIQUE, sub TEXT, expires INTEGER)')
    sql('CREATE TABLE IF NOT EXISTS routes (topic TEXT, device TEXT REFERENCES devices(id) ON DELETE CASCADE, muted INTEGER, PRIMARY KEY(topic,device))')
    sql('CREATE INDEX IF NOT EXISTS by_device ON routes(device)')
    sql('CREATE TABLE IF NOT EXISTS jobs (device TEXT REFERENCES devices(id) ON DELETE CASCADE, topic TEXT, event TEXT, due INTEGER, expires INTEGER, tries INTEGER DEFAULT 0, PRIMARY KEY(device,topic,event))')
    sql('CREATE INDEX IF NOT EXISTS by_due ON jobs(due)')
    sql('CREATE INDEX IF NOT EXISTS by_expiry ON jobs(expires)')
  }

  update(action, data, now) {
    const sql = this.sql
    const { device, subscription: sub, routes, topic, event } = data
    if (action !== 'notify' && !hex(device)) return 400
    if (action === 'remove') {
      sql('DELETE FROM devices WHERE id=?', device)
      return 204
    }
    if (action === 'register') {
      if (!validSubscription(sub) || !Array.isArray(routes) || routes.length > 1000 ||
          routes.some(r => !hex(r?.topic) || !Number.isSafeInteger(r.muted) || r.muted < 0)) return 400
      const owner = sql('SELECT id FROM devices WHERE endpoint=?', sub.endpoint)[0]
      if (owner && owner.id !== device) return 409
      sql('INSERT INTO devices VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,sub=excluded.sub,expires=excluded.expires',
        device, sub.endpoint, JSON.stringify({ endpoint: sub.endpoint, keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh } }), now + 90 * day)
      sql('DELETE FROM routes WHERE device=?', device)
      for (const route of routes) sql('INSERT OR REPLACE INTO routes VALUES(?,?,?)', route.topic, device, route.muted)
      sql('DELETE FROM jobs WHERE device=? AND topic NOT IN (SELECT topic FROM routes WHERE device=? AND muted<=?)', device, device, now)
      return 204
    }
    if (action === 'test') {
      if (!sql('SELECT id FROM devices WHERE id=?', device).length) return 404
      sql("INSERT OR REPLACE INTO jobs VALUES(?, 'test', 'test', ?, ?, 0)", device, now + 1000, now + 60000)
      return 204
    }
    if (!hex(topic) || !hex(event)) return 400
    if (action === 'seen') {
      // Delivery can precede the sender's relay acknowledgement. Keep a tombstone either way.
      sql('INSERT OR REPLACE INTO jobs(device,topic,event,due,expires) SELECT device,topic,?,NULL,? FROM routes WHERE device=? AND topic=?', event, now + 3600000, device, topic)
      return 204
    }
    if (action !== 'notify' || !Number.isSafeInteger(data.ttl) || data.ttl < 1 || data.ttl > 3600) return 400
    sql('INSERT OR IGNORE INTO jobs(device,topic,event,due,expires) SELECT device,topic,?,?,? FROM routes WHERE topic=? AND muted<=?', event, now + 5000, now + data.ttl * 1000, topic, now)
    return 204
  }

  due(now) {
    this.sql('DELETE FROM devices WHERE expires<=?', now)
    this.sql('DELETE FROM jobs WHERE expires<=?', now)
    return this.sql('SELECT jobs.*,devices.sub FROM jobs JOIN devices ON devices.id=jobs.device WHERE due<=? ORDER BY due LIMIT 8', now)
  }

  finish(job, status, now) {
    const { device, topic, event, tries, sub } = job
    if (status === 404 || status === 410) {
      this.sql('DELETE FROM devices WHERE id=? AND sub=?', device, sub)
      return
    }
    const retry = (status >= 500 || status === 429) && tries < 3
    this.sql('UPDATE jobs SET due=?,tries=tries+1 WHERE device=? AND topic=? AND event=? AND due=?',
      retry ? now + 30000 * 2 ** tries : null, device, topic, event, job.due)
  }
}
