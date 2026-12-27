export type Level = 'new' | 'trusted' | 'veteran'
export type Risk = 'safe' | 'money' | 'delete' | 'outside'
export type Answers = Record<string, string>

/** One agent, read from a file in colony/workers. */
export type Worker = {
  name: string; job: string; instructions: string
  /** The workers whose answers it needs. It starts when all of them are ready. */
  after: string[]
  /** Start only when this worker is done with every earlier task. For work that compares tasks. */
  waits?: string
  when?: { worker: string; answer: string; not: boolean; value: string }
  lookups: string[]; actions: string[]
  /** The answers it must give. A list of choices means it must pick one of them. */
  answers: { name: string; choices?: string[] }[]
  /** The answers that decide if the work was right. */
  judged: string[]
}

export type Lookup = { about: string; run: (ctx: ToolContext) => unknown }
export type Action = {
  about: string; risk: Risk; args: Record<string, string>
  /** The question a person sees, in a few words. */
  ask: (args: Answers) => string
  run: (args: Answers, ctx: ToolContext) => void | Promise<void>
}
export type Tools = { lookups: Record<string, Lookup>; actions: Record<string, Action> }
export type ToolContext = { task: Task; tasks: readonly Task[]; dir: string }

/** All that a worker sees. It is kept, so the same work can be tried again with a new lesson. */
export type WorkInput = { text: string; before: Record<string, Answers>; found: Record<string, unknown> }
export type WorkResult = { answers: Answers; actions: { name: string; args: Answers }[]; unsure: boolean; why: string }

export type ActionRecord = {
  id: string; name: string; args: Answers
  /** `doing` is saved before the action runs. If it is still there after a restart, nobody knows if it finished. */
  status: 'asked' | 'doing' | 'done' | 'denied' | 'declined' | 'withdrawn' | 'failed' | 'unclear'
  error?: string
}
export type Step = WorkResult & {
  worker: string; input: WorkInput; records: ActionRecord[]; at: string
  spot?: boolean; result?: 'right' | 'wrong'; right?: Answers; learned?: boolean
}
export type Task = {
  id: string; seq: number; source: string; text: string
  /** Set when the task is an idea that a person said yes to. Only this worker does it. */
  only?: string
  status: 'waiting' | 'done' | 'failed'; error?: string; steps: Record<string, Step>
}

/** What a worker answered, with a person's correction on top. */
export const said = (step: Step): Answers => ({ ...step.answers, ...step.right })

export type Lesson = { id: string; text: string; workers: string[]; task: string; tested: number; at: string; active: boolean }
export type Mistake = {
  task: string; worker: string; got: Answers; right: Answers; at: string
  lesson: string | null; thrownOut: { text: string; why: string }[]
}
export type Idea = { id: string; text: string; worker: string; status: 'asked' | 'yes' | 'no' }
export type Trust = { level: Level; streak: number }

export type State = {
  tasks: Task[]; lessons: Lesson[]; waste: Mistake[]; ideas: Idea[]; trust: Record<string, Trust>
  stopped: boolean; tokens: { day: string; used: number }; next: number
}

export type Limits = {
  model: string; effort: 'low' | 'medium' | 'high'; tokensPerDay: number; agentsAtOnce: number
  startLevel: Level; promoteAfter: { new: number; trusted: number }; spotCheckEvery: number; asksForWork: boolean
}
export type Config = { company: string; workers: Worker[]; limits: Limits }

export type LessonRequest = {
  worker: Worker; input: WorkInput; got: Answers; right: Answers; why: string
  lessons: string[]; thrownOut: { text: string; why: string }[]; team: string[]
}
export type Used = { tokens: number }
/** The part that thinks. The demo uses a scripted one. The real one calls Claude. */
export type Brain = {
  /** The most tokens one call may use. The colony sets this many aside before each call. */
  reserve: number
  work: (r: { config: Config; tools: Tools; worker: Worker; input: WorkInput; lessons: string[] }) => Promise<WorkResult & Used>
  teach: (r: LessonRequest & { config: Config }) => Promise<{ text: string; workers: string[] } & Used>
  suggest: (r: { config: Config; tasks: readonly Task[]; asked: string[] }) => Promise<{ text: string; worker: string } & Used | (Used & { text: null })>
}
