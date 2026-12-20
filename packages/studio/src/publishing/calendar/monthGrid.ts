export interface GridDay {
  /** ISO date, `YYYY-MM-DD`. */
  date: string
  /** Day of the month, 1-31. */
  day: number
  /** False for the padding days that belong to the previous or next month. */
  inMonth: boolean
}

/**
 * The weeks of a month as a calendar shows them: Monday first, seven days per
 * week, padded with days of the previous and next month.
 *
 * @param year full year, e.g. 2026
 * @param month 1-12
 */
export function monthGrid(year: number, month: number): GridDay[][] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const leading = (first.getUTCDay() + 6) % 7
  const total = Math.ceil((leading + daysInMonth) / 7) * 7

  const weeks: GridDay[][] = []
  for (let index = 0; index < total; index++) {
    const date = new Date(Date.UTC(year, month - 1, 1 - leading + index))
    if (index % 7 === 0) weeks.push([])
    weeks[weeks.length - 1].push({
      date: date.toISOString().slice(0, 10),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month - 1,
    })
  }
  return weeks
}
