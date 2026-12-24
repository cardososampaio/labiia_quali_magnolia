/**
 * One field of a record on the form: the editor its kind asks for, and the
 * two answers that are not a value ("not stated" and "does not apply"). What
 * is typed is saved on leaving the field, so one Undo takes one field back.
 */
import { useId, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, faXmark } from '../../components/Icon'
import { valueKey } from '../attributes/subjects'
import type { FieldDef, FieldValue } from '../state/model'
import { isProblem, readOne, readValue, screenLocale, showOne, stateName } from './field-values'

export function FieldEditor({ field, value, readOnly, onCommit, onTyping, onProblem }: {
  field: FieldDef
  value: FieldValue | undefined
  readOnly: boolean
  onCommit: (value: FieldValue | undefined) => void
  onTyping?: () => void
  /** Whether what is typed can't be saved. */
  onProblem?: (problem: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const language = i18n.language
  const stored = value?.state === 'filled' ? value.values : []
  const shown = stored.length ? stored.map((v) => showOne(field, v, language)) : ['']
  const signature = JSON.stringify([value ?? null, field.type, field.cardinality, language])
  const [draft, setDraft] = useState(shown)
  const [problem, setProblem] = useState('')
  const [seen, setSeen] = useState(signature)
  // Changed from outside (Undo, the table): what is on screen follows.
  if (seen !== signature) {
    setSeen(signature)
    setDraft(shown)
    setProblem('')
  }
  const absent = value && value.state !== 'filled' ? value.state : undefined

  const say = (message: string): void => {
    setProblem(message)
    onProblem?.(!!message)
  }

  const save = (next: FieldValue | undefined): void => {
    say('')
    if (JSON.stringify(next) !== JSON.stringify(value)) onCommit(next)
  }

  /** What is typed, as stored; a value that can't be one stays on screen. */
  const commit = (parts: readonly string[] = draft): void => {
    if (readOnly || absent) return
    const typed = parts.map((p) => p.trim()).filter(Boolean)
    if (JSON.stringify(typed) === JSON.stringify(shown.filter(Boolean))) return say('')
    if (typed.length === 0) return save(undefined)
    const read = typed.length === 1 ? readValue({ ...field, cardinality: 'one' }, typed[0], language) : undefined
    if (read && !isProblem(read) && read.state !== 'filled') return save(read)
    const values = new Map<string, string>()
    for (const part of typed) {
      const one = readOne(field, part, language)
      if ('problem' in one) return say(one.problem)
      values.set(valueKey(one.value), one.value)
    }
    save({ state: 'filled', values: [...values.values()] })
  }

  const type = (i: number, text: string): void => {
    setDraft((d) => d.map((v, at) => (at === i ? text : v)))
    onTyping?.()
  }

  const leave = (e: FocusEvent<HTMLDivElement>): void => {
    if (field.type !== 'list' && !e.currentTarget.contains(e.relatedTarget as Node | null)) commit()
  }

  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && JSON.stringify(draft) !== JSON.stringify(shown)) {
      // Escape gives back what was saved; a second one closes the form.
      e.stopPropagation()
      setDraft(shown)
      say('')
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault()
      commit()
    }
  }

  const listed = field.listOptions ?? []
  const options = [...listed, ...stored.filter((v) => !listed.some((o) => valueKey(o) === valueKey(v)))]
  const label = (o: string): string => (listed.some((x) => valueKey(x) === valueKey(o)) ? o : t('labiia.records.form.outOfList', { value: o }))
  const hint = field.type === 'date' ? t(`labiia.records.form.date_${screenLocale(language).dateOrder === 'mdy' ? 'mdy' : 'dmy'}`) : undefined
  const describedBy = [field.description ? `${id}-about` : '', problem ? `${id}-problem` : ''].filter(Boolean).join(' ') || undefined

  const editor = (): ReactNode => {
    if (absent) return <p className="labiia-records-answer">{stateName(absent)}</p>
    if (field.type === 'list' && field.cardinality === 'one' && stored.length <= 1) {
      return (
        <select
          aria-labelledby={`${id}-name`}
          aria-describedby={describedBy}
          disabled={readOnly}
          value={stored[0] === undefined ? '' : options.find((o) => valueKey(o) === valueKey(stored[0]))}
          onChange={(e) => save(e.target.value ? { state: 'filled', values: [e.target.value] } : undefined)}
        >
          <option value="">{t('labiia.records.form.choose')}</option>
          {options.map((o) => <option key={o} value={o}>{label(o)}</option>)}
        </select>
      )
    }
    if (field.type === 'list') {
      const has = new Set(stored.map(valueKey))
      return (
        <div className="labiia-records-checks" role="group" aria-labelledby={`${id}-name`} aria-describedby={describedBy}>
          {options.map((o) => (
            <label key={o} className="labiia-records-check">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={has.has(valueKey(o))}
                onChange={(e) => {
                  const values = e.target.checked ? [...stored, o] : stored.filter((v) => valueKey(v) !== valueKey(o))
                  save(values.length ? { state: 'filled', values } : undefined)
                }}
              />
              {label(o)}
            </label>
          ))}
        </div>
      )
    }
    return (
      <>
        {draft.map((text, i) => {
          const common = {
            'aria-labelledby': `${id}-name`,
            'aria-describedby': describedBy,
            'aria-invalid': problem ? true : undefined,
            readOnly,
            value: text,
            placeholder: hint
          }
          return (
            <div key={i} className="labiia-records-line">
              {field.type === 'longtext'
                ? <textarea {...common} rows={3} className="labiia-records-grow" onChange={(e) => type(i, e.target.value)} />
                : <input {...common} type="text" inputMode={field.type === 'numeric' ? 'decimal' : undefined} className="labiia-records-grow" onChange={(e) => type(i, e.target.value)} />}
              {draft.length > 1 && !readOnly && (
                <button
                  type="button"
                  className="secondary labiia-records-icon"
                  aria-label={t('labiia.records.form.removeValue', { name: field.name })}
                  title={t('labiia.records.form.removeValue', { name: field.name })}
                  onClick={() => {
                    const rest = draft.filter((_, at) => at !== i)
                    setDraft(rest)
                    commit(rest)
                  }}
                >
                  <Icon icon={faXmark} />
                </button>
              )}
            </div>
          )
        })}
        {field.cardinality === 'many' && !readOnly && (
          <button type="button" className="labiia-records-link" onClick={() => setDraft((d) => [...d, ''])}>{t('labiia.records.form.addValue')}</button>
        )}
      </>
    )
  }

  return (
    <div className="labiia-records-value" onBlur={leave} onKeyDown={keys}>
      <div id={`${id}-name`} className="labiia-records-fieldname">{field.name}</div>
      {field.description && <div id={`${id}-about`} className="labiia-records-note">{field.description}</div>}
      {editor()}
      {problem && <p id={`${id}-problem`} role="alert" className="labiia-records-warning">{problem}</p>}
      <div className="labiia-records-states">
        {(['missing', 'notApplicable'] as const).map((state) => (
          <button
            key={state}
            type="button"
            className="labiia-records-state"
            disabled={readOnly}
            aria-pressed={absent === state}
            aria-label={`${field.name}: ${stateName(state)}`}
            onClick={() => save(absent === state ? undefined : { state })}
          >
            {stateName(state)}
          </button>
        ))}
      </div>
    </div>
  )
}
