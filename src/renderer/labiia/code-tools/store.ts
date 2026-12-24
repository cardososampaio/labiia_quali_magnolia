/** The tool of a code that is open: dividing it, repeating its coding, or its relations. */
import { create } from 'zustand'

export type CodeTool = 'split' | 'repeat' | 'relations'

export const useCodeTool = create<{ open: { tool: CodeTool; codeGuid: string } | null }>(() => ({ open: null }))

export const openCodeTool = (tool: CodeTool, codeGuid: string): void => useCodeTool.setState({ open: { tool, codeGuid } })
export const closeCodeTool = (): void => useCodeTool.setState({ open: null })
