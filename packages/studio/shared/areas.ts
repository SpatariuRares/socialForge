/**
 * The areas of Studio: one route each, in navigation order. The server
 * answers every area route with the web app page; the web app picks the
 * screen. An area that is not built yet lists the issues that will build it
 * and shows no data.
 */

export type AreaId = 'ideas' | 'publishing' | 'analytics' | 'voice' | 'community' | 'research' | 'distribution'

export interface AreaIssue {
  number: number
  title: string
}

export interface Area {
  id: AreaId
  label: string
  /** The route of the area, `/<id>`. */
  path: `/${AreaId}`
  /** Built areas have screens; the others say what is coming. */
  built: boolean
  /** One line on what the area is for. */
  summary: string
  /** The issues that build the area (empty for a built area). */
  issues: AreaIssue[]
}

/** Where the issues of the repository live, for the links of unbuilt areas. */
export const ISSUES_URL = 'https://github.com/SpatariuRares/socialForge/issues'

export const AREAS: readonly Area[] = [
  {
    id: 'ideas',
    label: 'Idea Lake',
    path: '/ideas',
    built: true,
    summary: 'Every idea of the profile, from the first spark to the post out.',
    issues: [],
  },
  {
    id: 'publishing',
    label: 'Publishing',
    path: '/publishing',
    built: true,
    summary: 'Plan, approve and queue posts on the calendar.',
    issues: [],
  },
  {
    id: 'analytics',
    label: 'Analytics',
    path: '/analytics',
    built: true,
    summary: 'How each post performs, from its latest Instagram reading.',
    issues: [],
  },
  {
    id: 'voice',
    label: 'Voice',
    path: '/voice',
    built: true,
    summary: 'Save a voice for this profile and generate voiceovers locally.',
    issues: [],
  },
  {
    id: 'community',
    label: 'Community',
    path: '/community',
    built: false,
    summary: 'The comments and messages waiting for an answer.',
    issues: [
      { number: 18, title: 'Inbox of unanswered comments and DMs' },
      { number: 19, title: 'Ideas from comments into the ideas file' },
    ],
  },
  {
    id: 'research',
    label: 'Research',
    path: '/research',
    built: false,
    summary: 'What competitors and the niche are doing.',
    issues: [
      { number: 20, title: 'Niche competitor monitoring' },
      { number: 21, title: 'Niche news alerts' },
    ],
  },
  {
    id: 'distribution',
    label: 'Distribution',
    path: '/distribution',
    built: false,
    summary: 'Reminders and the same post on other channels.',
    issues: [
      { number: 14, title: 'Reminders of scheduled posts in Google Calendar' },
      { number: 22, title: 'Repurpose posts for Shorts, TikTok, LinkedIn and X' },
    ],
  },
]

/** The area that opens by default, at `/`: Publishing, even though the Idea Lake comes first upstream of it. */
export const DEFAULT_AREA: Area = AREAS.find((area) => area.id === 'publishing')!

/** The area a page path names, the default one for `/`, or none. */
export function areaOfPath(pathname: string): Area | undefined {
  if (pathname === '/' || pathname === '') return DEFAULT_AREA
  const trimmed = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  return AREAS.find((area) => area.path === trimmed)
}

/** The settings page: the profiles of this Studio. A page of the web app, not an area. */
export const SETTINGS_PATH = '/settings'

/** Whether a page path is the settings page. */
export const isSettingsPath = (pathname: string): boolean => pathname === SETTINGS_PATH || pathname === `${SETTINGS_PATH}/`
