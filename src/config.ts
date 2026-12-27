import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Config, Level, Limits, Tools, Worker } from './types.ts'

const KEYS = ['name', 'job', 'after', 'waits', 'when', 'lookups', 'actions', 'answers', 'judged']
const list = (s = '') => s.split(',').map((x) => x.trim()).filter(Boolean)

export function parseWorker(file: string, source: string): Worker {
  const fail = (why: string): never => { throw new Error(`${file}: ${why}`) }
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source) ?? fail('start the file with a --- block')
  const f: Record<string, string> = {}
  for (const line of m[1]!.split(/\r?\n/).filter((l) => l.trim())) {
    const at = line.indexOf(':')
    const key = line.slice(0, at).trim()
    if (at < 0 || !KEYS.includes(key)) fail(`unknown line "${line}"`)
    f[key] = line.slice(at + 1).trim()
  }
  if (!/^[a-z][a-z0-9-]*$/.test(f.name ?? '')) fail('name must be lower-case letters, numbers and dashes')
  if (!f.job) fail('job is missing')
  const answers = list(f.answers).map((a) => {
    const p = /^([a-z_]+)(?:\(([^)]+)\))?$/.exec(a) ?? fail(`cannot read the answer "${a}"`)
    return { name: p[1]!, ...(p[2] && { choices: p[2].split('|').map((c) => c.trim()) }) }
  })
  const judged = list(f.judged)
  if (!answers.length) fail('answers is missing')
  if (!judged.length) fail('judged is missing')
  for (const j of judged) if (!answers.some((a) => a.name === j)) fail(`judged names "${j}", which is not an answer`)
  const w = f.when ? /^([\w-]+)\.(\w+) is (not )?(\S+)$/.exec(f.when) ?? fail('write when like "checker.verdict is not match"') : undefined
  return {
    name: f.name!, job: f.job!, instructions: m[2]!.trim(), lookups: list(f.lookups), actions: list(f.actions), answers, judged, after: list(f.after),
    ...(f.waits && { waits: f.waits }),
    ...(w && { when: { worker: w[1]!, answer: w[2]!, not: !!w[3], value: w[4]! } }),
  }
}

/** Finds mistakes in the setup before any work starts. */
export function checkConfig(config: Config, tools: Tools) {
  const names = config.workers.map((w) => w.name)
  if (!names.length) throw new Error('There are no workers. Add a file to colony/workers.')
  for (const w of config.workers) {
    const fail = (why: string): never => { throw new Error(`Worker "${w.name}": ${why}`) }
    if (names.filter((n) => n === w.name).length > 1) fail('two workers have this name')
    for (const l of w.lookups) if (!Object.hasOwn(tools.lookups, l)) fail(`there is no lookup "${l}" in colony/tools.ts`)
    for (const a of w.actions) if (!Object.hasOwn(tools.actions, a)) fail(`there is no action "${a}" in colony/tools.ts`)
    const before = new Set<string>()
    const walk = (x: Worker) => {
      for (const p of x.after) {
        if (p === w.name) fail('the workers wait for each other in a circle')
        if (before.has(p)) continue
        before.add(p)
        walk(config.workers.find((y) => y.name === p) ?? fail(`it comes after "${p}", which does not exist`))
      }
    }
    walk(w)
    if (w.waits && !before.has(w.waits)) fail(`"waits" names "${w.waits}", which does not work before it`)
    if (w.when) {
      const { worker, answer } = w.when
      if (!before.has(worker)) fail(`"when" names "${worker}", which does not work before it`)
      if (!config.workers.find((x) => x.name === worker)!.answers.some((a) => a.name === answer)) fail(`"when" names "${answer}", which is not an answer`)
    }
  }
  const l = config.limits
  const LEVELS: Level[] = ['new', 'trusted', 'veteran']
  for (const [k, v] of Object.entries({ tokensPerDay: l.tokensPerDay, agentsAtOnce: l.agentsAtOnce, spotCheckEvery: l.spotCheckEvery, 'promoteAfter.new': l.promoteAfter?.new, 'promoteAfter.trusted': l.promoteAfter?.trusted }))
    if (!Number.isInteger(v) || (v as number) < 1) throw new Error(`limits.json: ${k} must be a whole number above 0`)
  if (!LEVELS.includes(l.startLevel)) throw new Error('limits.json: startLevel must be new, trusted or veteran')
}

export function loadConfig(dir: string, tools: Tools): Config {
  const workers = readdirSync(join(dir, 'workers')).filter((f) => f.endsWith('.md')).sort()
    .map((f) => parseWorker(f, readFileSync(join(dir, 'workers', f), 'utf8')))
  const config = {
    company: readFileSync(join(dir, 'company.md'), 'utf8').trim(), workers,
    limits: JSON.parse(readFileSync(join(dir, 'limits.json'), 'utf8')) as Limits,
  }
  checkConfig(config, tools)
  return config
}
