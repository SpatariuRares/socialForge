/**
 * Python's difflib.unified_diff on lists of lines, with SequenceMatcher(None, a, b) step for
 * step (no junk, autojunk on: an element of b that is more than 1% of it is popular once b has
 * 200 lines or more), so the difference `check` prints is ReelForge's to the character.
 */

type Opcode = [tag: 'replace' | 'delete' | 'insert' | 'equal', i1: number, i2: number, j1: number, j2: number]
type Match = [a: number, b: number, size: number]

class SequenceMatcher {
  private readonly b2j = new Map<string, number[]>()

  private readonly a: readonly string[]
  private readonly b: readonly string[]
  constructor(
    a: readonly string[],
    b: readonly string[],
  ) {
    this.a = a
    this.b = b
    b.forEach((element, i) => {
      const indices = this.b2j.get(element)
      if (indices) indices.push(i)
      else this.b2j.set(element, [i])
    })
    if (b.length >= 200) {
      const ntest = Math.floor(b.length / 100) + 1
      for (const [element, indices] of [...this.b2j]) if (indices.length > ntest) this.b2j.delete(element)
    }
  }

  private longest(alo: number, ahi: number, blo: number, bhi: number): Match {
    const { a, b } = this
    let [besti, bestj, bestsize] = [alo, blo, 0]
    let j2len = new Map<number, number>()
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>()
      for (const j of this.b2j.get(a[i]!) ?? []) {
        if (j < blo) continue
        if (j >= bhi) break
        const k = (j2len.get(j - 1) ?? 0) + 1
        next.set(j, k)
        if (k > bestsize) [besti, bestj, bestsize] = [i - k + 1, j - k + 1, k]
      }
      j2len = next
    }
    // No junk: only the extensions over equal elements apply (popular ones included).
    while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) [besti, bestj, bestsize] = [besti - 1, bestj - 1, bestsize + 1]
    while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) bestsize += 1
    return [besti, bestj, bestsize]
  }

  private matchingBlocks(): Match[] {
    const [la, lb] = [this.a.length, this.b.length]
    const queue: Array<[number, number, number, number]> = [[0, la, 0, lb]]
    const blocks: Match[] = []
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop()!
      const found = this.longest(alo, ahi, blo, bhi)
      const [i, j, k] = found
      if (k) {
        blocks.push(found)
        if (alo < i && blo < j) queue.push([alo, i, blo, j])
        if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi])
      }
    }
    blocks.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2])
    let [i1, j1, k1] = [0, 0, 0]
    const adjacent: Match[] = []
    for (const [i2, j2, k2] of blocks) {
      if (i1 + k1 === i2 && j1 + k1 === j2) k1 += k2
      else {
        if (k1) adjacent.push([i1, j1, k1])
        ;[i1, j1, k1] = [i2, j2, k2]
      }
    }
    if (k1) adjacent.push([i1, j1, k1])
    adjacent.push([la, lb, 0])
    return adjacent
  }

  private opcodes(): Opcode[] {
    let [i, j] = [0, 0]
    const answer: Opcode[] = []
    for (const [ai, bj, size] of this.matchingBlocks()) {
      const tag = i < ai && j < bj ? 'replace' : i < ai ? 'delete' : j < bj ? 'insert' : ''
      if (tag) answer.push([tag, i, ai, j, bj])
      ;[i, j] = [ai + size, bj + size]
      if (size) answer.push(['equal', ai, i, bj, j])
    }
    return answer
  }

  grouped(n = 3): Opcode[][] {
    let codes = this.opcodes()
    if (!codes.length) codes = [['equal', 0, 1, 0, 1]]
    if (codes[0]![0] === 'equal') {
      const [tag, i1, i2, j1, j2] = codes[0]!
      codes[0] = [tag, Math.max(i1, i2 - n), i2, Math.max(j1, j2 - n), j2]
    }
    if (codes.at(-1)![0] === 'equal') {
      const [tag, i1, i2, j1, j2] = codes.at(-1)!
      codes[codes.length - 1] = [tag, i1, Math.min(i2, i1 + n), j1, Math.min(j2, j1 + n)]
    }
    const groups: Opcode[][] = []
    let group: Opcode[] = []
    for (const code of codes) {
      let [tag, i1, i2, j1, j2] = code
      if (tag === 'equal' && i2 - i1 > n + n) {
        group.push([tag, i1, Math.min(i2, i1 + n), j1, Math.min(j2, j1 + n)])
        groups.push(group)
        group = []
        ;[i1, j1] = [Math.max(i1, i2 - n), Math.max(j1, j2 - n)]
      }
      group.push([tag, i1, i2, j1, j2])
    }
    if (group.length && !(group.length === 1 && group[0]![0] === 'equal')) groups.push(group)
    return groups
  }
}

function range(start: number, stop: number): string {
  let beginning = start + 1
  const length = stop - start
  if (length === 1) return `${beginning}`
  if (!length) beginning -= 1
  return `${beginning},${length}`
}

/** difflib.unified_diff(a, b, fromfile, tofile, lineterm="") as a list of lines. */
export function unifiedDiff(a: readonly string[], b: readonly string[], fromfile: string, tofile: string): string[] {
  const lines: string[] = []
  for (const group of new SequenceMatcher(a, b).grouped(3)) {
    if (!lines.length) lines.push(`--- ${fromfile}`, `+++ ${tofile}`)
    const [first, last] = [group[0]!, group.at(-1)!]
    lines.push(`@@ -${range(first[1], last[2])} +${range(first[3], last[4])} @@`)
    for (const [tag, i1, i2, j1, j2] of group) {
      if (tag === 'equal') {
        for (const line of a.slice(i1, i2)) lines.push(' ' + line)
        continue
      }
      if (tag === 'replace' || tag === 'delete') for (const line of a.slice(i1, i2)) lines.push('-' + line)
      if (tag === 'replace' || tag === 'insert') for (const line of b.slice(j1, j2)) lines.push('+' + line)
    }
  }
  return lines
}
