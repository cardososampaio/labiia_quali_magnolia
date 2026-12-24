/**
 * Where a dictionary is written: a box per category, one term per line. What
 * is typed stays as typed; under each box is exactly what will be searched
 * and what can't be.
 */
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { errorMessage } from '../../utils/error-message'
import { Icon, faExclamationTriangle } from '../../components/Icon'
import { ExportTableButton } from '../tables/ExportTableButton'
import { DICTIONARY_FILES, DictionaryFileError, readDictionaryFile, type ReadDictionary } from './import-file'
import { ImportPreview } from './ImportPreview'
import { newCategory, readCategory, type Dictionary, type DictionaryCategory } from './model'
import { formColumns, formRows } from './tables'

/** Forms listed under a box; a dictionary may have thousands. */
const LISTED = 200

export function DictionaryEditor({ dictionary, ignoreAccents, onChange, name }: {
  dictionary: Dictionary
  ignoreAccents: boolean
  onChange: (dictionary: Dictionary) => void
  name: string
}) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})
  const file = useRef<HTMLInputElement>(null)
  const [read, setRead] = useState<{ name: string; found: ReadDictionary } | null>(null)
  const [error, setError] = useState('')
  const { categories } = dictionary
  const empty = categories.every((c) => !c.terms.trim() && !c.name.trim())

  const change = (id: string, part: Partial<DictionaryCategory>): void =>
    onChange({ categories: categories.map((c) => (c.id === id ? { ...c, ...part } : c)) })

  const remove = async (category: DictionaryCategory): Promise<void> => {
    if (category.terms.trim() && !(await window.api.askConfirm(tt('removeConfirm', { name: category.name.trim() || tt('unnamed') }), tt('remove')))) return
    const left = categories.filter((c) => c.id !== category.id)
    onChange({ categories: left.length ? left : [newCategory()] })
  }

  const choose = async (chosen: File | undefined): Promise<void> => {
    setError('')
    if (!chosen) return
    try {
      setRead({ name: chosen.name, found: await readDictionaryFile(chosen) })
    } catch (e) {
      setError(e instanceof DictionaryFileError ? tt(`fileError.${e.reason}`) : tt('fileError.unreadable', { error: errorMessage(e) }))
    }
  }

  return (
    <>
      <p className="labiia-dictionary-help">{tt('help')}</p>
      <div className="labiia-dictionary-categories">
        {categories.map((c, i) => (
          <CategoryBox key={c.id} category={c} position={i + 1} ignoreAccents={ignoreAccents} onChange={(part) => change(c.id, part)} onRemove={() => void remove(c)} />
        ))}
      </div>
      <div className="labiia-cluster-controls">
        <button type="button" className="secondary" onClick={() => onChange({ categories: [...categories, newCategory()] })}>{tt('addCategory')}</button>
        <button type="button" className="secondary" title={tt('importHint')} onClick={() => file.current?.click()}>{tt('import')}</button>
        <input
          ref={file}
          type="file"
          accept={DICTIONARY_FILES}
          hidden
          data-dictionary-file
          onChange={(e) => {
            const chosen = e.target.files?.[0]
            void choose(chosen)
            // The same file may be chosen again after being corrected.
            e.target.value = ''
          }}
        />
        <ExportTableButton disabled={empty} getTable={() => ({ rows: formRows(dictionary), columns: formColumns(), title: name })} />
      </div>
      {error && <p role="alert" className="lex-note lex-note-error">{error}</p>}
      {read && (
        <ImportPreview
          fileName={read.name}
          read={read.found}
          current={dictionary}
          ignoreAccents={ignoreAccents}
          onTake={(next) => { onChange(next); setRead(null) }}
          onClose={() => setRead(null)}
        />
      )}
    </>
  )
}

function CategoryBox({ category, position, ignoreAccents, onChange, onRemove }: {
  category: DictionaryCategory
  position: number
  ignoreAccents: boolean
  onChange: (part: Partial<DictionaryCategory>) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const tt = (key: string, params?: Record<string, unknown>): string => t(`labiia.dictionary.${key}`, params ?? {})
  const read = useMemo(() => readCategory(category, ignoreAccents), [category, ignoreAccents])
  const forms = useMemo(() => {
    const bad = new Set(read.problems.map((p) => p.form))
    return read.terms.flatMap((term) => term.forms.filter((f) => !bad.has(f)))
  }, [read])
  const label = category.name.trim() || tt('categoryN', { n: position })
  return (
    <div className="labiia-dictionary-category" role="group" aria-label={label}>
      <div className="labiia-dictionary-name">
        <input
          type="text"
          value={category.name}
          placeholder={tt('categoryName')}
          aria-label={tt('categoryName')}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <button type="button" className="secondary" title={tt('removeTitle', { name: label })} aria-label={tt('removeTitle', { name: label })} onClick={onRemove}>×</button>
      </div>
      <textarea
        value={category.terms}
        rows={Math.min(14, Math.max(5, category.terms.split('\n').length + 1))}
        placeholder={tt('termsPlaceholder')}
        aria-label={tt('termsOf', { name: label })}
        spellCheck={false}
        onChange={(e) => onChange({ terms: e.target.value })}
      />
      {read.problems.length > 0 && (
        <ul className="labiia-dictionary-problems" role="status">
          {read.problems.slice(0, 5).map((p, i) => (
            <li key={i}><Icon icon={faExclamationTriangle} style={{ fontSize: 11 }} /> {tt(`problem.${p.problem}`, { form: p.form })}</li>
          ))}
          {read.problems.length > 5 && <li>{tt('moreProblems', { count: read.problems.length - 5 })}</li>}
        </ul>
      )}
      <details>
        <summary>{tt('willSearch', { count: forms.length })}</summary>
        <div className="lex-chips">
          {forms.slice(0, LISTED).map((f, i) => <span key={i} className="lex-chip labiia-dictionary-form">{f}</span>)}
          {forms.length > LISTED && <span>{tt('moreForms', { count: forms.length - LISTED })}</span>}
        </div>
      </details>
    </div>
  )
}
