/**
 * "Similar terms": dictionary suggestions for the words typed, grouped by
 * sense, with how often each is in the documents. Nothing suggested is chosen
 * until the person ticks it; "Search for these" hands the chosen terms and
 * their inflections back to the search.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../../stores/document-store'
import type { SimilarSense, SimilarTerms } from '../../models/lexical-api'
import type { MatchFields, SearchLanguage } from '../text-match/spec'
import { countTerms, searchedDocument, type TermCount } from './count'
import { GROUPS, exampleOf, senseViews, termsSearch, typedTerms, type SenseView } from './model'
import './similar-terms.css'
import { keepTabInside } from '../cases/speakers-modal'

interface Props {
  initial: string
  language: SearchLanguage
  /** The documents the search looks in; all of the project's when absent. */
  sourceGuids?: string[]
  onSearch: (searchText: string, fields: MatchFields) => void
  onClose: () => void
}

const LANGUAGES: SearchLanguage[] = ['pt', 'es', 'en']

interface Answer {
  result: SimilarTerms
  counts: Map<string, TermCount>
}

export function SimilarTermsDialog({ initial, language: startLanguage, sourceGuids, onSearch, onClose }: Props) {
  const { t, i18n } = useTranslation()
  const [text, setText] = useState(initial)
  const [language, setLanguage] = useState(startLanguage)
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [busy, setBusy] = useState<'dictionary' | 'counting' | null>(null)
  const [failed, setFailed] = useState(false)
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set())
  const [example, setExample] = useState<string | null>(null)
  /** Only the latest request may answer; closing cancels it. */
  const latest = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  const lookUp = async (typed: string, inLanguage: SearchLanguage): Promise<void> => {
    const terms = typedTerms(typed)
    const request = ++latest.current
    const stale = (): boolean => latest.current !== request
    setAnswer(null)
    setExample(null)
    setFailed(false)
    if (!terms.length) return setBusy(null)
    setBusy('dictionary')
    try {
      const result = await window.api.lexical.similarTerms(inLanguage, terms)
      if (stale()) return
      setBusy('counting')
      const { sources, sourceContents } = useDocumentStore.getState()
      const wanted = sourceGuids && new Set(sourceGuids)
      const documents = sources.filter((s) => !wanted || wanted.has(s.guid)).map((s) => searchedDocument(s, sourceContents[s.guid]))
      const counts = await countTerms(documents, result.forms, stale)
      if (!counts) return
      // The person's own words start ticked; suggestions never do.
      setAccepted(new Set(result.words.map((w) => w.word)))
      setAnswer({ result, counts })
      setBusy(null)
    } catch {
      if (stale()) return
      setFailed(true)
      setBusy(null)
    }
  }

  useEffect(() => {
    // The keyboard goes back to where it was when the dialog was opened.
    const before = document.activeElement as HTMLElement | null
    input.current?.focus()
    void lookUp(initial, startLanguage)
    return () => {
      before?.focus()
      // A count, not an element: the current one is what ends the search under way.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      latest.current++
    }
    // Once, on opening: later searches are asked for with the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const views = useMemo(() => (answer ? senseViews(answer.result, answer.counts) : []), [answer])
  const present = views.filter((v) => Object.keys(v.present).length > 0)
  const elsewhere = views.filter((v) => Object.keys(v.present).length === 0)

  const toggle = (term: string): void => {
    const next = new Set(accepted)
    if (!next.delete(term)) next.add(term)
    setAccepted(next)
  }

  const countText = (count: TermCount): string =>
    t('labiia.similar.count', {
      occurrences: t('labiia.similar.occurrences', { count: count.occurrences }),
      documents: t('labiia.similar.documents', { count: count.documents })
    })

  const term = (name: string, at: string) => {
    const count = answer!.counts.get(name)
    const key = `${at}\n${name}`
    const shown = count && example === key ? exampleOf(count.first) : null
    return (
      <li key={name}>
        <label>
          <input type="checkbox" checked={accepted.has(name)} onChange={() => toggle(name)} />
          <span lang={answer!.result.language}>{name}</span>
        </label>
        {count && <span className="similar-note">{countText(count)}</span>}
        {count && (
          <button type="button" className="secondary" aria-expanded={!!shown} aria-label={t('labiia.similar.exampleOf', { term: name })} onClick={() => setExample(shown ? null : key)}>
            {t('labiia.similar.example')}
          </button>
        )}
        {shown && (
          <p className="similar-example">
            <span className="similar-note">{count!.first.name}: </span>
            {shown.before}
            <mark>{shown.match}</mark>
            {shown.after}
          </p>
        )}
      </li>
    )
  }

  // A definition in English only where the interface is in English.
  const definitionShown = (sense: SimilarSense): string | undefined =>
    answer!.result.language !== 'en' || i18n.language.startsWith('en') ? sense.definition : undefined

  const senseName = (sense: SimilarSense): string => {
    const near = [sense.synonyms, sense.broader, sense.related, sense.narrower, sense.antonyms].find((g) => g.length)
    return definitionShown(sense) ?? near!.slice(0, 4).join(', ')
  }

  const senseBlock = (view: SenseView, n: number) => {
    const at = String(n)
    return (
      <fieldset key={n} className="similar-sense">
        <legend>
          {t(`labiia.similar.pos.${view.sense.pos}`)}
          {answer!.result.words.length > 1 && ` · ${view.sense.of}`}
          {': '}
          {senseName(view.sense)}
        </legend>
        {GROUPS.filter((g) => view.present[g]).map((group) => (
          <div key={group}>
            <h4>{t(`labiia.similar.group.${group}`)}</h4>
            <ul>{view.present[group]!.map((name) => term(name, at))}</ul>
          </div>
        ))}
        {view.absent.length > 0 && (
          <details>
            <summary>{t('labiia.similar.absent', { n: view.absent.length })}</summary>
            <ul className="similar-inline">{view.absent.map((name) => term(name, at))}</ul>
          </details>
        )}
      </fieldset>
    )
  }

  const unknown = answer?.result.words.filter((w) => !w.known) ?? []

  return createPortal(
    <div
      className="modal-overlay similar-overlay"
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="modal similar-terms"
        role="dialog"
        aria-modal="true"
        aria-labelledby="similar-terms-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
          keepTabInside(e, e.currentTarget)
        }}
      >
        <h2 id="similar-terms-title">{t('labiia.similar.title')}</h2>
        <p className="similar-note">{t('labiia.similar.intro')}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void lookUp(text, language)
          }}
        >
          <label className="similar-words">
            {t('labiia.similar.words')}
            <input ref={input} type="text" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <label>
            {t('labiia.search.language')}
            <select
              value={language}
              onChange={(e) => {
                const next = e.target.value as SearchLanguage
                setLanguage(next)
                void lookUp(text, next)
              }}
            >
              {LANGUAGES.map((l) => (
                <option key={l} value={l}>{t(`labiia.search.lang.${l}`)}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={!typedTerms(text).length}>{t('labiia.similar.lookUp')}</button>
        </form>

        <div className="similar-results" aria-live="polite">
          {busy && <p className="similar-note">{t(`labiia.similar.busy.${busy}`)}</p>}
          {failed && <p role="alert">{t('labiia.similar.failed')}</p>}
          {answer && (
            <>
              <fieldset className="similar-sense">
                <legend>{t('labiia.similar.yours')}</legend>
                <ul>{answer.result.words.map((w) => term(w.word, 'own'))}</ul>
                {answer.result.words.some((w) => !answer.counts.has(w.word)) && <p className="similar-note">{t('labiia.similar.yoursAbsent')}</p>}
              </fieldset>
              {unknown.map((w) => (
                <p key={w.word} className="similar-note">
                  {t(w.parts ? 'labiia.similar.unknownExpression' : 'labiia.similar.unknownWord', { word: w.word })}{' '}
                  {w.parts && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        const next = typedTerms(text).flatMap((term) => (term.toLowerCase() === w.word ? w.parts! : [term])).join(', ')
                        setText(next)
                        void lookUp(next, language)
                      }}
                    >
                      {t('labiia.similar.eachWord')}
                    </button>
                  )}
                </p>
              ))}
              {present.map((v, i) => senseBlock(v, i))}
              {present.length === 0 && answer.result.senses.length > 0 && <p className="similar-note">{t('labiia.similar.nonePresent')}</p>}
              {elsewhere.length > 0 && (
                <details>
                  <summary>{t('labiia.similar.otherSenses', { n: elsewhere.length })}</summary>
                  {elsewhere.map((v, i) => senseBlock(v, present.length + i))}
                </details>
              )}
            </>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button
            type="button"
            disabled={!answer || accepted.size === 0}
            onClick={() => {
              const { searchText, fields } = termsSearch(answer!.result, [...accepted])
              onSearch(searchText, fields)
              onClose()
            }}
          >
            {t('labiia.similar.search', { n: answer ? accepted.size : 0 })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
