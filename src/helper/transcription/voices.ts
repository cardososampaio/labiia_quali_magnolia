/**
 * Who speaks when. Each second and a half of speech becomes a voice print (a
 * list of numbers that is alike for the same voice); alike prints are
 * grouped, and each group is a person. Nobody is identified: the groups only
 * say that two stretches sound like the same voice.
 */
import type { SpeakerTurn } from '../../renderer/labiia/transcription/protocol'
import type { Span } from './blocks'

const WINDOW = 1.5
const STEP = 0.75
/** Too short to tell a voice from. */
const SHORTEST = 0.4
/** To find out how many people there are, prints closer than this start together, in more groups than there are people. */
const FIRST_GROUPS = 0.7
/** Two groups whose averages are more alike than this are the same person. An
 *  average is far steadier than one print, which changes with each word. */
export const SAME_VOICE = 0.55
/** Told how many people there are, two groups this alike are still one person, whom the count had cut in two: somebody announced who hardly speaks. */
const ONE_VOICE = 0.7
/** A group that speaks less than this is noise, laughter or two voices at once: it goes to the closest voice. */
const LEAST_SPEECH = 8
/** Prints compared with one another; the rest of a long recording goes to the closest group found among these. */
const MOST_COMPARED = 2500

/** The windows of each stretch of speech, in order, and which stretch each belongs to. */
export function voiceWindows(speech: Span[]): { windows: Span[]; of: number[] } {
  const windows: Span[] = []
  const of: number[] = []
  speech.forEach((s, i) => {
    const length = s.end - s.start
    if (length < SHORTEST) return
    const count = length <= WINDOW ? 1 : Math.ceil((length - WINDOW) / STEP) + 1
    for (let k = 0; k < count; k++) {
      const start = count === 1 ? s.start : s.start + ((length - WINDOW) * k) / (count - 1)
      windows.push({ start, end: count === 1 ? s.end : start + WINDOW })
      of.push(i)
    }
  })
  return { windows, of }
}

function unit(v: Float32Array): Float32Array {
  let n = 0
  for (const x of v) n += x * x
  n = Math.max(1e-9, Math.sqrt(n))
  return v.map((x) => x / n)
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

function centre(prints: Float32Array[], which: number[]): Float32Array {
  const sum = new Float32Array(prints[0].length)
  for (const i of which) for (let d = 0; d < sum.length; d++) sum[d] += prints[i][d]
  return unit(sum)
}

function closest(print: Float32Array, centres: Float32Array[]): number {
  let best = 0
  let most = -Infinity
  centres.forEach((c, i) => { const s = dot(print, c); if (s > most) { most = s; best = i } })
  return best
}

interface Merge { a: number; b: number; distance: number }

/** Average-linkage grouping by the nearest-neighbour chain: the merges, closest first. */
export function mergeOrder(prints: Float32Array[]): Merge[] {
  const n = prints.length
  const dist = new Float32Array(n * n)
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) dist[i * n + j] = dist[j * n + i] = 1 - dot(prints[i], prints[j])
  const size = new Int32Array(n).fill(1)
  const alive = new Uint8Array(n).fill(1)
  const merges: Merge[] = []
  const chain: number[] = []
  while (merges.length < n - 1) {
    if (chain.length === 0) chain.push(alive.indexOf(1))
    for (;;) {
      const top = chain[chain.length - 1]
      const previous = chain.length > 1 ? chain[chain.length - 2] : -1
      let best = previous
      let least = previous >= 0 ? dist[top * n + previous] : Infinity
      for (let j = 0; j < n; j++) {
        if (alive[j] && j !== top && dist[top * n + j] < least) { least = dist[top * n + j]; best = j }
      }
      if (best !== previous) { chain.push(best); continue }
      chain.length -= 2
      const [a, b] = [top, best]
      for (let j = 0; j < n; j++) {
        if (!alive[j] || j === a || j === b) continue
        dist[b * n + j] = dist[j * n + b] = (size[a] * dist[a * n + j] + size[b] * dist[b * n + j]) / (size[a] + size[b])
      }
      alive[a] = 0
      size[b] += size[a]
      merges.push({ a, b, distance: least })
      break
    }
  }
  return merges.sort((x, y) => x.distance - y.distance)
}

/** The group of each print after the first `count` merges. */
function groupsAfter(n: number, merges: Merge[], count: number): number[] {
  const parent = Array.from({ length: n }, (_, i) => i)
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
  for (const m of merges.slice(0, count)) parent[root(m.a)] = root(m.b)
  return parent.map((_, i) => root(i))
}

/**
 * How much each window sounds like each voice found. `people` is how many
 * there are, or null to find out.
 */
export function scoreVoices(prints: Float32Array[], windows: Span[], people: number | null): Float32Array[] {
  if (prints.length === 0) return []
  const all = prints.map(unit)
  const length = (i: number): number => windows[i].end - windows[i].start
  let clear = all.map((_, i) => i).filter((i) => length(i) >= 1)
  if (clear.length < 2) clear = all.map((_, i) => i)
  const compared = clear.length <= MOST_COMPARED ? clear
    : Array.from({ length: MOST_COMPARED }, (_, k) => clear[Math.floor((k * clear.length) / MOST_COMPARED)])
  const share = clear.length / compared.length
  const merges = mergeOrder(compared.map((i) => all[i]))

  const grouped = (count: number): { members: number[]; speech: number }[] => {
    const by = new Map<number, number[]>()
    groupsAfter(compared.length, merges, count).forEach((g, k) => by.set(g, [...(by.get(g) ?? []), compared[k]]))
    return [...by.values()]
      .map((members) => ({ members, speech: share * members.reduce((s, i) => s + Math.min(length(i), STEP), 0) }))
      .sort((x, y) => y.speech - x.speech)
  }
  // In a recording of a minute or two, somebody may speak for a few seconds only.
  const least = Math.min(LEAST_SPEECH, 0.05 * share * compared.reduce((s, i) => s + Math.min(length(i), STEP), 0))
  const enough = (g: { speech: number }): boolean => g.speech >= least

  // More groups than people to start with, then the most alike are joined.
  const first = grouped(merges.filter((m) => m.distance <= FIRST_GROUPS).length)
  let voices = first.filter((g) => g.speech >= Math.min(least, 5))
  if (people && voices.length < people) {
    // Voices much alike: cut until that many groups speak for long enough. A cough mustn't take the place of a person.
    voices = grouped(compared.length - Math.min(people, compared.length))
    for (let k = people; k <= Math.min(compared.length, people + 40); k++) {
      const groups = grouped(compared.length - k)
      if (groups.filter(enough).length >= people) { voices = groups; break }
    }
    voices = voices.slice(0, people)
  }
  if (voices.length === 0) voices = first.slice(0, 1)

  let centres = voices.map((v) => centre(all, v.members))
  const refine = (): number[][] => {
    let members: number[][] = []
    for (let round = 0; round < 6; round++) {
      members = centres.map(() => [])
      for (const i of clear) members[closest(all[i], centres)].push(i)
      if (round < 5) centres = members.map((m, c) => (m.length > 0 ? centre(all, m) : centres[c]))
    }
    return members
  }
  let members = refine()
  while (centres.length > 1) {
    const over = people === null || centres.length > people
    const speech = members.map((m) => m.reduce((s, i) => s + Math.min(length(i), STEP), 0))
    const shortest = speech.indexOf(Math.min(...speech))
    if (over && speech[shortest] < least) centres = centres.filter((_, c) => c !== shortest)
    else {
      let [a, b, alike] = [0, 0, people === null ? SAME_VOICE : over ? -Infinity : ONE_VOICE]
      for (let x = 0; x < centres.length; x++) for (let y = x + 1; y < centres.length; y++) {
        const s = dot(centres[x], centres[y])
        if (s > alike) { a = x; b = y; alike = s }
      }
      if (a === b) break
      const joined = unit(centres[a].map((v, d) => v * speech[a] + centres[b][d] * speech[b]))
      centres = [...centres.filter((_, c) => c !== a && c !== b), joined]
    }
    members = refine()
  }
  return all.map((p) => Float32Array.from(centres, (c) => dot(p, c)))
}

/** The turns: a change of voice falls half way between the two windows it was heard in. */
export function toTurns(speech: Span[], windows: Span[], of: number[], scores: Float32Array[]): SpeakerTurn[] {
  const turns: SpeakerTurn[] = []
  const order = new Map<number, number>()
  const add = (voice: number, start: number, end: number): void => {
    if (!order.has(voice)) order.set(voice, order.size)
    turns.push({ speaker: order.get(voice)!, start, end })
  }
  for (let from = 0; from < windows.length; ) {
    let to = from
    while (to < windows.length && of[to] === of[from]) to++
    const voice = (i: number): number => {
      const sum = new Float64Array(scores[i].length)
      // Each window is heard together with its neighbours, so one odd sound doesn't make a turn.
      const [a, b] = [Math.max(from, i - 1), Math.min(to, i + 2)]
      for (let k = a; k < b; k++) scores[k].forEach((s, v) => { sum[v] += s / (b - a) })
      return sum.indexOf(Math.max(...sum))
    }
    const middle = (i: number): number => (windows[i].start + windows[i].end) / 2
    let start = speech[of[from]].start
    let current = voice(from)
    for (let i = from + 1; i < to; i++) {
      const v = voice(i)
      if (v === current) continue
      const change = (middle(i - 1) + middle(i)) / 2
      add(current, start, change)
      start = change
      current = v
    }
    add(current, start, speech[of[from]].end)
    from = to
  }
  return turns
}
