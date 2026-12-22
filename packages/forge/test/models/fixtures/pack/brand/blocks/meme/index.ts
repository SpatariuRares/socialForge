// «meme»: the built-in image block with a title on up to two lines; the title may be left out
// when the meme's own lettering already says it.
import { block, image, py, tooLong, type Check, type PyDict } from '@social-forge/models'

const WORDS = { tag: 3, title: 10 }
const TITLE_CHARS = 45

function memeProblems(slide: PyDict, check: Check): string[] {
  const short = py.dict(slide, { title: [...String(py.get(slide, 'title', ''))].slice(0, image.TITLE_CHARS).join('') })
  const found = image
    .imageSlideProblems(short, check)
    .filter((problem) => !problem.includes('«image» shows only') && !(!py.truthy(py.get(slide, 'title')) && problem.includes('title missing')))
  if (py.truthy(py.get(slide, 'title'))) {
    found.push(...tooLong(slide, check.where, WORDS, check.names))
    if (py.len(py.item(slide, 'title')) > TITLE_CHARS) found.push(`${check.where}: «${check.name('title')}» over ${TITLE_CHARS} characters, it does not fit two lines`)
  }
  return [...new Set(found)]
}

export const BLOCK = block({ ...image.BLOCK, name: 'meme', check: memeProblems })
