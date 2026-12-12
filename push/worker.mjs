import { DurableObject } from 'cloudflare:workers'
import { Queue, prepare, digest, vapid } from './queue.mjs'

export class PushQueue extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = (query, ...values) => ctx.storage.sql.exec(query, ...values).toArray()
    this.queue = new Queue(this.sql)
  }

  async schedule() {
    const next = this.sql('SELECT MIN(due) AS due FROM jobs')[0].due ?? Date.now() + 86400000
    const alarm = await this.ctx.storage.getAlarm()
    if (alarm === null || alarm > next) await this.ctx.storage.setAlarm(next)
  }

  async apply(action, data) {
    const status = this.ctx.storage.transactionSync(() => this.queue.update(action, data, Date.now()))
    if (status === 204) await this.schedule()
    return status
  }

  async alarm() {
    for (const job of this.queue.due(Date.now())) {
      let status = 503
      try {
        const payload = job.topic === 'test' ? { test: true } : { topic: job.topic, event: job.event }
        const ttl = Math.max(1, Math.ceil((job.expires - Date.now()) / 1000))
        const { endpoint, headers, body } = await prepare(this.env, JSON.parse(job.sub), payload, ttl)
        if (!this.sql('SELECT 1 FROM jobs WHERE device=? AND topic=? AND event=? AND due=? AND expires>?',
          job.device, job.topic, job.event, job.due, Date.now()).length) continue
        const response = await fetch(endpoint, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(8000) })
        status = response.status
        await response.body?.cancel()
      } catch { /* Retry temporary delivery failures without logging identifiers. */ }
      this.queue.finish(job, status, Date.now())
    }
    await this.schedule()
  }
}

export default {
  async fetch(request, env) {
    const headers = {
      'Access-Control-Allow-Origin': env.APP_ORIGIN, 'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '3600', 'Cache-Control': 'no-store',
    }
    const reply = status => new Response(null, { status, headers })
    if (request.headers.get('Origin') !== env.APP_ORIGIN) return reply(403)
    if (request.method === 'OPTIONS') return reply(204)
    const action = new URL(request.url).pathname.slice(1)
    if (!['register','remove','test','notify','seen'].includes(action) || request.method !== 'POST') return reply(404)
    if (!env.VAPID_PRIVATE) return reply(503)
    if (!(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' })).success) return reply(429)
    if (request.headers.get('content-type') !== 'application/json' || !(Number(request.headers.get('Content-Length')) > 0) ||
        Number(request.headers.get('Content-Length')) > 120000) return reply(413)
    const data = await request.json().catch(() => null)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return reply(400)
    if (action === 'register' && data.publicKey !== vapid(env).publicKey) return reply(409)
    if (action === 'notify') {
      if (typeof data.token !== 'string' || !/^[a-f0-9]{64}$/.test(data.token)) return reply(400)
      data.topic = await digest(data.token)
      delete data.token
    } else {
      if (typeof data.device !== 'string' || !/^[a-f0-9]{64}$/.test(data.device)) return reply(400)
      data.device = await digest(data.device)
    }
    const queue = env.PUSH.get(env.PUSH.idFromName('inbox-v1'))
    return reply(await queue.apply(action, data))
  },
}
