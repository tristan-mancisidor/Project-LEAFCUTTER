import type { Colony } from '../src/colony.ts'
import { days } from './days.ts'

/** Plays the sample week. Each morning, the news about yesterday's work comes in first. */
export class Week {
  colony: Colony
  day = 0
  #ids: string[][] = []
  constructor(colony: Colony) { this.colony = colony }

  get next() { return days[this.day]?.name ?? null }

  async nextDay() {
    if (!this.next) return
    const day = this.day++
    for (const [i, id] of (this.#ids[day - 1] ?? []).entries()) await this.colony.report(id, days[day - 1]!.bills[i]!.truth)
    this.#ids[day] = (days[day]?.bills ?? []).map((b) => this.colony.add(b.source, b.text).id)
    await this.colony.run()
  }
}
