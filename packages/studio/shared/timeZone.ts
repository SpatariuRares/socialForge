/**
 * Days and offsets in a profile's time zone (an IANA name such as
 * `Europe/Rome`), shared by the server and the web app. Without a time zone
 * they use this machine's, as Studio always did.
 */

const pad = (value: number) => String(value).padStart(2, '0')

/** The offset of `zone` at an instant, in minutes east of UTC. */
function offsetAt(zone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(new Date(instant))
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value)
  const wall = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'))
  return Math.round((wall - Math.floor(instant / 60_000) * 60_000) / 60_000)
}

/**
 * The offset, in minutes east of UTC, of a wall time (`YYYY-MM-DD`,
 * `HH:MM`) in `zone`. A time the clocks skip takes the offset in force after
 * the change.
 */
export function offsetIn(zone: string | undefined, date: string, time: string): number {
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  if (!zone) return -new Date(year, month - 1, day, hours, minutes).getTimezoneOffset()
  const wall = Date.UTC(year, month - 1, day, hours, minutes)
  // The offsets around the wall time; the right one gives back the same wall time.
  const candidates = [offsetAt(zone, wall - 86_400_000), offsetAt(zone, wall + 86_400_000)]
  const fits = candidates.filter((offset) => offsetAt(zone, wall - offset * 60_000) === offset)
  return fits.length > 0 ? fits[0] : Math.max(...candidates)
}

/** Today's date in `zone`, `YYYY-MM-DD`. */
export function todayIn(zone: string | undefined, now: Date = new Date()): string {
  if (!zone) return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

/** The wall time now in `zone`, `YYYY-MM-DDTHH:MM`, as a `datetime-local` input holds it. */
export function nowIn(zone: string | undefined, now: Date = new Date()): string {
  if (!zone) return `${todayIn(undefined, now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '00'
  return `${todayIn(zone, now)}T${part('hour')}:${part('minute')}`
}

/** Whether `zone` is a time zone this runtime knows. */
export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
