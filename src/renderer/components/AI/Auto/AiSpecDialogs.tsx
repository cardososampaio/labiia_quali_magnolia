/**
 * Opens the settings screen of an automatic AI analysis from the AI tab:
 * Análise temática (`atr`), Análise de conteúdo (`ac`), Teoria fundamentada
 * (`tf`) or Análise do discurso (`ad`), one at a time.
 */
import { create } from 'zustand'
import type { AnalysisKind } from '../../../labiia/ai/types'
import { AcSpecDialog } from './AcSpecDialog'
import { AdSpecDialog } from './AdSpecDialog'
import { AtrSpecDialog } from './AtrSpecDialog'
import { TfSpecDialog } from './TfSpecDialog'

export const useAiSpecDialog = create<{ kind: AnalysisKind | null }>(() => ({ kind: null }))

export function openAiSpec(kind: AnalysisKind): void {
  useAiSpecDialog.setState({ kind })
}

export function closeAiSpec(): void {
  useAiSpecDialog.setState({ kind: null })
}

export function AiSpecDialogs() {
  const kind = useAiSpecDialog((s) => s.kind)
  if (kind === 'atr') return <AtrSpecDialog onClose={closeAiSpec} />
  if (kind === 'ac') return <AcSpecDialog onClose={closeAiSpec} />
  if (kind === 'tf') return <TfSpecDialog onClose={closeAiSpec} />
  if (kind === 'ad') return <AdSpecDialog onClose={closeAiSpec} />
  return null
}
