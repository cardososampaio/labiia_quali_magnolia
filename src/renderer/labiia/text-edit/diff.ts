/**
 * Where each passage of a text is after the text was edited.
 *
 * The editor gives only the text before and after, so the two are compared
 * word by word: runs of words that appear once in both anchor the comparison,
 * which keeps it fast in long texts with changes far apart, and text cut from
 * one place and pasted in another is recognised, so its coded passages go
 * with it. All positions are code points, as everywhere passages are stored.
 *
 * Line endings are not what the person edits (a text field turns them all
 * into "\n"), so they count as equal and the unchanged ones are kept as the
 * document had them.
 */

export interface Span { start: number; end: number }

export interface TextMapping {
  /** Where [start, end) of the old text is now; null when its words are gone. */
  map: (start: number, end: number) => Span | null
  /** Where a position of the old text is now. */
  point: (position: number) => number
  /** Code points written and erased. */
  added: number
  removed: number
}

export interface TextChange {
  /** The edited text, with the line endings of the old one. */
  content: string
  mapping: TextMapping
}

const enum Kind { Space, Word, Mark, Break }

interface Tokens {
  text: string
  ids: Int32Array
  kinds: Uint8Array
  /** Start of each token in code points and in UTF-16 units; one more entry for the end. */
  cp: Int32Array
  at: Int32Array
  length: number
}

const TOKEN = /\r\n|\r|\n|[^\S\r\n]+|[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|[\p{L}\p{N}_][\p{L}\p{M}\p{N}_]*|./gsu
const WORDISH = /^[\p{L}\p{N}_]/u
const BREAK_ID = 0

/** Each distinct piece is numbered and classified once: texts repeat their words. */
interface Dictionary { ids: Map<string, number>; kinds: Kind[] }

function tokenize(text: string, dictionary: Dictionary): Tokens {
  const pieces = text.match(TOKEN) ?? []
  const n = pieces.length
  const ids = new Int32Array(n)
  const kinds = new Uint8Array(n)
  const cp = new Int32Array(n + 1)
  const at = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) {
    const piece = pieces[i]
    const first = piece.charCodeAt(0)
    let count = piece.length
    for (let k = 0; k < piece.length; k++) {
      const c = piece.charCodeAt(k)
      if (c >= 0xd800 && c <= 0xdbff && k + 1 < piece.length) { count--; k++ }
    }
    cp[i + 1] = cp[i] + count
    at[i + 1] = at[i] + piece.length
    if (first === 10 || first === 13) { ids[i] = BREAK_ID; kinds[i] = Kind.Break; continue }
    let id = dictionary.ids.get(piece)
    if (id === undefined) {
      dictionary.ids.set(piece, (id = dictionary.ids.size + 1))
      dictionary.kinds[id] = WORDISH.test(piece) ? Kind.Word : /^\s/.test(piece) ? Kind.Space : Kind.Mark
    }
    ids[i] = id
    kinds[i] = dictionary.kinds[id]
  }
  return { text, ids, kinds, cp, at, length: n }
}

// ── Matching ──────────────────────────────────────────────────────────

const ANCHOR_SIZES = [8, 4, 3]
/** Past this many differences the step-by-step comparison gives up. */
const MAX_DIFFERENCES = 1500

/** match[i] = the token of `b` that token i of `a` still is, or -1. */
function matchTokens(a: Int32Array, b: Int32Array): Int32Array {
  const match = new Int32Array(a.length).fill(-1)
  const todo: number[] = [0, a.length, 0, b.length]
  while (todo.length) {
    let b1 = todo.pop()!
    let b0 = todo.pop()!
    let a1 = todo.pop()!
    let a0 = todo.pop()!
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) match[a0++] = b0++
    while (a1 > a0 && b1 > b0 && a[a1 - 1] === b[b1 - 1]) match[--a1] = --b1
    if (a0 === a1 || b0 === b1) continue

    let anchors: number[] = []
    for (const size of ANCHOR_SIZES) {
      if (a1 - a0 < size || b1 - b0 < size) continue
      anchors = uniqueRuns(a, a0, a1, b, b0, b1, size)
      if (anchors.length) break
    }
    if (anchors.length) {
      let atA = a0
      let atB = b0
      for (let k = 0; k < anchors.length; k += 2) {
        let i = anchors[k]
        let j = anchors[k + 1]
        if (i < atA || j < atB) continue
        todo.push(atA, i, atB, j)
        while (i < a1 && j < b1 && a[i] === b[j]) match[i++] = j++
        atA = i
        atB = j
      }
      todo.push(atA, a1, atB, b1)
      continue
    }
    if (stepByStep(a, a0, a1, b, b0, b1, match)) continue
    // Too different to compare as a whole (the same lines over and over,
    // changed everywhere): line by line, when the lines still correspond.
    const linesA = breaks(a, a0, a1)
    const linesB = breaks(b, b0, b1)
    if (linesA.length && linesA.length === linesB.length) {
      let atA = a0
      let atB = b0
      linesA.forEach((end, k) => {
        match[end] = linesB[k]
        todo.push(atA, end, atB, linesB[k])
        atA = end + 1
        atB = linesB[k] + 1
      })
      todo.push(atA, a1, atB, b1)
    }
  }
  return match
}

function breaks(ids: Int32Array, from: number, to: number): number[] {
  const out: number[] = []
  for (let i = from; i < to; i++) if (ids[i] === BREAK_ID) out.push(i)
  return out
}

/** The runs of `size` tokens found exactly once on each side, as [i, j, i, j…]:
 *  the longest chain of them that is in the same order on both. */
function uniqueRuns(a: Int32Array, a0: number, a1: number, b: Int32Array, b0: number, b1: number, size: number): number[] {
  const hash = (ids: Int32Array, i: number): number => {
    let h = 0
    for (let k = 0; k < size; k++) h = (Math.imul(h, 1000003) + ids[i + k] + 1) | 0
    return h
  }
  const inA = new Map<number, number>()
  for (let i = a0; i + size <= a1; i++) {
    const h = hash(a, i)
    inA.set(h, inA.has(h) ? -1 : i)
  }
  const inB = new Map<number, number>()
  for (let j = b0; j + size <= b1; j++) {
    const h = hash(b, j)
    if (inA.has(h)) inB.set(h, inB.has(h) ? -1 : j)
  }
  const pairs: [number, number][] = []
  for (const [h, i] of inA) {
    const j = inB.get(h)
    if (i < 0 || j === undefined || j < 0) continue
    let same = true
    for (let k = 0; k < size && same; k++) same = a[i + k] === b[j + k]
    if (same) pairs.push([i, j])
  }
  pairs.sort((x, y) => x[0] - y[0])
  // Longest increasing subsequence on the second side.
  const tails: number[] = []
  const before = new Int32Array(pairs.length)
  for (let p = 0; p < pairs.length; p++) {
    const j = pairs[p][1]
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[tails[mid]][1] < j) lo = mid + 1
      else hi = mid
    }
    before[p] = lo ? tails[lo - 1] : -1
    tails[lo] = p
  }
  const chain: number[] = []
  for (let p = tails.length ? tails[tails.length - 1] : -1; p >= 0; p = before[p]) chain.push(p)
  return chain.reverse().flatMap((p) => pairs[p])
}

/** Myers' comparison of a stretch; false when it differs too much. */
function stepByStep(a: Int32Array, a0: number, a1: number, b: Int32Array, b0: number, b1: number, match: Int32Array): boolean {
  const n = a1 - a0
  const m = b1 - b0
  const max = Math.min(n + m, MAX_DIFFERENCES)
  const offset = max + 1
  const v = new Int32Array(2 * max + 3)
  const trace: Int32Array[] = []
  for (let d = 0; d <= max; d++) {
    // What the step before reached, for walking back.
    trace.push(v.slice(offset - d, offset + d + 1))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) { x++; y++ }
      v[offset + k] = x
      if (x >= n && y >= m) {
        walkBack(trace, d, n, m, a0, b0, match)
        return true
      }
    }
  }
  return false
}

function walkBack(trace: Int32Array[], last: number, n: number, m: number, a0: number, b0: number, match: Int32Array): void {
  let x = n
  let y = m
  for (let d = last; d > 0; d--) {
    const v = trace[d] // diagonals -d..d as the step before left them
    const k = x - y
    const down = k === -d || (k !== d && v[d + k - 1] < v[d + k + 1])
    const prevK = down ? k + 1 : k - 1
    const prevX = v[d + prevK]
    const startX = down ? prevX : prevX + 1
    while (x > startX && y > startX - k) match[a0 + --x] = b0 + --y
    x = prevX
    y = prevX - prevK
  }
  while (x > 0 && y > 0) match[a0 + --x] = b0 + --y
}

/**
 * Where text was only erased, or only written, the same change can often be
 * read as starting a few words earlier or later ("the dog. The cat"). The
 * reading that takes whole lines or sentences is chosen, so that a paragraph
 * moved or erased is seen as that paragraph.
 */
function alignToBoundaries(t: Tokens, taken: Uint8Array, kept: (i: number) => boolean, shift: (from: number, to: number) => void): void {
  const score = (p: number): number => {
    if (p === 0 || p === t.length || t.kinds[p - 1] === Kind.Break) return 6
    if (p >= 2 && t.kinds[p - 1] === Kind.Space && /[.!?…]/.test(t.text.slice(t.at[p - 2], t.at[p - 1]))) return 4
    if (t.kinds[p - 1] !== Kind.Word && t.kinds[p] === Kind.Word) return 2
    return 0
  }
  let i = 0
  while (i < t.length) {
    if (!taken[i]) { i++; continue }
    let end = i
    while (end < t.length && taken[end]) end++
    let left = 0
    while (i - left - 1 >= 0 && kept(i - left - 1) && t.ids[i - left - 1] === t.ids[end - left - 1]) left++
    let right = 0
    while (end + right < t.length && kept(end + right) && t.ids[i + right] === t.ids[end + right]) right++
    let best = 0
    let bestScore = score(i) + score(end)
    for (let s = -left; s <= right; s++) {
      const value = score(i + s) + score(end + s)
      if (value > bestScore) { best = s; bestScore = value }
    }
    if (best) {
      shift(i, best)
      for (let k = i; k < end; k++) taken[k] = 0
      for (let k = i + best; k < end + best; k++) taken[k] = 1
    }
    i = end + Math.max(best, 0)
  }
}

/** Slides the erasures and the writings that stand alone to line and sentence boundaries. */
function tidy(a: Tokens, b: Tokens, match: Int32Array): void {
  const n = a.length
  const from = new Int32Array(b.length).fill(-1)
  for (let i = 0; i < n; i++) if (match[i] >= 0) from[match[i]] = i

  // Erasures: nothing written between the words around them.
  const erased = new Uint8Array(n)
  for (let i = 0; i < n;) {
    if (match[i] >= 0) { i++; continue }
    let end = i
    while (end < n && match[end] < 0) end++
    const after = i === 0 ? 0 : match[i - 1] + 1
    const next = end === n ? b.length : match[end]
    if (next === after) erased.fill(1, i, end)
    i = end
  }
  alignToBoundaries(a, erased, (i) => match[i] >= 0, (start, by) => {
    let end = start
    while (end < n && erased[end]) end++
    const length = end - start
    if (by < 0) {
      for (let k = start - 1; k >= start + by; k--) { match[k + length] = match[k]; match[k] = -1 }
    } else {
      for (let k = end; k < end + by; k++) { match[k - length] = match[k]; match[k] = -1 }
    }
  })

  from.fill(-1)
  for (let i = 0; i < n; i++) if (match[i] >= 0) from[match[i]] = i
  const written = new Uint8Array(b.length)
  for (let j = 0; j < b.length;) {
    if (from[j] >= 0) { j++; continue }
    let end = j
    while (end < b.length && from[end] < 0) end++
    const after = j === 0 ? 0 : from[j - 1] + 1
    const next = end === b.length ? n : from[end]
    if (next === after) written.fill(1, j, end)
    j = end
  }
  alignToBoundaries(b, written, (j) => from[j] >= 0, (start, by) => {
    let end = start
    while (end < b.length && written[end]) end++
    const length = end - start
    if (by < 0) {
      for (let k = start - 1; k >= start + by; k--) { const i = from[k]; match[i] = k + length; from[k + length] = i; from[k] = -1 }
    } else {
      for (let k = end; k < end + by; k++) { const i = from[k]; match[i] = k - length; from[k - length] = i; from[k] = -1 }
    }
  })
}

// ── Cut and pasted ────────────────────────────────────────────────────

interface Move { start: number; end: number; to: number }

/** Shorter pieces are too likely to be the same words written again elsewhere. */
const MOVE_MIN = 8
const MOVE_CANDIDATES = 3000

/** Stretches of `t` holding only unmatched words (spaces and punctuation between them included). */
function changedRuns(t: Tokens, kept: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = []
  let start = -1
  let end = -1
  for (let i = 0; i < t.length; i++) {
    if (!kept(i)) {
      if (start < 0) start = i
      end = i + 1
    } else if (start >= 0 && t.kinds[i] === Kind.Word) {
      out.push([start, end])
      start = -1
    }
  }
  if (start >= 0) out.push([start, end])
  return out
}

/** Text erased in one place and written, the same, in another. */
function findMoves(a: Tokens, b: Tokens, match: Int32Array): Move[] {
  const used = new Uint8Array(b.length)
  for (let i = 0; i < a.length; i++) if (match[i] >= 0) used[match[i]] = 1
  const written = changedRuns(b, (j) => used[j] === 1)
  if (!written.length) return []
  // All that was written, joined, to search in one go.
  let joined = ''
  const offsets: number[] = []
  for (const [from, to] of written) {
    offsets.push(joined.length)
    joined += b.text.slice(b.at[from], b.at[to]) + '\u0000'
  }
  const cpAt = (run: number, offset: number): number => {
    const [from] = written[run]
    let n = b.cp[from]
    for (let k = b.at[from]; k < b.at[from] + offset; k++, n++) {
      const c = b.text.charCodeAt(k)
      if (c >= 0xd800 && c <= 0xdbff) k++
    }
    return n
  }

  const pieces: { from: number; text: string }[] = []
  for (const [from, to] of changedRuns(a, (i) => match[i] >= 0)) {
    if (pieces.length >= MOVE_CANDIDATES) break
    const whole = a.text.slice(a.at[from], a.at[to])
    pieces.push({ from: a.at[from], text: whole })
    // Two paragraphs cut together may have been pasted apart.
    if (/[\r\n]/.test(whole.trim())) {
      let offset = 0
      for (const line of whole.split(/(\r\n|\r|\n)/)) {
        pieces.push({ from: a.at[from] + offset, text: line })
        offset += line.length
      }
    }
  }

  // UTF-16 offsets of `a` as code points, asked for in any order.
  const cpOfA = (offset: number): number => {
    let lo = 0
    let hi = a.length
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (a.at[mid] <= offset) lo = mid
      else hi = mid - 1
    }
    let n = a.cp[lo]
    for (let k = a.at[lo]; k < offset; k++, n++) {
      const c = a.text.charCodeAt(k)
      if (c >= 0xd800 && c <= 0xdbff) k++
    }
    return n
  }

  const moves: Move[] = []
  const taken: [number, number][] = []
  const searched = new Map<string, number>()
  const moved: [number, number][] = []
  pieces.sort((x, y) => y.text.length - x.text.length)
  for (const piece of pieces) {
    const lead = piece.text.length - piece.text.trimStart().length
    // A pasted paragraph may have lost or gained its line ending, never its words.
    const raw = piece.text.trim()
    if (raw.length < MOVE_MIN) continue
    const start = piece.from + lead
    const end = start + raw.length
    if (moved.some(([s, e]) => start < e && end > s)) continue
    let hit = joined.indexOf(raw, searched.get(raw) ?? 0)
    while (hit >= 0 && taken.some(([s, e]) => hit < e && hit + raw.length > s)) hit = joined.indexOf(raw, hit + 1)
    searched.set(raw, hit < 0 ? joined.length : hit + raw.length)
    if (hit < 0) continue
    let run = 0
    let hi = offsets.length - 1
    while (run < hi) {
      const mid = (run + hi + 1) >> 1
      if (offsets[mid] <= hit) run = mid
      else hi = mid - 1
    }
    taken.push([hit, hit + raw.length])
    moved.push([start, end])
    moves.push({ start: cpOfA(start), end: cpOfA(end), to: cpAt(run, hit - offsets[run]) })
  }
  return moves.sort((x, y) => x.start - y.start)
}

// ── The mapping ───────────────────────────────────────────────────────

function mappingOf(a: Tokens, b: Tokens, match: Int32Array): TextMapping {
  const n = a.length
  const oldLength = a.cp[n]
  const newLength = b.cp[b.length]
  const moves = findMoves(a, b, match)

  let added = newLength
  let removed = 0
  for (let i = 0; i < n; i++) {
    const length = a.cp[i + 1] - a.cp[i]
    if (match[i] >= 0) added -= b.cp[match[i] + 1] - b.cp[match[i]]
    else removed += length
  }

  const tokenAt = (position: number): number => {
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (a.cp[mid] <= position) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const survives = (i: number): boolean => match[i] >= 0 && a.kinds[i] === Kind.Word
  const startIn = (i: number, position: number): number => b.cp[match[i]] + Math.min(position - a.cp[i], b.cp[match[i] + 1] - b.cp[match[i]])
  const space = (t: Tokens, i: number): boolean => t.kinds[i] === Kind.Space || t.kinds[i] === Kind.Break

  /** The stretch around token `i` with no word left, within [from, to). */
  const runAround = (i: number, s: number, e: number): [number, number] => {
    let r0 = i
    while (r0 > 0 && !survives(r0 - 1)) r0--
    let r1 = i + 1
    while (r1 < n && !survives(r1)) r1++
    // Punctuation and spaces that stayed, outside the passage, aren't part of the change.
    while (r0 < i && match[r0] >= 0 && a.cp[r0 + 1] <= s) r0++
    while (r1 > i + 1 && match[r1 - 1] >= 0 && a.cp[r1 - 1] >= e) r1--
    return [r0, r1]
  }
  /** What is written now where tokens [r0, r1) were. */
  const writtenIn = (r0: number, r1: number): [number, number] => {
    let from = 0
    for (let i = r0 - 1; i >= 0; i--) if (match[i] >= 0) { from = match[i] + 1; break }
    let to = b.length
    for (let i = r1; i < n; i++) if (match[i] >= 0) { to = match[i]; break }
    return [from, Math.max(from, to)]
  }
  const trimmed = (from: number, to: number): Span => {
    while (from < to && space(b, from)) from++
    while (to > from && space(b, to - 1)) to--
    return { start: b.cp[from], end: b.cp[to] }
  }

  const movedOver = (start: number, end: number): Span | null => {
    let lo = 0
    let hi = moves.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const move = moves[mid]
      if (start < move.start) hi = mid - 1
      else if (start >= move.end) lo = mid + 1
      else return end <= move.end ? { start: move.to + start - move.start, end: move.to + end - move.start } : null
    }
    return null
  }

  const point = (position: number): number => {
    if (position >= oldLength) return newLength
    const moved = movedOver(position, position)
    if (moved) return moved.start
    const i = tokenAt(position)
    if (match[i] >= 0) return startIn(i, position)
    let j = i
    while (j > 0 && match[j - 1] < 0) j--
    return j === 0 ? 0 : b.cp[match[j - 1] + 1]
  }

  const map = (start: number, end: number): Span | null => {
    const s = Math.max(0, Math.min(start, oldLength))
    const e = Math.max(s, Math.min(end, oldLength))
    if (e === s) { const p = point(s); return { start: p, end: p } }
    const moved = movedOver(s, e)
    if (moved) return moved
    const ts = tokenAt(s)
    const te = tokenAt(e - 1)
    let words = false
    let first = -1
    let last = -1
    for (let i = ts; i <= te; i++) {
      if (a.kinds[i] === Kind.Word) words = true
      if (survives(i)) { if (first < 0) first = i; last = i }
    }
    if (!words) for (let i = ts; i <= te; i++) if (match[i] >= 0) { if (first < 0) first = i; last = i }

    if (first < 0) {
      // Every word of it was changed: still there when something was written
      // in its place, gone when it was only erased or lost in a larger rewrite.
      const [r0, r1] = runAround(ts, s, e)
      const inside = e - s
      const outside = Math.max(0, s - a.cp[r0]) + Math.max(0, a.cp[Math.max(r1, te + 1)] - e)
      if (outside > inside) return null
      const span = trimmed(...writtenIn(r0, Math.max(r1, te + 1)))
      return span.end > span.start && span.end - span.start <= 3 * inside + 40 ? span : null
    }

    let from: number
    if (match[ts] >= 0) from = startIn(ts, s)
    else {
      // Its first words were changed. What replaced them belongs to it,
      // unless the change starts well before it.
      const [r0, r1] = runAround(ts, s, e)
      if (s - a.cp[r0] <= Math.min(a.cp[r1], e) - s) {
        const [f, t] = writtenIn(r0, r1)
        const span = trimmed(f, t)
        from = span.end > span.start ? span.start : startIn(first, a.cp[first])
      } else from = startIn(first, a.cp[first])
    }
    let to: number
    if (match[te] >= 0) to = startIn(te, e - 1) + 1
    else {
      const [r0, r1] = runAround(te, s, e)
      const written = trimmed(...writtenIn(r0, r1))
      to = a.cp[r1] - e <= e - Math.max(a.cp[r0], s) && written.end > written.start
        ? written.end
        : startIn(last, a.cp[last + 1] - 1) + 1
    }
    return to > from ? { start: from, end: Math.min(to, newLength) } : null
  }

  return { map, point, added, removed }
}

/** Compares a document's text with what the editor holds. */
export function compareTexts(before: string, edited: string): TextChange {
  const dictionary: Dictionary = { ids: new Map(), kinds: [] }
  const a = tokenize(before, dictionary)
  const typed = tokenize(edited, dictionary)
  const match = matchTokens(a.ids, typed.ids)
  tidy(a, typed, match)

  // The document's line endings stay; new lines are written the same way.
  let content = edited
  let b = typed
  if (before.includes('\r')) {
    const usual = before.includes('\r\n') ? '\r\n' : '\r'
    const source = new Int32Array(typed.length).fill(-1)
    for (let i = 0; i < a.length; i++) if (match[i] >= 0) source[match[i]] = i
    const pieces: string[] = []
    for (let j = 0; j < typed.length; j++) {
      const i = source[j]
      pieces.push(typed.kinds[j] !== Kind.Break ? typed.text.slice(typed.at[j], typed.at[j + 1])
        : i >= 0 ? a.text.slice(a.at[i], a.at[i + 1]) : usual)
    }
    content = pieces.join('')
    b = tokenize(content, dictionary)
  }
  return { content, mapping: mappingOf(a, b, match) }
}

/** The text as a text field holds it. */
export const asEdited = (content: string): string => content.replace(/\r\n?/g, '\n')
