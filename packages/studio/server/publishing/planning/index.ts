import { join } from 'node:path'
import type { CalendarSource } from '../calendar'
import { dayRefusal } from '../../../shared/postOffers'
import { calendarId, datedFolderName, isRealDay } from '../../../shared/postIdentity'
import { localToday } from '../signals/days'
import { moveDelivery } from './move'
import { changeReadiness } from './readiness'
import { candidateOffersOf, offersOf, withOffers } from '../offers'
import { entry, inspectPlan, stateRoot, type EditTarget, type PlanningConfig } from './targets'

export type { PlanningConfig } from './targets'

const refuse = (error: string, status = 409) => ({ status, body: { error } })
const stale = () => refuse('The post or its status changed. Refresh the calendar and try again.')

/** Every mutation is re-resolved against the current calendar, including its queue. */
export function createPlanner(config: PlanningConfig, source: CalendarSource) {
  const snapshot = async () => inspectPlan(await source(), config)
  const today = () => (config.today ?? localToday)()
  // Include local scheduler writes in the same lane. Approval and enqueueing must
  // not race, and calendar readers should never see half of a folder move.
  let previous: Promise<unknown> = Promise.resolve()
  const run = <T>(action: () => Promise<T>) => {
    const result = previous.then(action, action)
    previous = result.catch(() => {})
    return result
  }

  async function save(body: Record<string, unknown>) {
    const { post, candidate, current, from, date, readiness } = body
    // One day for the whole request: the past-day rule and the offers read the same today.
    const day = today()
    const dated = typeof post === 'string'
    const keys = [dated ? 'post' : 'candidate', 'current', date === undefined ? 'readiness' : 'date']
    if (dated) keys.push('from')
    if (Object.keys(body).some((key) => !keys.includes(key)) ||
        (dated ? typeof from !== 'string' : typeof candidate !== 'string') ||
        (current !== 'draft' && current !== 'approved')) return refuse('Invalid plan edit.', 400)
    if (date === null) {
      if (!dated) return refuse('Only a post on the calendar can be taken off it.', 400)
    } else if (date !== undefined) {
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isRealDay(date)) {
        return refuse('Choose a valid calendar date.', 422)
      }
      const past = dayRefusal(date, day)
      if (past) return refuse(past, 422)
    } else if (readiness !== 'draft' && readiness !== 'approved') {
      return refuse('Choose Draft or Approved.', 422)
    }

    try {
      const plan = await snapshot()
      const target = dated ? plan.posts.get(post) : plan.pool.get(String(candidate))
      if (!target || target.date !== from || target.state !== current) return stale()
      if (!(await stillLocal(target, config))) return stale()
      const { contentId, state, delivery } = target
      // The post must offer the change: refused with the reason its offers give.
      const context = { today: day, plan }
      const dayOffers = dated ? offersOf(plan.calendar, plan.calendar.posts.find((item) => item.id === post)!, context) : undefined
      const offers = dayOffers ?? candidateOffersOf(plan.calendar, plan.calendar.candidatePool!.find((item) => item.id === candidate)!, context)
      if (date === null) {
        const offer = dayOffers?.unplan
        if (!offer) return refuse('Only a post on the calendar can be taken off it.', 400)
        if (!offer.ok) return refuse(offer.reason)
        return { status: 200, body: await unplan(target) }
      }
      if (typeof date === 'string') {
        const offer = offers.move
        if (!offer.ok) return refuse(offer.reason)
        const destination = delivery?.target
        if (offer.by !== 'plan' || !delivery || !destination) return stale()
        const targetName = datedFolderName(date, contentId)
        await moveDelivery({
          sourceRoot: delivery.folder.dir, sourceName: delivery.name,
          targetRoot: destination.dir, targetName,
          contentId, rendersDir: config.rendersDir,
        })
        const id = calendarId(destination.label + '/' + targetName, destination.kind)
        return { status: 200, body: { id, date, readiness: state } }
      }
      if (readiness !== 'draft' && readiness !== 'approved') return refuse('Choose Draft or Approved.', 422)
      const offer = readiness === 'approved' ? offers.approve : offers.returnToDraft
      if (!offer.ok) return refuse(offer.reason)
      await changeReadiness(config, target, readiness)
      return { status: 200, body: { id: post ?? candidate, date: from, readiness } }
    } catch {
      return refuse('Edit not saved. Check the post folders and reload before retrying.')
    }
  }

  /** Off the calendar: the delivery goes back to its drafts folder, undated, and the content back to the drafts. */
  async function unplan(target: EditTarget) {
    const { contentId, state, delivery } = target
    const draft = delivery?.draft
    if (!delivery || !draft) throw new Error('No drafts folder')
    const there = { sourceRoot: delivery.folder.dir, sourceName: delivery.name, targetRoot: draft.dir, targetName: contentId }
    await moveDelivery({ ...there, contentId, rendersDir: config.rendersDir })
    if (state === 'approved') {
      try {
        await changeReadiness(config, { ...target, delivery: { folder: draft, name: contentId } }, 'draft')
      } catch (error) {
        await moveDelivery({
          sourceRoot: there.targetRoot, sourceName: there.targetName, targetRoot: there.sourceRoot, targetName: there.sourceName,
          contentId, rendersDir: config.rendersDir,
        })
        throw error
      }
    }
    return { id: contentId, readiness: 'draft' as const }
  }

  /** The calendar with its offers, outside the lane: for a write already running in it. */
  const offered = async () => {
    const plan = await snapshot()
    return withOffers(plan.calendar, { today: today(), plan })
  }
  const load = () => run(offered)
  return { load, offered, save, run }
}

export type Planner = ReturnType<typeof createPlanner>

async function stillLocal(target: EditTarget, config: PlanningConfig) {
  const id = target.contentId
  const root = stateRoot(config.project, target.state === 'approved' ? 'approved' : 'drafts')
  const folder = join(root, id)
  if (!(await entry(config.project.contentDir))?.isDirectory() || !(await entry(root))?.isDirectory() ||
      !(await entry(folder))?.isDirectory() || !(await entry(join(folder, 'copy.json')))?.isFile()) return false
  if (await entry(join(folder, 'publication.json'))) return false
  const other = stateRoot(config.project, target.state === 'approved' ? 'drafts' : 'approved')
  if (await entry(join(other, id)) || await entry(join(stateRoot(config.project, 'published'), id))) return false
  return true
}
