/** Reading the chosen pages one at a time, and how long is left. */

export interface PageDone<T> {
  page: number
  result: T
}

export interface RunOutcome<T> {
  done: PageDone<T>[]
  /** What stopped it before the last page, other than the person. */
  error?: unknown
}

export async function runPages<T>(
  pages: number[],
  read: (page: number) => Promise<T>,
  stopped: () => boolean,
  onPage: (done: number, milliseconds: number) => void,
  now: () => number = () => performance.now()
): Promise<RunOutcome<T>> {
  const done: PageDone<T>[] = []
  for (const page of pages) {
    if (stopped()) break
    const started = now()
    try {
      const result = await read(page)
      done.push({ page, result })
    } catch (error) {
      return stopped() ? { done } : { done, error }
    }
    onPage(done.length, now() - started)
  }
  return { done }
}

/**
 * Milliseconds left, from the pages already read; before the first one is
 * done, from how far into it Tesseract says it is. Null when there is
 * nothing to tell from yet.
 */
export function timeLeft(total: number, done: number, spent: number, current: { progress: number; elapsed: number }): number | null {
  if (done > 0) return Math.max(0, (spent / done) * (total - done) - current.elapsed)
  if (current.progress < 0.2) return null
  const page = current.elapsed / current.progress
  return Math.max(0, page * total - current.elapsed)
}
