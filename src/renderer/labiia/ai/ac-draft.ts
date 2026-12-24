/**
 * A draft definition for a code that has no description, so it can be a
 * category of a content analysis on the project's codebook.
 *
 * - One model call per code, with the code's name, the research question
 *   and up to `DRAFT_PASSAGES` passages coded with it (original text, each
 *   on one line and cut to `DRAFT_PASSAGE_MAX` characters).
 * - The draft is only a suggestion: the researcher approves, edits or
 *   refuses it, and only an approved draft becomes the code's description.
 * - What is sensitive is hidden in the name, the question and the passages.
 */
import systemText from './prompts/ac-definicao.md?raw'
import systemEn from './prompts/ac-definicao.en.md?raw'
import systemEs from './prompts/ac-definicao.es.md?raw'
import { analysisLanguage, type AnalysisLanguage } from './analysis-language'
import type { AnalysisInitData } from '../../models/types'
import { codepointSlice } from '../../utils/unicode'
import type { ModelConfig } from './types'
import { projectAiMask, projectMasker } from '../redaction'
import { maskAnalysisData, onlyHidden } from '../redaction/ai'

export const DRAFT_PASSAGES = 5
const DRAFT_PASSAGE_MAX = 600

const SYSTEM: Record<AnalysisLanguage, string> = { pt: systemText, es: systemEs, en: systemEn }
const MESSAGE: Record<AnalysisLanguage, { code: string; question: string; passages: string; none: string }> = {
  pt: { code: 'Código', question: 'Pergunta de pesquisa', passages: 'Trechos codificados com ele:', none: '(nenhum trecho codificado ainda: baseie-se no nome)' },
  es: { code: 'Código', question: 'Pregunta de investigación', passages: 'Fragmentos codificados con él:', none: '(todavía no hay fragmentos codificados: básate en el nombre)' },
  en: { code: 'Code', question: 'Research question', passages: 'Passages coded with it:', none: '(no coded passages yet: go by the name)' }
}

export function draftSystem(language: AnalysisLanguage = 'pt'): string {
  return SYSTEM[language].replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->\n?/, '').trim()
}

/** Up to `DRAFT_PASSAGES` distinct passages coded with the code itself. */
export function draftPassages(data: AnalysisInitData, codeGuid: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const src of data.sources) {
    if (src.sourceType === 'image') continue
    const raw = data.sourceContents[src.guid] ?? ''
    const cells = data.surveyCodableCells?.[src.guid] ?? []
    for (const sel of data.sourceSelections?.[src.guid] ?? []) {
      if (!sel.codings.some((c) => c.codeGuid === codeGuid)) continue
      let text = raw
      if (sel.surveyCell) {
        const cell = cells.find((c) => c.respondentId === sel.surveyCell!.respondentId && c.questionId === sel.surveyCell!.questionId)
        text = cell?.text ?? ''
      }
      const passage = codepointSlice(text, sel.startPosition, sel.endPosition).replace(/\s+/g, ' ').trim()
      if (!passage || onlyHidden(passage) || seen.has(passage)) continue
      seen.add(passage)
      out.push([...passage].length > DRAFT_PASSAGE_MAX ? codepointSlice(passage, 0, DRAFT_PASSAGE_MAX) : passage)
      if (out.length >= DRAFT_PASSAGES) return out
    }
  }
  return out
}

export function draftMessage(name: string, question: string, passages: string[], language: AnalysisLanguage = 'pt'): string {
  const m = MESSAGE[language]
  const lines = [`${m.code}: ${name.replace(/\s+/g, ' ').trim()}`]
  if (question.trim()) lines.push('', `${m.question}: ${question.replace(/\s+/g, ' ').trim()}`)
  lines.push('', m.passages)
  if (passages.length) lines.push(...passages.map((p) => `- "${p}"`))
  else lines.push(m.none)
  return lines.join('\n')
}

/** Asks the model for a draft definition of one code. */
export async function draftDefinition(model: ModelConfig, data: AnalysisInitData, codeGuid: string, question: string): Promise<string> {
  const sent = maskAnalysisData(data, projectMasker()).data
  const code = sent.codes.find((c) => c.guid === codeGuid)
  if (!code) throw new Error('unknown-code')
  const language = analysisLanguage()
  const message = draftMessage(code.name, projectAiMask().free(question), draftPassages(sent, codeGuid), language)
  const text = await window.api.ai.complete(model, draftSystem(language), message)
  return text.trim()
}
