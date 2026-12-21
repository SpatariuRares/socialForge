import type { IdeaCard } from '../../shared/ideaLake'

/** What the owner narrows the board to; an empty value lets every idea through. */
export interface IdeaFilter {
  section: string
  format: string
  /** `subito`, `none` (no priority) or empty for any. */
  priority: '' | 'subito' | 'none'
  /** Text the title must contain, ignoring case and the spaces around it. */
  search: string
}

export const noFilter = (): IdeaFilter => ({ section: '', format: '', priority: '', search: '' })

export const isFiltering = (filter: IdeaFilter) => filter.section !== '' || filter.format !== '' || filter.priority !== '' || filter.search.trim() !== ''

/** The ideas that pass every filter set. */
export function filterIdeas(ideas: IdeaCard[], filter: IdeaFilter): IdeaCard[] {
  const search = filter.search.trim().toLocaleLowerCase()
  return ideas.filter(
    (idea) =>
      (!search || idea.title.toLocaleLowerCase().includes(search)) &&
      (!filter.section || idea.section === filter.section) &&
      (!filter.format || idea.format === filter.format) &&
      (!filter.priority || (filter.priority === 'subito') === (idea.priority === 'subito')),
  )
}

/** The proposed formats the ideas carry, in name order. */
export const formatsOf = (ideas: IdeaCard[]) => [...new Set(ideas.flatMap((idea) => (idea.format ? [idea.format] : [])))].sort((a, b) => a.localeCompare(b))
