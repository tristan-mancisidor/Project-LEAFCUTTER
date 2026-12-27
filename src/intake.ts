import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { Colony } from './colony.ts'
import type { Answers } from './types.ts'

const MAX_FILE = 200_000

/** Reads each new file once, then moves it out of the way. Links and very large files are left alone. */
function take(folder: string, taken: string, ending: RegExp, use: (name: string, text: string) => void) {
  for (const name of readdirSync(folder).filter((f) => ending.test(f) && !f.startsWith('.')).sort()) {
    const file = join(folder, name)
    const info = lstatSync(file)
    if (!info.isFile() || info.size > MAX_FILE) continue
    const text = readFileSync(file, 'utf8')
    mkdirSync(taken, { recursive: true, mode: 0o700 })
    // Move first. A crash after this can lose a task, but it can never do one twice.
    renameSync(file, join(taken, `${Date.now()}-${name}`))
    use(name, text)
  }
}

/** New work comes from colony/inbox. News about finished work comes from colony/outcomes. */
export async function checkFolders(colony: Colony, dir: string, state: string) {
  const news: (() => Promise<unknown>)[] = []
  take(join(dir, 'outcomes'), join(state, 'taken-outcomes'), /\.json$/, (name, text) => {
    news.push(async () => {
      try {
        const o = JSON.parse(text) as { task: string; ok?: boolean; worker: string; right: Answers }
        await colony.report(o.task, o.ok === true ? { ok: true } : { worker: o.worker, right: o.right ?? {} })
      } catch (e) { colony.log.add('colony', 'could not read', `${name}: ${(e as Error).message}`) }
    })
  })
  for (const tell of news) await tell()
  take(join(dir, 'inbox'), join(state, 'taken-inbox'), /\.(txt|md|csv|json|eml)$/, (name, text) => { colony.add(name, text) })
}
