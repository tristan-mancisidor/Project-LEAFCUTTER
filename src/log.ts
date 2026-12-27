import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

export type Entry = { seq: number; at: string; who: string; did: string; detail: string; prev: string; hash: string }
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const digest = (e: Omit<Entry, 'hash'>) => sha256(JSON.stringify([e.seq, e.at, e.who, e.did, e.detail, e.prev]))

/** A log that only grows. Each line carries the hash of the line before it, so a changed line shows. Lines cut from the end do not. */
export class Log {
  entries: Entry[] = []
  file: string | undefined
  constructor(file?: string) {
    this.file = file
    if (file && existsSync(file))
      this.entries = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Entry)
  }
  add(who: string, did: string, detail = '') {
    const base = { seq: this.entries.length + 1, at: new Date().toISOString(), who, did, detail, prev: this.entries.at(-1)?.hash ?? 'start' }
    const entry = { ...base, hash: digest(base) }
    if (this.file) appendFileSync(this.file, JSON.stringify(entry) + '\n', { mode: 0o600 })
    this.entries.push(entry)
  }
}

/** The number of the first bad line, or null when the log is whole. */
export function firstBadLine(entries: Entry[]): number | null {
  let prev = 'start'
  for (const [i, e] of entries.entries()) {
    if (e.seq !== i + 1 || e.prev !== prev || e.hash !== digest(e)) return i + 1
    prev = e.hash
  }
  return null
}
