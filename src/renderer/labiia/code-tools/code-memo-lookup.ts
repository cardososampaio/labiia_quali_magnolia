/**
 * Finding the memos of codes. Pure, for the windows that have no project
 * stores of their own.
 */
import type { Code, Memo } from '../../models/types'
import { analyticCodes } from '../system-codes'

const byCode = new WeakMap<readonly Memo[], Map<string, Memo[]>>()

/** The code memos of each code, worked out once for each list of memos. */
export function codeMemos(memos: readonly Memo[]): ReadonlyMap<string, Memo[]> {
  let map = byCode.get(memos)
  if (map) return map
  map = new Map()
  for (const m of memos) {
    if (m.type !== 'code' || !m.codeGuid) continue
    const list = map.get(m.codeGuid)
    if (list) list.push(m)
    else map.set(m.codeGuid, [m])
  }
  byCode.set(memos, map)
  return map
}

export const memoOfCode = (memos: readonly Memo[], codeGuid: string): Memo | undefined => codeMemos(memos).get(codeGuid)?.[0]

/** Each of the researcher's codes by guid, with the names leading to it. */
export function codePaths(codes: Code[]): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (list: Code[], above: string) => {
    for (const c of list) {
      const path = above ? `${above} › ${c.name}` : c.name
      out.set(c.guid, path)
      walk(c.children, path)
    }
  }
  walk(analyticCodes(codes), '')
  return out
}
