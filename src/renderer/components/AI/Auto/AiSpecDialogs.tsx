/**
 * Opens the settings screen of an automatic AI analysis from the AI tab:
 * Análise temática (`atr`) or Análise de conteúdo (`ac`), one at a time.
 */
import { create } from 'zustand'
import { AcSpecDialog } from './AcSpecDialog'
import { AtrSpecDialog } from './AtrSpecDialog'

export const useAiSpecDialog = create<{ kind: 'atr' | 'ac' | null }>(() => ({ kind: null }))

export function openAiSpec(kind: 'atr' | 'ac'): void {
  useAiSpecDialog.setState({ kind })
}

export function closeAiSpec(): void {
  useAiSpecDialog.setState({ kind: null })
}

export function AiSpecDialogs() {
  const kind = useAiSpecDialog((s) => s.kind)
  if (kind === 'atr') return <AtrSpecDialog onClose={closeAiSpec} />
  if (kind === 'ac') return <AcSpecDialog onClose={closeAiSpec} />
  return null
}
