import type { Colony } from '../src/colony.ts'
import { days } from './days.ts'

/** Plays the sample week. Each morning, the news about yesterday's work comes in first. */
export class Week {
  colony: Colony
  day = 0
  #ids: string[] = []
  constructor(colony: Colony) { this.colony = colony }

  get next() { return days[this.day]?.name ?? null }

  async nextDay() {
    if (!this.next || this.colony.s.tasks.some((t) => t.status === 'waiting')) return
    const news = days[this.day - 1]?.papers ?? []
    const old = this.#ids
    this.#ids = days[this.day++]!.papers.map((p) => this.colony.add(p.source, p.text).id)
    for (const [i, id] of old.entries()) await this.colony.report(id, news[i]!.truth)
    await this.colony.run()
  }
}
