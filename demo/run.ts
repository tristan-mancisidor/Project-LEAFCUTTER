/** The sample week in the terminal. Here a stand-in for a person answers each question. */
import { loadConfig } from '../src/config.ts'
import { Colony } from '../src/colony.ts'
import { tools } from '../colony/tools.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Store } from '../src/store.ts'
import { demoBrain } from './brain.ts'
import { Week } from './week.ts'

const dir = mkdtempSync(join(tmpdir(), 'leafcutter-'))
const colony = new Colony({ config: loadConfig(fileURLToPath(new URL('../colony', import.meta.url)), tools), tools, brain: demoBrain(), store: new Store(dir) })
const week = new Week(colony)
let shown = 0
const DETAIL = new Set(['mistake', 'learned', 'lesson thrown out', 'promoted', 'moved down', 'denied', 'asked for work'])
const news = () => { for (const e of colony.log.entries.slice(shown)) if (DETAIL.has(e.did)) console.log(`  ${e.who} ${e.did}: ${e.detail}`); shown = colony.log.entries.length }

try {
  while (week.next) {
    console.log(`\n${week.next}`)
    const before = colony.s.tasks.length
    await week.nextDay()
    news()
    let asked = 0
    for (let cards = colony.cards(); cards.length; cards = colony.cards()) {
      const c = cards[0]!
      asked++
      console.log(`  ? ${c.question} ${c.facts.join(' ')} -> ${c.yes}`)
      await colony.answer(c.id, c.hash, true)
      await colony.run()
    }
    news()
    console.log(`  ${colony.s.tasks.length - before} tasks, ${asked} questions for a person`)
  }
  console.log(`\nLessons learned: ${colony.s.lessons.length}\n${colony.s.lessons.map((l) => `  ${l.text} (tried on ${l.tested} cases)`).join('\n')}`)
} finally { rmSync(dir, { recursive: true }) }
