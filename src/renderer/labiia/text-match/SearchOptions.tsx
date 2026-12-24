/**
 * "How to search": the choices of a text search beyond exact text, shown by
 * the Query Builder and by Find. The inflections of a word are looked up
 * here and kept in the search itself (`forms`), where they can be trimmed.
 * Whoever changes the word clears `forms` (and `terms`), and they are looked
 * up again. "Similar terms" may replace the word by several (`terms`).
 */
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLabiiaState } from '../state/store'
import { patternProblem } from './describe'
import { SimilarTermsDialog } from '../similar-terms/SimilarTermsDialog'
import type { MatchFields, MatchMode, SearchLanguage } from './spec'

const MODES: MatchMode[] = ['literal', 'wildcard', 'lemma', 'regex']
const LANGUAGES: SearchLanguage[] = ['pt', 'es', 'en']
/** Waits for the typing to stop before reading the dictionary. */
const LOOKUP_DELAY_MS = 300

const uiLanguage = (language: string): SearchLanguage => (language.startsWith('pt') ? 'pt' : language.startsWith('es') ? 'es' : 'en')

interface Props {
  searchText: string
  value: MatchFields
  /** A change to some of the fields; a field set to undefined is cleared. */
  onChange: (patch: MatchFields) => void
  /** The search for the terms chosen among the similar ones; without it they aren't offered. */
  onTerms?: (searchText: string, fields: MatchFields) => void
  /** The documents searched, when not the whole project. */
  sourceGuids?: string[]
}

export function SearchOptions({ searchText, value, onChange, onTerms, sourceGuids }: Props) {
  const { t, i18n } = useTranslation()
  const projectLanguage = useLabiiaState((s) => s.data.defaults.corpusLanguage)
  const mode = value.mode ?? 'literal'
  const language = value.language ?? projectLanguage ?? uiLanguage(i18n.language)
  const word = searchText.trim()
  const severalWords = /\s/.test(word) && !value.forms
  const terms = mode === 'lemma' ? value.terms : undefined
  const [suggesting, setSuggesting] = useState(false)
  const needsForms = mode === 'lemma' && !value.forms && !!word && !severalWords

  /** The last word the dictionary didn't know, or couldn't be read for. */
  const [missed, setMissed] = useState<{ key: string; why: 'unknown' | 'failed' } | null>(null)
  const key = `${language}\n${word}`
  const change = useRef(onChange)
  change.current = onChange

  useEffect(() => {
    if (!needsForms) return
    let dropped = false
    const timer = setTimeout(() => {
      window.api.lexical
        .forms(language, word)
        .then((result) => {
          if (dropped) return
          setMissed(result.found ? null : { key, why: 'unknown' })
          change.current({ forms: result.forms, language })
        })
        .catch(() => {
          if (dropped) return
          setMissed({ key, why: 'failed' })
          change.current({ forms: [word], language })
        })
    }, LOOKUP_DELAY_MS)
    return () => {
      dropped = true
      clearTimeout(timer)
    }
  }, [needsForms, language, word, key])

  const problem = word ? patternProblem({ pattern: searchText, mode, foldAccents: value.foldAccents }) : null
  const forms = value.forms ?? []
  const note: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--font-size-sm)', color: 'var(--text-primary)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {t('labiia.search.howLabel')}
          <select value={mode} onChange={(e) => onChange({ mode: e.target.value as MatchMode, forms: undefined, terms: undefined })}>
            {MODES.map((m) => (
              <option key={m} value={m}>{t(`labiia.search.mode.${m}`)}</option>
            ))}
          </select>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', userSelect: 'none' }}>
          <input type="checkbox" checked={!!value.foldAccents} onChange={(e) => onChange({ foldAccents: e.target.checked })} />
          {t('labiia.search.foldAccents')}
        </label>
        {onTerms && (
          <button type="button" className="secondary" style={{ fontSize: 11, padding: '1px 8px' }} onClick={() => setSuggesting(true)}>
            {t('labiia.similar.open')}
          </button>
        )}
        {mode === 'lemma' && !terms && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {t('labiia.search.language')}
            <select value={language} onChange={(e) => onChange({ language: e.target.value as SearchLanguage, forms: undefined })}>
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>{t(`labiia.search.lang.${l}`)}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {(mode === 'wildcard' || mode === 'regex') && <div style={note}>{t(`labiia.search.hint.${mode}`)}</div>}
      {problem && <div role="alert" style={{ fontSize: 11, color: 'var(--danger)' }}>{problem}</div>}

      {mode === 'lemma' && !!word && (
        <div aria-live="polite">
          {severalWords ? (
            <div style={note}>{t('labiia.search.forms.oneWord')}</div>
          ) : needsForms ? (
            <div style={note}>{t('labiia.search.forms.loading')}</div>
          ) : (
            <>
              {missed?.key === key && <div style={note}>{t(`labiia.search.forms.${missed.why}`)}</div>}
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, ...note }}>
                <span>{t('labiia.search.forms.title', { n: forms.length })}</span>
                {!terms && (
                  <button type="button" className="secondary" style={{ fontSize: 11, padding: '0 6px' }} onClick={() => onChange({ forms: undefined })}>
                    {t('labiia.search.forms.restore')}
                  </button>
                )}
              </div>
              <ul style={{ display: 'flex', flexWrap: 'wrap', gap: 4, margin: '4px 0 0', padding: 0, listStyle: 'none', maxHeight: 92, overflowY: 'auto' }}>
                {forms.map((form) => (
                  <li
                    key={form}
                    style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '0 2px 0 6px', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', fontSize: 11 }}
                  >
                    {form}
                    <button
                      type="button"
                      className="secondary"
                      style={{ border: 'none', background: 'transparent', padding: '0 4px', fontSize: 11, cursor: 'pointer' }}
                      // The last form stays: without any, the search would be for the word again.
                      disabled={forms.length === 1}
                      aria-label={t('labiia.search.forms.remove', { form })}
                      title={t('labiia.search.forms.remove', { form })}
                      onClick={() => onChange({ forms: forms.filter((f) => f !== form), ...(terms ? { terms: terms.filter((term) => term !== form) } : {}) })}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {suggesting && onTerms && (
        <SimilarTermsDialog
          initial={searchText}
          language={language}
          sourceGuids={sourceGuids}
          onSearch={onTerms}
          onClose={() => setSuggesting(false)}
        />
      )}
    </div>
  )
}
