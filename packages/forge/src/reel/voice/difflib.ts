/**
 * Python's difflib.SequenceMatcher(None, a, b).ratio() for lists of words: the matching blocks of
 * find_longest_match (with the autojunk heuristic of b over 200 items), 2·M / T.
 */

export function ratio(a: readonly string[], b: readonly string[]): number {
  const total = a.length + b.length
  if (!total) return 1.0
  return (2.0 * matches(a, b)) / total
}

/** The number of items in the matching blocks of a and b. */
export function matches(a: readonly string[], b: readonly string[]): number {
  // b2j: where each item of b is, without the popular items when b is long (autojunk).
  const b2j = new Map<string, number[]>()
  b.forEach((item, j) => {
    const at = b2j.get(item)
    if (at) at.push(j)
    else b2j.set(item, [j])
  })
  const popular = new Set<string>()
  const n = b.length
  if (n >= 200) {
    const most = Math.floor(n / 100) + 1
    for (const [item, at] of b2j) if (at.length > most) popular.add(item)
    for (const item of popular) b2j.delete(item)
  }
  const isPopular = (item: string): boolean => popular.has(item)

  const longest = (alo: number, ahi: number, blo: number, bhi: number): [number, number, number] => {
    let [besti, bestj, bestsize] = [alo, blo, 0]
    let j2len = new Map<number, number>()
    for (let i = alo; i < ahi; i++) {
      const next = new Map<number, number>()
      for (const j of b2j.get(a[i]!) ?? []) {
        if (j < blo) continue
        if (j >= bhi) break
        const k = (j2len.get(j - 1) ?? 0) + 1
        next.set(j, k)
        if (k > bestsize) [besti, bestj, bestsize] = [i - k + 1, j - k + 1, k]
      }
      j2len = next
    }
    // Extend with junk-free equal items on both sides (the popular ones count as junk here).
    while (besti > alo && bestj > blo && !isPopular(b[bestj - 1]!) && a[besti - 1] === b[bestj - 1]) {
      besti--
      bestj--
      bestsize++
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && !isPopular(b[bestj + bestsize]!) && a[besti + bestsize] === b[bestj + bestsize]) bestsize++
    while (besti > alo && bestj > blo && isPopular(b[bestj - 1]!) && a[besti - 1] === b[bestj - 1]) {
      besti--
      bestj--
      bestsize++
    }
    while (besti + bestsize < ahi && bestj + bestsize < bhi && isPopular(b[bestj + bestsize]!) && a[besti + bestsize] === b[bestj + bestsize]) bestsize++
    return [besti, bestj, bestsize]
  }

  let found = 0
  const queue: Array<[number, number, number, number]> = [[0, a.length, 0, b.length]]
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!
    const [i, j, k] = longest(alo, ahi, blo, bhi)
    if (!k) continue
    found += k
    if (alo < i && blo < j) queue.push([alo, i, blo, j])
    if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi])
  }
  return found
}
