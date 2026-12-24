/** A small mark on a code that has a memo, in the Codes panel. */
import { useTranslation } from 'react-i18next'
import { Icon, MEMO_ICON } from '../../components/Icon'
import { useCodeMemo } from './code-memo'

export function CodeMemoMark({ codeGuid, scale }: { codeGuid: string; scale: number }) {
  const { t } = useTranslation()
  if (!useCodeMemo(codeGuid)) return null
  const label = t('labiia.codeMemo.mark')
  return (
    <span role="img" aria-label={label} title={label} style={{ flexShrink: 0, display: 'inline-flex', fontSize: 9 * scale, color: 'var(--memo-icon-color)' }}>
      <Icon icon={MEMO_ICON} />
    </span>
  )
}
