/** Shows the open tool of a code. Each is loaded the first time it is used. */
import { Suspense, lazy } from 'react'
import { useCodeStore } from '../../stores/code-store'
import { closeCodeTool, useCodeTool } from './store'

const SplitCodeDialog = lazy(() => import('../split-code/SplitCodeDialog').then((m) => ({ default: m.SplitCodeDialog })))
const RepeatCodingDialog = lazy(() => import('../repeat-coding/RepeatCodingDialog').then((m) => ({ default: m.RepeatCodingDialog })))
const CodeRelationsDialog = lazy(() => import('../links/CodeRelationsDialog').then((m) => ({ default: m.CodeRelationsDialog })))

export interface CodeToolProps {
  codeGuid: string
  onClose: () => void
}

export function CodeToolDialogs() {
  const open = useCodeTool((s) => s.open)
  const there = useCodeStore((s) => !!open && !!s.findCode(open.codeGuid)) // Undo may have taken the code away
  if (!open || !there) return null
  const Tool = open.tool === 'split' ? SplitCodeDialog : open.tool === 'repeat' ? RepeatCodingDialog : CodeRelationsDialog
  return <Suspense fallback={null}><Tool key={open.codeGuid} codeGuid={open.codeGuid} onClose={closeCodeTool} /></Suspense>
}
