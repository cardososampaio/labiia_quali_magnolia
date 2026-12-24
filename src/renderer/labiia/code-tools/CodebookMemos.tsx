/** The code memos in the Codebook, below the code's description. */
import { useTranslation } from 'react-i18next'
import { Markdown, markdownToHtml } from '../../components/Markdown'
import { t } from '../../i18n'
import { escHtml } from '../../utils/pdf-export'

export type CodeMemoTexts = Record<string, { title: string; content: string }[]>

export function CodeMemos({ memos }: { memos: CodeMemoTexts[string] | undefined }) {
  const { t } = useTranslation()
  return (
    <>
      {memos?.map((m, i) => (
        <div key={i} style={{ marginTop: 12, paddingTop: 8, borderTop: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: 'var(--font-size-sm)', fontWeight: 600, marginBottom: 4 }}>{t('labiia.codeMemo.heading')}</div>
          <Markdown text={m.content} className="user-text" style={{ fontSize: 'var(--font-size-sm)', color: 'var(--text-secondary)' }} />
        </div>
      ))}
    </>
  )
}

export const buildCodeMemosHtml = (memos: CodeMemoTexts[string] | undefined): string =>
  (memos ?? [])
    .map((m) => `<div class="memo code-memo"><div class="code-memo-head">${escHtml(t('labiia.codeMemo.heading'))}</div>${markdownToHtml(m.content)}</div>`)
    .join('')

export const codeMemoCss = `  .code-memo { margin-top: 6px; }
  .code-memo-head { font-weight: 600; }
`
