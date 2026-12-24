/** What labiia_quali adds to a code's menu: its memo, dividing it, repeating its coding and its relations. */
import { useTranslation } from 'react-i18next'
import { openCodeMemo, useCodeMemo } from './code-memo'
import { openCodeTool, type CodeTool } from './store'
import { SensitiveCodeItem } from '../redaction/SensitiveCode'

interface Props {
  codeGuid: string
  lockedTitle?: string
  /** Asks for control of the project when someone else has it. */
  onLocked: (() => void) | null
  onDone: () => void
}

export function CodeToolMenuItems({ codeGuid, lockedTitle, onLocked, onDone }: Props) {
  const { t } = useTranslation()
  const memo = useCodeMemo(codeGuid)
  const item = (label: string, run: () => void, reads = false) => (
    <div className="context-menu-item" title={reads ? undefined : lockedTitle} onClick={() => { onDone(); if (onLocked && !reads) onLocked(); else run() }}>
      {label}
    </div>
  )
  const tool = (name: CodeTool) => () => openCodeTool(name, codeGuid)
  return (
    <>
      <div className="context-menu-separator" />
      {item(t(memo ? 'labiia.codeTools.openMemo' : 'labiia.codeTools.newMemo'), () => openCodeMemo(codeGuid), !!memo)}
      {item(t('labiia.codeTools.relations'), tool('relations'), true)}
      {item(t('labiia.codeTools.split'), tool('split'))}
      {item(t('labiia.codeTools.repeat'), tool('repeat'))}
      <SensitiveCodeItem codeGuid={codeGuid} lockedTitle={lockedTitle} onLocked={onLocked} onDone={onDone} />
      <div className="context-menu-separator" />
    </>
  )
}
