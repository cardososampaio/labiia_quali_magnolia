/**
 * A draft definition for a code that has no description, so it can be a
 * category of a content analysis on the project's codebook.
 *
 * - One model call per code, with the code's name, the research question
 *   and up to `DRAFT_PASSAGES` passages coded with it (original text, each
 *   on one line and cut to `DRAFT_PASSAGE_MAX` characters).
 * - The draft is only a suggestion: the researcher approves, edits or
 *   refuses it, and only an approved draft becomes the code's description.
 */
import systemText from './prompts/ac-definicao.md?raw'
import type { AnalysisInitData } from '../../models/types'
import { codepointSlice } from '../../utils/unicode'
import type { ModelConfig } from './types'

export const DRAFT_PASSAGES = 5
const DRAFT_PASSAGE_MAX = 600

export function draftSystem(): string {
  return systemText.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->\n?/, '').trim()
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
      if (!passage || seen.has(passage)) continue
      seen.add(passage)
      out.push([...passage].length > DRAFT_PASSAGE_MAX ? codepointSlice(passage, 0, DRAFT_PASSAGE_MAX) : passage)
      if (out.length >= DRAFT_PASSAGES) return out
    }
  }
  return out
}

export function draftMessage(name: string, question: string, passages: string[]): string {
  const lines = [`Código: ${name.replace(/\s+/g, ' ').trim()}`]
  if (question.trim()) lines.push('', `Pergunta de pesquisa: ${question.replace(/\s+/g, ' ').trim()}`)
  lines.push('', 'Trechos codificados com ele:')
  if (passages.length) lines.push(...passages.map((p) => `- "${p}"`))
  else lines.push('(nenhum trecho codificado ainda: baseie-se no nome)')
  return lines.join('\n')
}

/** Asks the model for a draft definition of one code. */
export async function draftDefinition(model: ModelConfig, data: AnalysisInitData, codeGuid: string, question: string): Promise<string> {
  const code = data.codes.find((c) => c.guid === codeGuid)
  if (!code) throw new Error('unknown-code')
  const text = await window.api.ai.complete(model, draftSystem(), draftMessage(code.name, question, draftPassages(data, codeGuid)))
  return text.trim()
}
