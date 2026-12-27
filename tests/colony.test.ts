import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, symlinkSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { demoBrain } from '../demo/brain.ts'
import { Week } from '../demo/week.ts'
import { tools as sample } from '../colony/tools.ts'
import { Colony } from '../src/colony.ts'
import { loadConfig, parseWorker, checkConfig } from '../src/config.ts'
import { checkFolders } from '../src/intake.ts'
import { firstBadLine, Log } from '../src/log.ts'
import { Store } from '../src/store.ts'
import type { Answers, Brain, Config, Level, Risk, Tools } from '../src/types.ts'

const sampleConfig = () => loadConfig(new URL('../colony', import.meta.url).pathname, sample)
const temp = () => mkdtempSync(join(tmpdir(), 'leafcutter-test-'))

const WORKER = `---
name: sorter
job: Sort letters.
actions: safe, money, delete, outside
answers: pile(a | b)
judged: pile
---
Sort.`
type Work = Awaited<ReturnType<Brain['work']>>
/** One worker and one action of each risk, so each rule can be tested alone. */
function small(o: { level?: Level; work?: (text: string, lessons: string[]) => Partial<Work>; teach?: Brain['teach']; limits?: Partial<Config['limits']>; dir?: string } = {}) {
  const ran: string[] = []
  const action = (risk: Risk) => ({ about: risk, risk, args: { x: 'x' }, ask: () => `${risk}?`, run: () => { ran.push(risk) } })
  const tools: Tools = { lookups: {}, actions: { safe: action('safe'), money: action('money'), delete: action('delete'), outside: action('outside'), hidden: action('safe') } }
  const config: Config = { company: '', workers: [parseWorker('sorter.md', WORKER)], limits: { ...sampleConfig().limits, startLevel: o.level ?? 'trusted', asksForWork: false, ...o.limits } }
  let calls = 0
  const brain: Brain = {
    reserve: 100,
    work: async ({ input, lessons }) => { calls++; return { answers: { pile: 'a' }, actions: [], unsure: false, why: '', tokens: 10, ...o.work?.(input.text, lessons) } },
    teach: o.teach ?? (async () => ({ text: 'Learn.', workers: [], tokens: 10 })),
    suggest: async () => ({ text: null, tokens: 0 }),
  }
  const colony = new Colony({ config, tools, brain, store: new Store(o.dir) })
  return { colony, ran, calls: () => calls }
}
const act = (...names: string[]) => ({ actions: names.map((name) => ({ name, args: { x: '1' } })) })

for (const level of ['new', 'trusted', 'veteran'] as const) test(`a ${level} worker always asks before a risky action`, async () => {
  const { colony, ran } = small({ level, work: () => act('money', 'delete', 'outside') })
  colony.add('s', 't'); await colony.run()
  assert.deepEqual(ran, [])
  assert.equal(colony.cards().length, 3)
})

test('safe actions: new asks, trusted acts unless unsure, veteran acts', async () => {
  for (const [level, unsure, alone] of [['new', false, false], ['trusted', false, true], ['trusted', true, false], ['veteran', true, true]] as const) {
    const { colony, ran } = small({ level, work: () => ({ ...act('safe'), unsure }) })
    colony.add('s', 't'); await colony.run()
    assert.equal(ran.length === 1, alone, `${level} ${unsure}`)
  }
})

test('an action that is not on the list never runs, not even after a yes', async () => {
  const { colony, ran } = small({ level: 'veteran', work: () => act('hidden', 'made-up', 'constructor') })
  colony.add('s', 't'); await colony.run()
  for (const c of colony.cards()) { assert.equal(c.kind, 'odd'); await colony.answer(c.id, c.hash, true) }
  assert.deepEqual(ran, [])
})

test('a yes covers one exact card, once', async () => {
  const { colony, ran } = small({ work: () => act('money') })
  colony.add('s', 't'); await colony.run()
  const [c] = colony.cards()
  await assert.rejects(colony.answer(c!.id, 'other', true), /changed/)
  const both = await Promise.allSettled([colony.answer(c!.id, c!.hash, true), colony.answer(c!.id, c!.hash, true)])
  assert.deepEqual(both.map((b) => b.status), ['fulfilled', 'rejected'])
  assert.deepEqual(ran, ['money'])
})

test('good work earns trust and an unlearned mistake costs it', async () => {
  const { colony } = small({ level: 'new', teach: async () => ({ text: 'Useless.', workers: [], tokens: 1 }) })
  for (let i = 0; i < 4; i++) colony.add('s', 't')
  await colony.run()
  for (const id of ['T1', 'T2', 'T3']) await colony.report(id, { ok: true })
  assert.equal(colony.s.trust.sorter!.level, 'trusted')
  await colony.report('T4', { worker: 'sorter', right: { pile: 'b' } })
  assert.equal(colony.s.trust.sorter!.level, 'new')
  assert.equal(colony.s.lessons.length, 0)
  assert.equal(colony.s.waste[0]!.thrownOut.length, 2)
})

test('a lesson stays only if it fixes the mistake and breaks nothing', async () => {
  const lessons = ['Everything is b.', 'Red is b.']
  const { colony, ran } = small({
    work: (text, known) => ({ ...act('safe'), answers: { pile: known.includes('Everything is b.') || (known.includes('Red is b.') && text === 'red') ? 'b' : 'a' } }),
    teach: async ({ thrownOut }) => ({ text: lessons[thrownOut.length]!, workers: [], tokens: 1 }),
  })
  colony.add('s', 'blue'); colony.add('s', 'red'); await colony.run()
  await colony.report('T1', { ok: true })
  await colony.report('T2', { worker: 'sorter', right: { pile: 'b' } })
  assert.deepEqual(colony.lessonsFor('sorter'), ['Red is b.'])
  assert.match(colony.s.waste[0]!.thrownOut[0]!.why, /broke 1/)
  assert.equal(ran.length, 2, 'trying a lesson must not run actions')
  await colony.undoLesson(colony.s.lessons[0]!.id)
  assert.deepEqual(colony.lessonsFor('sorter'), [])
})

test('a lesson must be one short line', async () => {
  for (const text of ['', 'a\nb', 'x'.repeat(241)]) {
    const { colony } = small({ work: (_, l) => ({ answers: { pile: l.length ? 'b' : 'a' } }), teach: async () => ({ text, workers: [], tokens: 1 }) })
    colony.add('s', 't'); await colony.run()
    await colony.report('T1', { worker: 'sorter', right: { pile: 'b' } })
    assert.equal(colony.s.lessons.length, 0)
  }
})

test('the daily token limit holds with many calls at once, and work goes on the next day', async () => {
  const { colony, calls } = small({ limits: { tokensPerDay: 250, agentsAtOnce: 8 }, work: () => ({ tokens: 100 }) })
  for (let i = 0; i < 8; i++) colony.add('s', 't')
  await colony.run()
  assert.equal(calls(), 2)
  assert.equal(colony.s.tasks.filter((t) => t.status === 'waiting').length, 6)
  colony.today = () => '2999-01-01'
  await colony.run()
  assert.equal(calls(), 4)
})

test('a failed call counts against the limit and can be tried again', async () => {
  let bad = true
  const { colony } = small({ work: () => { if (bad) throw new Error('no answer'); return {} } })
  colony.add('s', 't'); await colony.run()
  assert.equal(colony.s.tokens.used, 100)
  const [c] = colony.cards()
  bad = false
  await colony.answer(c!.id, c!.hash, true); await colony.run()
  assert.equal(colony.s.tasks[0]!.status, 'done')
})

test('stop means stop', async () => {
  const { colony, ran, calls } = small({ work: () => act('money') })
  colony.add('s', 't'); await colony.run()
  colony.add('s', 't'); colony.stop(); await colony.run()
  assert.equal(calls(), 1)
  const [c] = colony.cards()
  await assert.rejects(colony.answer(c!.id, c!.hash, true), /stopped/)
  assert.deepEqual(ran, [])
})

test('answers outside the choices are refused', async () => {
  const { colony } = small({ work: () => ({ answers: { pile: 'c' }, ...act('safe') }) })
  colony.add('s', 't'); await colony.run()
  assert.equal(colony.s.tasks[0]!.status, 'failed')
})

test('an action cut off by a crash is not repeated without a person', async () => {
  const dir = temp()
  const { colony } = small({ dir, work: () => act('money') })
  colony.add('s', 't'); await colony.run()
  colony.s.tasks[0]!.steps.sorter!.records[0]!.status = 'doing'; colony.store.save()
  const again = small({ dir })
  await again.colony.run()
  assert.deepEqual(again.ran, [])
  assert.match(again.colony.cards()[0]!.facts[1]!, /Check if it was done/)
})

test('veterans get a spot check', async () => {
  const { colony } = small({ level: 'veteran', limits: { spotCheckEvery: 2 } })
  colony.add('s', 't'); await colony.run(); assert.equal(colony.cards().length, 0)
  colony.add('s', 't'); await colony.run(); assert.equal(colony.cards()[0]!.kind, 'check')
})

const sampleTeam = () => {
  const colony = new Colony({ config: sampleConfig(), tools: sample, brain: demoBrain(), store: new Store(temp()) })
  const yes = async () => {
    let n = 0
    for (let c = colony.cards()[0]; c; c = colony.cards()[0]) { await colony.answer(c.id, c.hash, true); await colony.run(); n++ }
    return n
  }
  const about = (source: string) => colony.s.tasks.find((t) => t.source.endsWith(source))!
  return { colony, week: new Week(colony), yes, about }
}

test('the sample week: more work, fewer questions, two lessons', async () => {
  const { colony, week, yes, about } = sampleTeam()
  await week.nextDay(); assert.equal(await yes(), 9)
  await week.nextDay(); assert.equal(await yes(), 4)
  assert.equal(colony.s.tasks.length, 60)
  await week.nextDay()
  assert.deepEqual(colony.s.waste.map((m) => m.worker), ['matcher', 'pricer'])
  assert.equal(colony.s.waste[1]!.thrownOut.length, 1)
  assert.equal(colony.s.lessons.length, 2)
  assert.equal(about('bill QS 207').steps.checker!.answers.verdict, 'duplicate')
  assert.equal(about('bill TT-0046').steps.checker!.answers.verdict, 'match')
  assert.equal(await yes(), 4)
  const filed = readFileSync(join(colony.store.dir!, 'filed-bills.jsonl'), 'utf8')
  assert.equal(filed.includes('TT-0047'), false)
  assert.ok(colony.s.tasks.every((t) => t.status === 'done'))
})

test('an email built on a mistake is taken back', async () => {
  const { colony, week, yes, about } = sampleTeam()
  await week.nextDay(); await yes(); await week.nextDay()
  const task = about('bill TT-0045')
  await colony.report(task.id, { worker: 'pricer', right: { price: 'same' } })
  assert.equal(task.steps.writer!.records[0]!.status, 'withdrawn')
})

test('a person can correct an earlier worker from a later card, and later news wins over a yes', async () => {
  const { colony, week, yes, about } = sampleTeam()
  await week.nextDay(); await yes(); await week.nextDay()
  const c = colony.cards().find((x) => x.question === 'Email Tansy Tools?')!
  assert.deepEqual([...new Set(c.fix!.map((f) => f.worker))].sort(), ['checker', 'matcher', 'pricer', 'reader', 'sorter', 'writer'])
  await colony.answer(c.id, c.hash, true)
  assert.equal(about('bill TT-0045').steps.pricer!.result, 'right')
  const q = colony.cards().find((x) => x.question === 'Email Quillwort Seeds?')!
  await colony.answer(q.id, q.hash, false, { worker: 'pricer', right: { price: 'same' } })
  assert.equal(colony.s.waste[0]!.worker, 'pricer')
  await colony.report(about('bill TT-0045').id, { worker: 'pricer', right: { price: 'same' } })
  assert.equal(about('bill TT-0045').steps.pricer!.result, 'wrong')
})

/** Three workers on one document: two look at it side by side, and one joins their answers. */
function swarm(work: (worker: string, input: { text: string; before: Record<string, Answers> }) => Promise<void> | void, limits: Partial<Config['limits']> = {}, head = '') {
  const w = (name: string, lines: string) => parseWorker(name, `---\nname: ${name}\njob: j\n${lines}\nanswers: a\njudged: a\n---\n`)
  const tools: Tools = { lookups: {}, actions: {} }
  const config: Config = { company: '', workers: [w('join', 'after: left, right'), w('left', `after: first\n${head}`), w('right', 'after: first'), w('first', '')], limits: { ...sampleConfig().limits, startLevel: 'trusted', asksForWork: false, ...limits } }
  checkConfig(config, tools)
  const brain: Brain = {
    reserve: 1, work: async ({ worker, input }) => { await work(worker.name, input); return { answers: { a: `${worker.name}!` }, actions: [], unsure: false, why: '', tokens: 0 } },
    teach: async () => ({ text: 'x', workers: [], tokens: 0 }), suggest: async () => ({ text: null, tokens: 0 }),
  }
  return new Colony({ config, tools, brain })
}
const pause = (ms = 5) => new Promise<void>((r) => setTimeout(r, ms))

test('different workers and copies of one worker are busy together, within the limit', async () => {
  let now = 0, most = 0, kinds = 0
  const at = new Map<string, number>()
  const colony = swarm(async (name) => {
    now++; at.set(name, (at.get(name) ?? 0) + 1)
    most = Math.max(most, now); kinds = Math.max(kinds, [...at.values()].filter((n) => n > 0).length)
    await pause(); now--; at.set(name, at.get(name)! - 1)
  }, { agentsAtOnce: 5 })
  for (let i = 0; i < 12; i++) colony.add('s', String(i))
  await colony.run()
  assert.equal(most, 5)
  assert.ok(kinds > 1)
  assert.ok(colony.s.tasks.every((t) => t.status === 'done' && Object.keys(t.steps).length === 4))
})

test('a worker that joins answers starts once, after all of them', async () => {
  const seen: string[][] = []
  const colony = swarm(async (name, { before }) => { if (name === 'left') await pause(15); if (name === 'join') seen.push(Object.keys(before).sort()) })
  colony.add('s', 't'); await colony.run()
  assert.deepEqual(seen, [['first', 'left', 'right']])
})

test('a branch that a task does not need does not hold up the join', async () => {
  const colony = swarm(() => {}, {}, 'when: first.a is other')
  colony.add('s', 't'); await colony.run()
  assert.deepEqual(Object.keys(colony.s.tasks[0]!.steps).sort(), ['first', 'join', 'right'])
  assert.equal(colony.s.tasks[0]!.status, 'done')
})

test('work that compares tasks waits for every earlier one', async () => {
  const order: string[] = []
  const colony = swarm(async (name, { text }) => { if (name === 'first' && text === 'slow') await pause(20); order.push(`${name} ${text}`) }, {}, 'waits: first')
  colony.add('s', 'slow'); colony.add('s', 'fast'); await colony.run()
  assert.ok(order.indexOf('left fast') > order.indexOf('first slow'))
  assert.ok(order.indexOf('right fast') < order.indexOf('first slow'))
})

test('a person does not wait for a long run to end', async () => {
  let done = 0
  const colony = swarm(async () => { await pause(2); done++ }, { agentsAtOnce: 2 })
  for (let i = 0; i < 50; i++) colony.add('s', 't')
  const run = colony.run()
  await pause()
  await colony.report('T1', { ok: true })
  assert.ok(done < 20, `${done} jobs ran first`)
  await run; await colony.run()
  assert.equal(done, 200)
})

test('later workers use a corrected answer', async () => {
  let got = ''
  let bad = true
  const colony = swarm((name, { before }) => { if (name === 'join') got = before.left!.a!; if (name === 'right' && bad) throw new Error('no') })
  colony.add('s', 't'); await colony.run()
  await colony.report('T1', { worker: 'left', right: { a: 'better' } })
  bad = false
  const c = colony.cards().find((x) => x.id === 'T1-failed')!
  await colony.answer(c.id, c.hash, true); await colony.run()
  assert.equal(got, 'better')
})

test('a new worker shows a few jobs first, and does not flood people with questions', async () => {
  const { colony } = small({ level: 'new', work: () => act('safe') })
  for (let i = 0; i < 20; i++) colony.add('s', 't')
  await colony.run()
  assert.equal(colony.cards().length, 3)
  for (const c of colony.cards()) await colony.answer(c.id, c.hash, true)
  await colony.run()
  assert.equal(colony.cards().length, 0)
  assert.ok(colony.s.tasks.every((t) => t.status === 'done'))
})

test('the log shows a change', () => {
  const file = join(temp(), 'log.jsonl')
  const log = new Log(file); log.add('a', 'b'); log.add('c', 'd')
  assert.equal(firstBadLine(new Log(file).entries), null)
  writeFileSync(file, readFileSync(file, 'utf8').replace('"a"', '"z"'))
  assert.equal(firstBadLine(new Log(file).entries), 1)
})

test('setup mistakes are found before work starts', () => {
  const bad = (from: string, to: string) => () => {
    const w = parseWorker('w.md', WORKER.replace(from, to))
    checkConfig({ company: '', workers: [w], limits: sampleConfig().limits }, { lookups: {}, actions: Object.fromEntries(['safe', 'money', 'delete', 'outside'].map((r) => [r, sample.actions['notes.save']!])) })
  }
  assert.doesNotThrow(bad('', ''))
  assert.throws(bad('judged: pile', 'judged: heap'), /not an answer/)
  assert.throws(bad('actions: safe', 'actions: toString'), /no action/)
  assert.throws(bad('job:', 'after: sorter\njob:'), /circle/)
  assert.throws(bad('job:', 'powers: all\njob:'), /unknown line/)
})

test('the inbox takes each file once and skips links', async () => {
  const dir = temp(), state = temp()
  for (const d of ['inbox', 'outcomes']) mkdirSync(join(dir, d))
  writeFileSync(join(dir, 'inbox', 'a.txt'), 'hello'); writeFileSync(join(dir, 'secret'), 'secret')
  symlinkSync(join(dir, 'secret'), join(dir, 'inbox', 'b.txt'))
  const { colony } = small()
  await checkFolders(colony, dir, state); await checkFolders(colony, dir, state); await colony.run()
  assert.deepEqual(colony.s.tasks.map((t) => t.text), ['hello'])
  writeFileSync(join(dir, 'outcomes', 'x.json'), '{"task":"T1","ok":true}'); writeFileSync(join(dir, 'outcomes', 'y.json'), 'oops')
  await checkFolders(colony, dir, state)
  assert.equal(colony.s.tasks[0]!.steps.sorter!.result, 'right')
  assert.equal(existsSync(join(dir, 'outcomes', 'y.json')), false)
})

test('a failed step that was built on a mistake cannot be done again', async () => {
  const { colony } = small({ work: () => act('money') })
  colony.tools.actions.money!.run = () => { throw new Error('no line') }
  colony.add('s', 't'); await colony.run()
  const [c] = colony.cards()
  assert.equal(c!.risky, true)
  await colony.answer(c!.id, c!.hash, true)
  assert.equal(colony.cards()[0]!.kind, 'failed')
  await colony.report('T1', { worker: 'sorter', right: { pile: 'b' } })
  assert.deepEqual(colony.cards(), [])
})

test('the question shows the real address, unless it is exactly a known one', () => {
  const ask = (to: string) => sample.actions['supplier.email']!.ask({ to })
  assert.equal(ask('accounts@quillwort.example.com'), 'Email Quillwort Seeds?')
  for (const to of ['thief@bad.example.com,accounts@quillwort.example.com', 'thief@quillwort.example.com', 'constructor']) assert.equal(ask(to), `Email ${to}?`)
})
