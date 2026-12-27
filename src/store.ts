import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { State } from './types.ts'

const empty = (): State => ({
  tasks: [], lessons: [], waste: [], ideas: [], trust: {}, stopped: false, tokens: { day: '', used: 0 }, next: 1,
})

/** Keeps the colony's memory in one file. With no folder it stays in memory, which the tests use. */
export class Store {
  state: State
  dir: string | undefined
  constructor(dir?: string) {
    this.dir = dir
    if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 })
    const file = dir && join(dir, 'colony.json')
    this.state = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as State : empty()
  }
  save() {
    if (!this.dir) return
    const file = join(this.dir, 'colony.json')
    // Write a new file, then swap it in. A crash halfway cannot damage the old one.
    writeFileSync(`${file}.new`, JSON.stringify(this.state, null, 1), { mode: 0o600 })
    renameSync(`${file}.new`, file)
  }
}
