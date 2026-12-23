/** Times as the files of the prompter hold them. */

/** `date` in the local time zone, to the second: 2026-12-23T18:30:00+01:00. */
export function withOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset()
  const local = new Date(date.getTime() + minutes * 60_000).toISOString().slice(0, 19)
  const two = (value: number): string => String(Math.floor(value)).padStart(2, '0')
  return `${local}${minutes < 0 ? '-' : '+'}${two(Math.abs(minutes) / 60)}:${two(Math.abs(minutes) % 60)}`
}

/** Seconds to the hundredth, finer than a frame of video. */
export const hundredths = (seconds: number): number => Math.round(seconds * 100) / 100
