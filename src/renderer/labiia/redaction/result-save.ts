/**
 * Saving a file of a lexical result. One worked out from masked texts has
 * nothing left to hide, so it is saved without asking; the others are asked
 * about at the door (ask.tsx).
 */
import { createContext, useContext } from 'react'
import { withDecision } from './ask'

export const MaskedResult = createContext(false)

type OutputFile = { name: string; mime: string; data: string }

export const saveResultFile = (masked: boolean, file: OutputFile): Promise<boolean> =>
  masked ? withDecision(null, () => window.api.lexical.saveFile(file)) : window.api.lexical.saveFile(file)

/** For the figures inside a result, which don't know how it was made. */
export function useResultSave(): (file: OutputFile) => Promise<boolean> {
  const masked = useContext(MaskedResult)
  return (file) => saveResultFile(masked, file)
}
