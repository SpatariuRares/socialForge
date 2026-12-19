/**
 * Calendar data exchanged between the Studio server and the web app
 * (the body of `GET /api/calendar`).
 */
export interface CalendarPost {
  id: string
  /** ISO date, `YYYY-MM-DD`. */
  date: string
}

export interface CalendarData {
  posts: CalendarPost[]
}
