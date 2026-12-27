import assert from 'node:assert/strict'
import { request } from 'node:http'
import { test } from 'node:test'
import { demoBrain } from '../demo/brain.ts'
import { Week } from '../demo/week.ts'
import { tools } from '../colony/tools.ts'
import { Colony } from '../src/colony.ts'
import { loadConfig } from '../src/config.ts'
import { createApp } from '../web/server.ts'

test('the screen answers only its own page, with the key', async () => {
  const colony = new Colony({ config: loadConfig(new URL('../colony', import.meta.url).pathname, tools), tools, brain: demoBrain() })
  const app = createApp(colony, 'right-key', new Week(colony))
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r))
  const { port } = app.address() as { port: number }
  const call = (method: string, path: string, headers: Record<string, string> = {}, body = '') => new Promise<{ code: number; text: string }>((done, fail) => {
    const r = request({ port, method, path, headers: { host: 'localhost', ...headers } }, async (res) => {
      let text = ''
      for await (const c of res) text += c
      done({ code: res.statusCode!, text })
    })
    r.on('error', fail); r.end(body)
  })
  const key = { 'x-colony-key': 'right-key' }
  try {
    assert.equal((await call('GET', '/')).code, 200)
    assert.equal((await call('GET', '/', { host: 'evil.example.com' })).code, 403)
    assert.equal((await call('GET', '/api/state')).code, 401)
    assert.equal((await call('GET', '/api/state', { 'x-colony-key': 'wrong-key' })).code, 401)
    for (const path of ['/../package.json', '/server.ts', '/%2e%2e/.env', '/api/constructor']) assert.equal((await call('GET', path, key)).code, 404, path)
    assert.equal((await call('POST', '/api/answer', key, 'x'.repeat(10_001))).code, 413)
    assert.equal((await call('POST', '/api/answer', key, 'nope')).code, 400)
    const day = await call('POST', '/api/day', key, '{}')
    assert.equal(JSON.parse(day.text).waiting, 24)
    await colony.run()
    assert.equal(JSON.parse((await call('GET', '/api/state', key)).text).cards.length, 9)
  } finally { app.close() }
})
