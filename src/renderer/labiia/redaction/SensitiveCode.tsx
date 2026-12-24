/** "Sensitive code" in a code's menu, and its mark in the Codes panel. */
import { useTranslation } from 'react-i18next'
import { useCodeStore } from '../../stores/code-store'
import { Icon, faCheck, faEyeOff } from '../../components/Icon'
import type { Code } from '../../models/types'
import { useLabiiaState } from '../state/store'
import type { RedactionState } from '../state/model'
import { setSensitive } from '.'
import { sensitiveCodes } from './mask'
import { hasMarks } from './snapshot'

let last: { codes: Code[]; redaction: RedactionState; hidden: Set<string> } | null = null

/** Worked out once for the whole panel, not once for each code in it. */
function hiddenCodes(codes: Code[], redaction: RedactionState): Set<string> {
  if (last?.codes !== codes || last.redaction !== redaction) last = { codes, redaction, hidden: sensitiveCodes(codes, redaction) }
  return last.hidden
}

/** Marked itself, hidden because a code above it is, or neither. */
function useSensitivity(codeGuid: string): 'own' | 'inherited' | null {
  const codes = useCodeStore((s) => s.codes)
  const redaction = useLabiiaState((s) => s.data.redaction)
  if (redaction.sensitiveCodeGuids.includes(codeGuid)) return 'own'
  return hiddenCodes(codes, redaction).has(codeGuid) ? 'inherited' : null
}

/** Whether the project marks anything: only then is masking offered. */
export function useHasMarks(): boolean {
  return hasMarks(useCodeStore((s) => s.codes), useLabiiaState((s) => s.data.redaction))
}

export function SensitiveCodeItem({ codeGuid, lockedTitle, onLocked, onDone }: {
  codeGuid: string
  lockedTitle?: string
  onLocked: (() => void) | null
  onDone: () => void
}): JSX.Element {
  const { t } = useTranslation()
  const state = useSensitivity(codeGuid)
  const inherited = state === 'inherited'
  return (
    <div
      className="context-menu-item"
      role="menuitemcheckbox"
      aria-checked={state !== null}
      aria-disabled={inherited}
      title={inherited ? t('labiia.redaction.code.inheritedHint') : lockedTitle}
      style={inherited ? { opacity: 0.6 } : undefined}
      onClick={() => {
        if (inherited) return
        onDone()
        if (onLocked) onLocked()
        else setSensitive([codeGuid], state !== 'own')
      }}
    >
      <Icon icon={faCheck} style={{ visibility: state ? 'visible' : 'hidden', marginInlineEnd: 6 }} />
      {t(inherited ? 'labiia.redaction.code.inherited' : 'labiia.redaction.code.item')}
    </div>
  )
}

export function SensitiveCodeMark({ codeGuid, scale }: { codeGuid: string; scale: number }): JSX.Element | null {
  const { t } = useTranslation()
  const state = useSensitivity(codeGuid)
  if (!state) return null
  const label = t(state === 'own' ? 'labiia.redaction.code.item' : 'labiia.redaction.code.inherited')
  return (
    <span role="img" aria-label={label} title={label} style={{ flexShrink: 0, display: 'inline-flex', fontSize: 9 * scale, color: 'var(--text-secondary)' }}>
      <Icon icon={faEyeOff} />
    </span>
  )
}
