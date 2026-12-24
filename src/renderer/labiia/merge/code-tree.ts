/**
 * Bringing changes from another copy of a project into the tree of codes.
 *
 * Each code is ticked on its own in the review, so each is added, moved or
 * removed on its own: what isn't ticked stays as it is. A code never leaves
 * the tree because another one did, or because the code it would go under
 * was not brought.
 */
import type { Code } from '../../models/types'

export function codeGuidsOf(tree: Code[], out = new Set<string>()): Set<string> {
  for (const c of tree) { out.add(c.guid); codeGuidsOf(c.children, out) }
  return out
}

function insert(tree: Code[], parent: string | null, code: Code): Code[] {
  if (parent === null) return [...tree, code]
  return tree.map((c) => (c.guid === parent ? { ...c, children: [...c.children, code] } : { ...c, children: insert(c.children, parent, code) }))
}

export interface CodeAddition { code: Code; parentGuid: string | null | undefined }

/** Adds each code under the same code as in the other copy, when that one is
 *  here or coming too (list parents first), and under `otherwise` when not.
 *  Its subcodes are additions of their own. */
export function addCodes(tree: Code[], additions: CodeAddition[], otherwise: string | null = null): Code[] {
  const here = codeGuidsOf(tree)
  for (const { code, parentGuid } of additions) {
    if (here.has(code.guid)) continue
    tree = insert(tree, parentGuid && here.has(parentGuid) ? parentGuid : otherwise, { ...code, children: [] })
    here.add(code.guid)
  }
  return tree
}

/** Moves codes, with their subcodes. A code can't go under one of its own
 *  subcodes: such a move waits for the others (the two may be trading
 *  places), and isn't made if it still can't be. */
export function moveCodes(tree: Code[], moves: { guid: string; to: string | null }[]): Code[] {
  let left = moves
  while (left.length > 0) {
    const waiting: typeof moves = []
    for (const move of left) {
      const code = find(tree, move.guid)
      const under = code && codeGuidsOf([code])
      if (!code || (move.to !== null && (under!.has(move.to) || !find(tree, move.to)))) { waiting.push(move); continue }
      tree = insert(without(tree, move.guid), move.to, code)
    }
    if (waiting.length === left.length) return tree
    left = waiting
  }
  return tree
}

/** Removes codes, leaving their subcodes in their place unless those are removed too. */
export function removeCodes(tree: Code[], removed: ReadonlySet<string>): Code[] {
  return tree.flatMap((c) => {
    const children = removeCodes(c.children, removed)
    return removed.has(c.guid) ? children : [{ ...c, children }]
  })
}

function find(tree: Code[], guid: string): Code | undefined {
  for (const c of tree) {
    const found = c.guid === guid ? c : find(c.children, guid)
    if (found) return found
  }
  return undefined
}

const without = (tree: Code[], guid: string): Code[] =>
  tree.filter((c) => c.guid !== guid).map((c) => ({ ...c, children: without(c.children, guid) }))
