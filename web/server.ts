import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { demoBrain } from '../demo/brain.ts'
import { Week } from '../demo/week.ts'
import { tools } from '../colony/tools.ts'
import { ClaudeBrain } from '../src/claude.ts'
import { Colony } from '../src/colony.ts'
import { loadConfig } from '../src/config.ts'
import { checkFolders } from '../src/intake.ts'
import { firstBadLine, Log } from '../src/log.ts'
import { Store } from '../src/store.ts'
import type { Answers } from '../src/types.ts'

const FILES: Record<string, [string, string]> = {
  '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/trail.js': ['trail.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/fonts/newsreader.woff2': ['fonts/newsreader.woff2', 'font/woff2'], '/fonts/hanken-grotesk.woff2': ['fonts/hanken-grotesk.woff2', 'font/woff2'],
}
const HEADERS = {
  'content-security-policy': "default-src 'none'; img-src data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store',
}
const MAX_BODY = 10_000

const view = (colony: Colony, week?: Week) => ({
  workers: colony.team().map((w) => ({
    name: w.name, job: w.job, ...colony.s.trust[w.name]!, busy: colony.busy.get(w.name) ?? 0,
    done: colony.s.tasks.filter((t) => t.steps[w.name]).length,
  })),
  cards: colony.cards(), lessons: colony.s.lessons, waste: colony.s.waste,
  stopped: colony.s.stopped, resting: colony.resting, waiting: colony.s.tasks.filter((t) => t.status === 'waiting').length,
  tasks: colony.s.tasks.length, demo: week ? { next: week.next } : null,
  log: colony.log.entries.slice(-80).reverse(), logBroken: firstBadLine(colony.log.entries),
})

export function createApp(colony: Colony, key: string, week?: Week) {
  // The work goes on after the answer, so the screen can show it and stays quick.
  const go = (work: Promise<unknown>) => { work.catch((e: Error) => colony.log.add('team', 'failed', e.message)) }
  const routes: Record<string, (b: Record<string, unknown>) => unknown> = {
    answer: async (b) => {
      const fix = b.fix && typeof b.fix === 'object' ? b.fix as { worker: string; right: Answers } : undefined
      await colony.answer(String(b.id), String(b.hash), b.yes === true, fix && { worker: String(fix.worker), right: Object(fix.right) })
      go(colony.run())
    },
    undo: (b) => colony.undoLesson(String(b.id)),
    stop: () => colony.stop(),
    start: () => { colony.start(); go(colony.run()) },
    ...(week && { day: () => go(week.nextDay()) }),
  }
  const good = Buffer.from(key)
  const hasKey = (k: unknown) => typeof k === 'string' && Buffer.byteLength(k) === good.length && timingSafeEqual(Buffer.from(k), good)

  return createServer(async (req, res) => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(body)) }
    try {
      // A web page from somewhere else cannot reach the colony, even in the same browser.
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'Open this page at localhost.' })
      const path = new URL(req.url ?? '/', 'http://localhost').pathname
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) {
        const [file, type] = FILES[path]!
        res.writeHead(200, { ...HEADERS, 'content-type': type }).end(readFileSync(new URL(file, import.meta.url)))
        return
      }
      if (!path.startsWith('/api/')) return send(404, { error: 'Not found.' })
      if (!hasKey(req.headers['x-colony-key'])) return send(401, { error: 'Open the full link from the terminal.' })
      if (req.method === 'GET' && path === '/api/state') return send(200, view(colony, week))
      const name = path.slice(5)
      if (req.method !== 'POST' || !Object.hasOwn(routes, name)) return send(404, { error: 'Not found.' })
      let raw = ''
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > MAX_BODY) return send(413, { error: 'Too long.' })
      }
      await routes[name]!(JSON.parse(raw || '{}') as Record<string, unknown>)
      return send(200, view(colony, week))
    } catch (e) {
      return send(400, { error: (e as Error).message })
    }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const demo = process.argv.includes('--demo')
  const dir = fileURLToPath(new URL('../colony', import.meta.url))
  if (!demo && !process.env.ANTHROPIC_API_KEY) {
    console.error('Add ANTHROPIC_API_KEY to the .env file first. To try the free demo, run: npm start')
    process.exit(1)
  }
  const state = demo ? mkdtempSync(join(tmpdir(), 'leafcutter-')) : fileURLToPath(new URL('../state', import.meta.url))
  if (demo) process.on('exit', () => rmSync(state, { recursive: true, force: true }))
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(0))
  const store = new Store(state)
  const colony = new Colony({ config: loadConfig(dir, tools), tools, brain: demo ? demoBrain(450) : await ClaudeBrain.connect(), store, log: new Log(join(state, 'log.jsonl')) })
  const week = demo ? new Week(colony) : undefined

  if (!demo) {
    const tick = async () => {
      try { await checkFolders(colony, dir, state); await colony.run() } catch (e) { console.error((e as Error).message) }
      setTimeout(tick, 5000)
    }
    void tick()
  }
  const key = randomBytes(18).toString('base64url')
  const port = Number(process.env.PORT ?? 4180)
  createApp(colony, key, week).listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`Open http://localhost:${port}/#${key}`))
}
