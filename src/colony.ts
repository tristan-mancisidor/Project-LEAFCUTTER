import { tmpdir } from 'node:os'
import { Log, sha256 } from './log.ts'
import { Store } from './store.ts'
import type { ActionRecord, Answers, Brain, Config, Level, Step, Task, Tools, Trust, Worker, WorkInput, WorkResult } from './types.ts'

const LEVELS: Level[] = ['new', 'trusted', 'veteran']
const MAX_LESSON = 240
const MAX_LESSONS = 40
/** How many past cases a new lesson is tried on, per worker. */
const MAX_CASES = 20

/** The daily token limit is used up, or a person pressed stop. The work waits. It has not failed. */
class Resting extends Error {}

export type Card = {
  id: string; hash: string; kind: 'action' | 'idea' | 'check' | 'odd' | 'failed'
  worker: string; question: string; facts: string[]; yes: string; no: string
  source?: string; args?: Answers
  /** The action is not safe, so the screen shows all of it before the buttons. */
  risky?: true
  /** What a person can correct after they say no: this worker's answers and those it was built on. */
  fix?: { worker: string; name: string; choices?: string[]; got: string }[]
}

export class Colony {
  config: Config; tools: Tools; brain: Brain; store: Store; log: Log
  today = () => new Date().toISOString().slice(0, 10)
  busy = new Set<string>()
  #reserved = 0
  #turn: Promise<unknown> = Promise.resolve()

  constructor(o: { config: Config; tools: Tools; brain: Brain; store?: Store; log?: Log }) {
    this.config = o.config; this.tools = o.tools; this.brain = o.brain
    this.store = o.store ?? new Store(); this.log = o.log ?? new Log()
    for (const w of o.config.workers) this.s.trust[w.name] ??= { level: o.config.limits.startLevel, streak: 0 }
    for (const t of this.s.tasks) for (const step of Object.values(t.steps)) for (const r of step.records)
      if (r.status === 'doing') r.status = 'unclear'
    this.store.save()
  }

  get s() { return this.store.state }
  get resting() { return this.#day().used + this.#reserved + this.brain.reserve > this.config.limits.tokensPerDay }

  /** One thing at a time, so two clicks or a click and a timer cannot change the same work together. */
  #queue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.#turn.then(job)
    this.#turn = run.catch(() => {})
    return run
  }

  add(source: string, text: string, only?: string): Task {
    const seq = this.s.next++
    const task: Task = { id: `T${seq}`, seq, source, text, status: 'waiting', steps: {}, ...(only && { only }) }
    this.s.tasks.push(task)
    this.log.add('team', 'new task', `${task.id} ${source}`)
    this.store.save()
    return task
  }

  // --- Work -------------------------------------------------------------------

  /** Does all waiting work. Tasks move together, one worker at a time, so each worker can see the earlier bills. */
  run = () => this.#queue(async () => {
    const waiting = this.s.tasks.filter((t) => t.status === 'waiting')
    if (!waiting.length) return
    for (const worker of this.#inOrder()) await this.#many(waiting, (t) => this.#step(t, worker))
    for (const t of waiting) if (t.status === 'waiting' && !this.s.stopped && this.#finished(t)) t.status = 'done'
    this.store.save()
    if (!this.s.tasks.some((t) => t.status === 'waiting')) await this.#askForWork()
  })

  /** The team in the order that work moves. */
  team = () => this.#inOrder()
  #inOrder() {
    const depth = (w: Worker): number => w.after ? 1 + depth(this.#worker(w.after)) : 0
    return [...this.config.workers].sort((a, b) => depth(a) - depth(b))
  }
  #worker(name: string) {
    const w = this.config.workers.find((x) => x.name === name)
    if (!w) throw new Error(`There is no worker "${name}".`)
    return w
  }

  #applies(task: Task, w: Worker) {
    if (task.only) return task.only === w.name
    if (w.after && !this.#applies(task, this.#worker(w.after))) return false
    if (!w.when) return true
    const got = task.steps[w.when.worker]?.answers[w.when.answer]
    return got !== undefined && (got === w.when.value) !== w.when.not
  }
  #finished = (task: Task) => this.config.workers.every((w) => task.steps[w.name] || !this.#applies(task, w))

  async #many(tasks: Task[], job: (t: Task) => Promise<void>) {
    const left = [...tasks]
    await Promise.all(Array.from({ length: this.config.limits.workersAtOnce }, async () => {
      for (let t = left.shift(); t; t = left.shift()) await job(t)
    }))
  }

  async #step(task: Task, worker: Worker) {
    if (task.status !== 'waiting' || task.steps[worker.name] || !this.#applies(task, worker)) return
    if (!task.only && worker.after && !task.steps[worker.after]) return
    this.busy.add(worker.name)
    try {
      const ctx = this.#context(task)
      const input: WorkInput = structuredClone({
        text: task.text, before: Object.fromEntries(Object.values(task.steps).map((s) => [s.worker, s.answers])),
        found: Object.fromEntries(worker.lookups.map((l) => [l, this.tools.lookups[l]!.run(ctx) ?? null])),
      })
      const out = await this.#think(worker, input, this.lessonsFor(worker.name))
      const count = this.s.tasks.filter((t) => t.steps[worker.name]).length + 1
      const step: Step = {
        ...out, worker: worker.name, input, at: new Date().toISOString(), records: [],
        ...(this.s.trust[worker.name]!.level === 'veteran' && count % this.config.limits.spotCheckEvery === 0 && { spot: true }),
      }
      step.records = out.actions.map((a, i) => ({ id: `${task.id}-${worker.name}-${i + 1}`, ...a, status: 'asked' }))
      task.steps[worker.name] = step
      this.log.add(worker.name, 'worked', `${task.id} ${JSON.stringify(out.answers)}`)
      for (const r of step.records) await this.#gate(task, worker, step, r)
      this.store.save()
    } catch (e) {
      if (e instanceof Resting) return
      task.status = 'failed'
      task.error = (e as Error).message
      this.log.add(worker.name, 'failed', `${task.id} ${task.error}`)
      this.store.save()
    } finally { this.busy.delete(worker.name) }
  }

  #context = (task: Task) => ({ task, tasks: this.s.tasks, dir: this.store.dir ?? tmpdir() })

  /** Decides in code, not in a prompt, what an agent may do alone. */
  async #gate(task: Task, worker: Worker, step: Step, r: ActionRecord) {
    const action = Object.hasOwn(this.tools.actions, r.name) ? this.tools.actions[r.name] : undefined
    if (!action || !worker.actions.includes(r.name)) {
      r.status = 'denied'
      return this.log.add(worker.name, 'denied', `${task.id} ${r.name} is not on its list`)
    }
    const { level } = this.s.trust[worker.name]!
    const alone = action.risk === 'safe' && (level === 'veteran' || (level === 'trusted' && !step.unsure))
    if (alone) return this.#do(task, worker.name, r)
    this.log.add(worker.name, 'asked', `${task.id} ${r.name}`)
  }

  async #do(task: Task, who: string, r: ActionRecord) {
    if (this.s.stopped) return
    r.status = 'doing'
    this.store.save()
    try {
      await this.tools.actions[r.name]!.run(r.args, this.#context(task))
      r.status = 'done'
    } catch (e) {
      r.status = 'failed'
      r.error = (e as Error).message
    }
    this.log.add(who, r.status, `${r.id} ${r.name}`)
    this.store.save()
  }

  /** Every call to the model goes through here. */
  async #spend<T extends { tokens: number }>(call: () => Promise<T>): Promise<T> {
    if (this.s.stopped || this.resting) throw new Resting()
    this.#reserved += this.brain.reserve
    try {
      const out = await call()
      this.#day().used += out.tokens
      return out
    } catch (e) {
      // The call may have been billed before it failed, so count it in full.
      this.#day().used += this.brain.reserve
      throw e
    } finally { this.#reserved -= this.brain.reserve }
  }
  #day() {
    if (this.s.tokens.day !== this.today()) this.s.tokens = { day: this.today(), used: 0 }
    return this.s.tokens
  }

  async #think(worker: Worker, input: WorkInput, lessons: string[]): Promise<WorkResult> {
    const out = await this.#spend(() => this.brain.work({ config: this.config, tools: this.tools, worker, input, lessons }))
    const answers: Answers = {}
    for (const a of worker.answers) {
      const v = out.answers[a.name]
      if (typeof v !== 'string') throw new Error(`The ${worker.name} gave no "${a.name}".`)
      if (a.choices && !a.choices.includes(v)) throw new Error(`The ${worker.name} gave "${v}" for "${a.name}", which is not a choice.`)
      answers[a.name] = v
    }
    const actions = out.actions.map(({ name, args }) => {
      const spec = Object.hasOwn(this.tools.actions, name) ? this.tools.actions[name]!.args : {}
      for (const k of Object.keys(spec)) if (typeof args[k] !== 'string') throw new Error(`The ${worker.name} left "${k}" out of ${name}.`)
      return { name, args: Object.fromEntries(Object.keys(spec).map((k) => [k, args[k]!])) }
    })
    return { answers, actions, unsure: out.unsure === true, why: String(out.why) }
  }

  // --- Trust ------------------------------------------------------------------

  #right(step: Step) {
    if (step.result) return
    step.result = 'right'
    const trust = this.s.trust[step.worker]!
    trust.streak++
    if (trust.level !== 'veteran' && trust.streak >= this.config.limits.promoteAfter[trust.level]) this.#move(step.worker, trust, 1)
  }
  #move(worker: string, trust: Trust, by: 1 | -1) {
    const next = LEVELS[LEVELS.indexOf(trust.level) + by]
    trust.streak = 0
    if (!next) return
    trust.level = next
    this.log.add('team', by > 0 ? 'promoted' : 'moved down', `${worker} is now ${next}`)
  }

  // --- Learning ---------------------------------------------------------------

  lessonsFor = (worker: string) => this.s.lessons.filter((l) => l.active && l.workers.includes(worker)).map((l) => l.text)

  /** Tells the colony how the work turned out. The news can come from a person, a file or another system. */
  report = (taskId: string, news: { ok: true } | { worker: string; right: Answers }) => this.#queue(() => this.#report(taskId, news))

  async #report(taskId: string, news: { ok: true } | { worker: string; right: Answers }) {
    const task = this.#task(taskId)
    if ('ok' in news) {
      for (const step of Object.values(task.steps)) this.#right(step)
      return this.store.save()
    }
    const worker = this.#worker(news.worker)
    const step = task.steps[worker.name]
    if (!step) throw new Error(`The ${worker.name} did not work on ${taskId}.`)
    // Later news wins over an earlier yes, because it shows how the work really turned out.
    if (step.result === 'wrong') return
    const right: Answers = {}
    for (const j of worker.judged) {
      const v = news.right[j] ?? step.answers[j]!
      const { choices } = worker.answers.find((a) => a.name === j)!
      if (typeof v !== 'string' || !v || v.length > 500 || (choices && !choices.includes(v))) throw new Error(`That is not a valid "${j}".`)
      right[j] = v
    }
    if (this.#same(worker, step.answers, right)) { this.#right(step); return this.store.save() }

    step.result = 'wrong'
    step.right = right
    this.log.add(worker.name, 'mistake', `${task.id} ${JSON.stringify(right)}`)
    // Work that was built on the wrong answer must not go out.
    for (const s of Object.values(task.steps)) if (s === step || this.#comesAfter(s.worker, worker.name))
      for (const r of s.records) if (['asked', 'unclear', 'failed'].includes(r.status)) r.status = 'withdrawn'
    this.store.save()
    await this.#learn(task, worker, step, right)
  }

  #comesAfter(name: string, first: string) {
    for (let p = this.#worker(name).after; p; p = this.#worker(p).after) if (p === first) return true
    return false
  }
  #same = (w: Worker, a: Answers, b: Answers) => w.judged.every((j) => a[j]?.trim().toLowerCase() === b[j]?.trim().toLowerCase())

  /** Turns a mistake into a lesson. The lesson stays only if it fixes this mistake and breaks no past work. */
  async #learn(task: Task, worker: Worker, step: Step, right: Answers) {
    const thrownOut: { text: string; why: string }[] = []
    let kept: string | null = null
    this.busy.add(worker.name)
    try {
      while (!kept && thrownOut.length < 2) {
        const idea = await this.#spend(() => this.brain.teach({
          config: this.config, worker, input: step.input, got: step.answers, right, why: step.why,
          lessons: this.lessonsFor(worker.name), thrownOut, team: this.config.workers.map((w) => w.name),
        }))
        const text = idea.text.trim()
        const workers = this.config.workers.map((w) => w.name).filter((n) => n === worker.name || idea.workers.includes(n))
        const { why, tested } = await this.#tryLesson(text, workers, worker, step, right)
        if (why) {
          thrownOut.push({ text: text.slice(0, MAX_LESSON), why })
          this.log.add('team', 'lesson thrown out', `${task.id} ${why}`)
          continue
        }
        kept = `L${this.s.next++}`
        this.s.lessons.push({ id: kept, text, workers, task: task.id, tested, at: new Date().toISOString(), active: true })
        step.learned = true
        this.log.add(worker.name, 'learned', `${kept} ${text}`)
      }
    } catch (e) {
      // A stop, a spent budget or a failed call ends the lesson. The mistake stays on record.
      thrownOut.push({ text: '', why: e instanceof Resting ? 'The team was resting.' : (e as Error).message })
    } finally { this.busy.delete(worker.name) }
    const trust = this.s.trust[worker.name]!
    if (kept) trust.streak = 0
    else this.#move(worker.name, trust, -1)
    this.s.waste.push({ task: task.id, worker: worker.name, got: step.answers, right, at: new Date().toISOString(), lesson: kept, thrownOut })
    this.store.save()
  }

  /** Past work with a known right answer. A mistake that no lesson fixed is left out, or it would block every new lesson. */
  #cases = (w: Worker) => this.s.tasks.flatMap((t) => {
    const s = t.steps[w.name]
    return s && (s.result === 'right' || s.learned) ? [{ input: s.input, right: s.right ?? s.answers }] : []
  }).slice(-MAX_CASES)

  async #tryLesson(text: string, workers: string[], worker: Worker, step: Step, right: Answers) {
    if (!text || text.length > MAX_LESSON || /[\r\n]/.test(text)) return { why: 'It was not one short line.', tested: 0 }
    if (workers.some((w) => this.lessonsFor(w).length >= MAX_LESSONS)) return { why: 'The lesson book is full.', tested: 0 }
    const passes = async (w: Worker, c: { input: WorkInput; right: Answers }) =>
      this.#same(w, (await this.#think(w, c.input, [...this.lessonsFor(w.name), text])).answers, c.right)
    if (!await passes(worker, { input: step.input, right })) return { why: 'It did not fix the mistake.', tested: 1 }
    let tested = 1, broke = 0
    for (const name of workers) {
      const w = this.#worker(name)
      const cases = this.#cases(w)
      // Actions never run here. Only the answers are compared.
      const results: boolean[] = []
      for (let i = 0; i < cases.length; i += this.config.limits.workersAtOnce)
        results.push(...await Promise.all(cases.slice(i, i + this.config.limits.workersAtOnce).map((c) => passes(w, c))))
      tested += results.length
      broke += results.filter((ok) => !ok).length
    }
    return { why: broke ? `It broke ${broke} past answer${broke > 1 ? 's' : ''} that ${broke > 1 ? 'were' : 'was'} right.` : '', tested }
  }

  undoLesson = (id: string) => this.#queue(async () => {
    const lesson = this.s.lessons.find((l) => l.id === id)
    if (!lesson) throw new Error('There is no such lesson.')
    lesson.active = false
    this.log.add('person', 'undid lesson', id)
    this.store.save()
  })

  // --- People -----------------------------------------------------------------

  async #askForWork() {
    if (!this.config.limits.asksForWork || this.s.stopped || this.s.ideas.some((i) => i.status === 'asked')) return
    try {
      const idea = await this.#spend(() => this.brain.suggest({ config: this.config, tasks: this.s.tasks, asked: this.s.ideas.map((i) => i.text) }))
      if (!idea.text || this.s.ideas.some((i) => i.text === idea.text)) return
      this.s.ideas.push({ id: `I${this.s.next++}`, text: idea.text.slice(0, MAX_LESSON), worker: this.#worker(idea.worker).name, status: 'asked' })
      this.log.add(idea.worker, 'asked for work', idea.text.slice(0, MAX_LESSON))
    } catch (e) {
      if (!(e instanceof Resting)) this.log.add('team', 'failed', (e as Error).message)
    }
    this.store.save()
  }

  /** What people need to answer now. */
  cards(): Card[] {
    const cards: Omit<Card, 'hash'>[] = []
    for (const task of this.s.tasks) {
      if (task.status === 'failed') cards.push({ id: `${task.id}-failed`, kind: 'failed', worker: 'team', question: 'Try this again?', facts: [task.source, task.error ?? ''], yes: 'Try again', no: 'Leave it', source: task.text })
      for (const step of Object.values(task.steps)) {
        const fix = this.#inOrder().filter((w) => task.steps[w.name] && (w.name === step.worker || this.#comesAfter(step.worker, w.name)))
          .flatMap((w) => w.judged.map((name) => {
            const { choices } = w.answers.find((a) => a.name === name)!
            return { worker: w.name, name, got: task.steps[w.name]!.answers[name]!, ...(choices && { choices }) }
          }))
        const base = { worker: step.worker, source: task.text, facts: [task.source, step.why] }
        for (const r of step.records) {
          const risky = Object.hasOwn(this.tools.actions, r.name) && this.tools.actions[r.name]!.risk !== 'safe' && { risky: true as const }
          if (r.status === 'asked') cards.push({ ...base, ...risky, id: r.id, kind: 'action', question: this.tools.actions[r.name]!.ask(r.args), args: r.args, yes: 'Yes', no: 'No', fix })
          if (r.status === 'unclear' || r.status === 'failed') cards.push({ ...base, ...risky, id: r.id, kind: 'failed', question: 'Do this step again?', args: r.args, yes: 'Do it again', no: 'Leave it',
            facts: [task.source, r.status === 'failed' ? `${r.name} failed: ${r.error}` : `The computer stopped during ${r.name}. Check if it was done.`] })
          if (r.status === 'denied') cards.push({ ...base, id: r.id, kind: 'odd', question: 'Look at this one.', facts: [task.source, `The ${step.worker} tried ${r.name}, which is not its job. It was blocked.`], yes: 'Seen', no: 'Its answer is wrong', fix })
        }
        if (step.spot && !step.result) cards.push({ ...base, id: `${task.id}-${step.worker}-check`, kind: 'check', question: 'Is this right?', args: step.answers, yes: 'Yes', no: 'No', fix })
      }
    }
    for (const i of this.s.ideas) if (i.status === 'asked')
      cards.push({ id: i.id, kind: 'idea', worker: i.worker, question: 'May I do this next?', facts: [i.text], yes: 'Yes', no: 'No' })
    return cards.map((c) => ({ ...c, hash: sha256(JSON.stringify(c)) }))
  }

  /** A person's answer. The hash proves that they saw this exact card. */
  answer = (id: string, hash: string, yes: boolean, fix?: { worker: string; right: Answers }) => this.#queue(async () => {
    const card = this.cards().find((c) => c.id === id)
    if (!card) throw new Error('This question is closed.')
    if (card.hash !== hash) throw new Error('This changed. Read it again.')
    if (this.s.stopped && yes) throw new Error('The team is stopped. Start it first.')
    this.log.add('person', yes ? 'said yes' : 'said no', `${id} ${card.question}`)

    const idea = this.s.ideas.find((i) => i.id === id)
    if (idea) {
      idea.status = yes ? 'yes' : 'no'
      if (yes) this.add('An idea you said yes to', idea.text, idea.worker)
      return this.store.save()
    }
    const task = this.s.tasks.find((t) => id.startsWith(`${t.id}-`))!
    if (id === `${task.id}-failed`) {
      if (yes) { task.status = 'waiting'; delete task.error } else task.status = 'done'
      return this.store.save()
    }
    const step = task.steps[card.worker]!
    const r = step.records.find((x) => x.id === id)
    if (r) {
      if (yes && r.status !== 'denied') await this.#do(task, 'person', r)
      else r.status = 'declined'
    }
    // A yes also covers the work that this step was built on.
    if (yes && card.kind !== 'failed' && card.kind !== 'odd')
      for (const s of Object.values(task.steps)) if (s === step || this.#comesAfter(step.worker, s.worker)) this.#right(s)
    this.store.save()
    if (!yes && fix && card.fix?.some((f) => f.worker === fix.worker)) await this.#report(task.id, fix)
  })

  stop() { this.s.stopped = true; this.log.add('person', 'stopped the team'); this.store.save() }
  start() { this.s.stopped = false; this.log.add('person', 'started the team'); this.store.save() }

  #task(id: string) {
    const t = this.s.tasks.find((x) => x.id === id)
    if (!t) throw new Error(`There is no task ${id}.`)
    return t
  }
}
