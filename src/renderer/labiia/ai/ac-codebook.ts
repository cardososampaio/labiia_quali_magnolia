/**
 * The codebook of a content analysis and the system prompt built from it.
 *
 * - In the project mode each chosen code is a category: its definition is
 *   the code's description, its positive examples are its own passages and
 *   its negative examples are passages of its siblings in the code tree (the
 *   codes nearest in meaning that it must be told apart from). A code
 *   without a description has nothing to classify by and stays out.
 * - Categories are named `K1`, `K2`, ... and the model answers with that
 *   name, not with the code's: names can repeat, carry punctuation or be
 *   misspelt back.
 * - The system prompt is acR's (`prompts/ac-sistema.md`, credited there),
 *   asking for one answer per unit of the batch.
 */
import systemText from './prompts/ac-sistema.md?raw'
import systemEn from './prompts/ac-sistema.en.md?raw'
import systemEs from './prompts/ac-sistema.es.md?raw'
import type { AnalysisLanguage } from './analysis-language'
import type { AnalysisInitData } from '../../models/types'
import { codepointSlice } from '../../utils/unicode'
import { onlyHidden } from '../redaction/ai'

export interface AcCategory {
  ref: string
  codeGuid?: string
  name: string
  definition: string
  examplesPos: string[]
  examplesNeg: string[]
}

/** Up to this many examples of each kind. */
export const AC_POSITIVE_EXAMPLES = 5
export const AC_NEGATIVE_EXAMPLES = 3
/** An example must be longer than this to say anything... */
const EXAMPLE_MIN = 40
/** ...and is cut to this many characters. */
const EXAMPLE_MAX = 600

/** Where `{{CATEGORIAS}}` stays in the prompt of the AI mode, whose
 *  categories exist only after the model writes the codebook. */
export const AC_CATEGORIES_SLOT = '{{CATEGORIAS}}'

/** The text of every passage coded with one of `codeGuids`, one per span,
 *  from the original text of the documents (or survey cells). */
function passagesOf(data: AnalysisInitData, codeGuids: Set<string>): string[] {
  const out: string[] = []
  for (const src of data.sources) {
    if (src.sourceType === 'image') continue
    const raw = data.sourceContents[src.guid] ?? ''
    const cells = data.surveyCodableCells?.[src.guid] ?? []
    const seen = new Set<string>()
    for (const sel of data.sourceSelections?.[src.guid] ?? []) {
      if (!sel.codings.some((c) => codeGuids.has(c.codeGuid))) continue
      const key = `${sel.surveyCell?.respondentId ?? ''}|${sel.surveyCell?.questionId ?? ''}|${sel.startPosition}|${sel.endPosition}`
      if (seen.has(key)) continue
      seen.add(key)
      let text = raw
      if (sel.surveyCell) {
        const cell = cells.find((c) => c.respondentId === sel.surveyCell!.respondentId && c.questionId === sel.surveyCell!.questionId)
        text = cell?.text ?? ''
      }
      out.push(codepointSlice(text, sel.startPosition, sel.endPosition))
    }
  }
  return out
}

/** The shortest passages longer than `EXAMPLE_MIN`, each on one line and cut to `EXAMPLE_MAX`. */
function examples(passages: string[], max: number): string[] {
  const clean = [...new Set(passages.map((p) => p.replace(/\s+/g, ' ').trim()))]
    .map((p) => ({ p, n: [...p].length }))
    // A passage hidden whole shows nothing of the category.
    .filter((x) => x.n > EXAMPLE_MIN && !onlyHidden(x.p))
    .sort((a, b) => a.n - b.n)
  return clean.slice(0, max).map((x) => (x.n > EXAMPLE_MAX ? codepointSlice(x.p, 0, EXAMPLE_MAX) : x.p))
}

export function codebookFromProject(data: AnalysisInitData, codeGuids: string[]): { categories: AcCategory[]; missingDefinition: string[] } {
  const codes = data.codes ?? []
  const byGuid = new Map(codes.map((c) => [c.guid, c]))
  const categories: AcCategory[] = []
  const missingDefinition: string[] = []
  for (const guid of [...new Set(codeGuids)]) {
    const code = byGuid.get(guid)
    if (!code) continue
    const definition = code.description?.trim() ?? ''
    if (!definition) {
      missingDefinition.push(guid)
      continue
    }
    const own = passagesOf(data, new Set([guid]))
    const siblings = new Set(codes.filter((c) => c.guid !== guid && (c.parentGuid ?? null) === (code.parentGuid ?? null)).map((c) => c.guid))
    // A sibling's passage also coded with this code is no counter-example.
    const ownText = new Set(own.map((p) => p.replace(/\s+/g, ' ').trim()))
    const negatives = passagesOf(data, siblings).filter((p) => !ownText.has(p.replace(/\s+/g, ' ').trim()))
    categories.push({
      ref: `K${categories.length + 1}`,
      codeGuid: guid,
      name: code.name,
      definition,
      examplesPos: examples(own, AC_POSITIVE_EXAMPLES),
      examplesNeg: examples(negatives, AC_NEGATIVE_EXAMPLES)
    })
  }
  return { categories, missingDefinition }
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

const SYSTEM: Record<AnalysisLanguage, string> = { pt: systemText, es: systemEs, en: systemEn }
const EXAMPLES: Record<AnalysisLanguage, { positive: string; negative: string }> = {
  pt: { positive: 'Exemplos positivos:', negative: 'Exemplos negativos:' },
  es: { positive: 'Ejemplos positivos:', negative: 'Ejemplos negativos:' },
  en: { positive: 'Positive examples:', negative: 'Negative examples:' }
}

/** The `CATEGORIAS:` list: `- K1, <nome>: <definição>` with its examples. */
export function categoryList(categories: AcCategory[], language: AnalysisLanguage = 'pt'): string {
  return categories
    .map((c) => {
      const lines = [`- ${c.ref}, ${oneLine(c.name)}: ${oneLine(c.definition)}`]
      if (c.examplesPos.length) lines.push(`  ${EXAMPLES[language].positive}`, ...c.examplesPos.map((e) => `    - "${oneLine(e)}"`))
      if (c.examplesNeg.length) lines.push(`  ${EXAMPLES[language].negative}`, ...c.examplesNeg.map((e) => `    - "${oneLine(e)}"`))
      return lines.join('\n')
    })
    .join('\n')
}

const RULE = /<!-- regra-(unica|multipla) -->([\s\S]*?)<!-- fim -->\n?/g

/** The system prompt. With no categories (the AI mode, before its
 *  codebook exists) the list stays as `AC_CATEGORIES_SLOT`. */
export function acSystem(categories: AcCategory[], multilabel: boolean, question: string, language: AnalysisLanguage = 'pt'): string {
  const text = SYSTEM[language].replace(/\r\n?/g, '\n')
  const rules: Record<string, string> = {}
  for (const m of text.matchAll(RULE)) rules[m[1]] = m[2].trim()
  const slots: Record<string, string> = {
    // The researcher's text never holds `{{`: the helper fills the AI
    // mode's `{{CATEGORIAS}}` later, and must find only the real slot.
    PERGUNTA: oneLine(question).replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }'),
    REGRA: rules[multilabel ? 'multipla' : 'unica'],
    CATEGORIAS: categories.length ? categoryList(categories, language) : AC_CATEGORIES_SLOT
  }
  // One pass over the template: filled text is never searched for slots.
  return text
    .replace(/<!--[\s\S]*?-->\n?/, '')
    .replace(RULE, '')
    .replace(/\{\{(PERGUNTA|REGRA|CATEGORIAS)\}\}/g, (_, slot: string) => slots[slot])
    .trim()
}
