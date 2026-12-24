/** Whether the attribute grid is open, and the case it was opened at. */
import { create } from 'zustand'

export const useAttributeGrid = create<{ open: boolean; caseGuid?: string }>(() => ({ open: false }))

export function openAttributeGrid(): void {
  useAttributeGrid.setState({ open: true, caseGuid: undefined })
}

/** On the cases, with this one's row selected and in view. */
export function openAttributeGridAtCase(caseGuid: string): void {
  useAttributeGrid.setState({ open: true, caseGuid })
}

export function closeAttributeGrid(): void {
  useAttributeGrid.setState({ open: false, caseGuid: undefined })
}
