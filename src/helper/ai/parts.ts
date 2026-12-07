/**
 * Files the program writes in parts, so no part reaches the 5 MB the
 * analysis folder takes per file and the project file packs per file: the
 * first part keeps the file's own name, the next ones are `name-002.ext`,
 * `name-003.ext`, ... Pure, so the window reads the parts with the same names.
 */

/** The name of part `index` (from 0) of `file`: the file itself, then
 *  `name-002.ext`, `name-003.ext`, ... */
export function partName(file: string, index: number): string {
  if (index === 0) return file
  const dot = file.lastIndexOf('.')
  const suffix = `-${String(index + 1).padStart(3, '0')}`
  return dot < 0 ? file + suffix : file.slice(0, dot) + suffix + file.slice(dot)
}

const utf8 = new TextEncoder()

/** Lines (each with its line break) in parts of at most `limit` bytes, in
 *  order, each part starting with `header`; a line longer than that is a
 *  part of its own. No lines is one part with the header only. */
export function splitParts(lines: string[], limit: number, header = ''): string[] {
  const parts: string[] = []
  const headerBytes = utf8.encode(header).length
  let current: string[] = []
  let bytes = headerBytes
  for (const line of lines) {
    const size = utf8.encode(line).length
    if (current.length && bytes + size > limit) {
      parts.push(header + current.join(''))
      current = []
      bytes = headerBytes
    }
    current.push(line)
    bytes += size
  }
  if (current.length || !parts.length) parts.push(header + current.join(''))
  return parts
}
