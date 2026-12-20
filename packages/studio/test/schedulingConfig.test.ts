import { describe, expect, it } from 'vitest'
import { schedulingConfigFromEnv } from '../server/publishing/scheduling/config'
import { delimiter } from 'node:path'

describe('schedulingConfigFromEnv', () => {
  it('has no suggested times and no quiet hours by default, and a spacing of 2 hours', () => {
    expect(schedulingConfigFromEnv({})).toEqual({ times: [], spacingMinutes: 120 })
  })

  it('reads the suggested times, the spacing and the quiet hours', () => {
    const env = { STUDIO_SCHEDULE_TIMES: '18:30, 09:00,18:30', STUDIO_SCHEDULE_SPACING_MINUTES: '90', STUDIO_QUIET_HOURS: '23:00-06:30' }
    expect(schedulingConfigFromEnv(env)).toEqual({ times: ['09:00', '18:30'], spacingMinutes: 90, quietHours: { from: '23:00', to: '06:30' } })
  })

  it('throws on a value it cannot read', () => {
    expect(() => schedulingConfigFromEnv({ STUDIO_SCHEDULE_TIMES: '9:00' })).toThrow('STUDIO_SCHEDULE_TIMES: "9:00" is not a time HH:MM')
    expect(() => schedulingConfigFromEnv({ STUDIO_SCHEDULE_SPACING_MINUTES: '2h' })).toThrow(/STUDIO_SCHEDULE_SPACING_MINUTES must be a whole number/)
    expect(() => schedulingConfigFromEnv({ STUDIO_QUIET_HOURS: '22:00' })).toThrow('STUDIO_QUIET_HOURS: "22:00" must be HH:MM-HH:MM, two different times')
  })

  it('reads the account publication.json records, without its @, and refuses one that is not an account', () => {
    expect(schedulingConfigFromEnv({ STUDIO_INSTAGRAM_ACCOUNT: ' @example.page ' })).toMatchObject({ account: 'example.page' })
    expect(() => schedulingConfigFromEnv({ STUDIO_INSTAGRAM_ACCOUNT: 'example page' })).toThrow('STUDIO_INSTAGRAM_ACCOUNT: "example page" is not an Instagram account')
  })

  it('reads explicit absolute media roots and rejects empty or relative entries', () => {
    expect(schedulingConfigFromEnv({ STUDIO_MEDIA_ROOTS: `/delivery/one${delimiter}/delivery/two` }).mediaRoots)
      .toEqual(['/delivery/one', '/delivery/two'])
    expect(() => schedulingConfigFromEnv({ STUDIO_MEDIA_ROOTS: `/delivery${delimiter}` })).toThrow('STUDIO_MEDIA_ROOTS: entries must not be empty')
    expect(() => schedulingConfigFromEnv({ STUDIO_MEDIA_ROOTS: `relative${delimiter}/absolute` })).toThrow('STUDIO_MEDIA_ROOTS: every entry must be an absolute path')
  })

  it('reads the time zone slots are written in, and refuses one that is not an IANA time zone', () => {
    expect(schedulingConfigFromEnv({ STUDIO_TIMEZONE: ' Europe/Rome ' })).toMatchObject({ timeZone: 'Europe/Rome' })
    expect(() => schedulingConfigFromEnv({ STUDIO_TIMEZONE: 'Rome' })).toThrow('STUDIO_TIMEZONE: "Rome" is not an IANA time zone')
  })
})
