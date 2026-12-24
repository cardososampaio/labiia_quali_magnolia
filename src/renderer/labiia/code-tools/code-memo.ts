/**
 * A code's memo: kept with the project's other memos and edited in the same
 * window. The program makes one per code; another program's file may bring
 * several, and then the first is the one opened here (all are listed with
 * the memos).
 *
 * A memo keeps its code's guid when the code is deleted or merged away:
 * memos aren't part of Undo, so this is what brings it back to its code.
 */
import { useMemo } from 'react'
import type { Memo } from '../../models/types'
import { openMemoEditor } from '../../app/other-windows'
import { useCodeStore } from '../../stores/code-store'
import { useMemoStore } from '../../stores/memo-store'
import { generateGuid } from '../../utils/guid'
import { codePaths, memoOfCode } from './code-memo-lookup'

export function useCodeMemo(codeGuid: string): Memo | undefined {
  return useMemoStore((s) => memoOfCode(s.memos, codeGuid))
}

export function useCodePaths(): Map<string, string> {
  const codes = useCodeStore((s) => s.codes)
  return useMemo(() => codePaths(codes), [codes])
}

/** The guid of each code's new memo while it isn't saved, so asking again
 *  goes back to the same window instead of starting a second memo. */
const drafts = new Map<string, string>()

/** Opens the code's memo, or a new one for it. Cases and records aren't
 *  codes of the research and get none. */
export function openCodeMemo(codeGuid: string): void {
  const existing = memoOfCode(useMemoStore.getState().memos, codeGuid)
  if (existing) return openMemoEditor(existing)
  const { codes, findCode } = useCodeStore.getState()
  const code = findCode(codeGuid)
  if (!code || !codePaths(codes).has(codeGuid)) return
  let guid = drafts.get(codeGuid)
  if (!guid) drafts.set(codeGuid, (guid = generateGuid()))
  openMemoEditor({ guid, type: 'code', codeGuid, title: code.name, content: '', createdDateTime: new Date().toISOString() }, true)
}
