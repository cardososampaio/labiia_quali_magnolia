/** Whether the attribute grid is open. */
import { create } from 'zustand'

export const useAttributeGrid = create<{ open: boolean }>(() => ({ open: false }))

export function openAttributeGrid(): void {
  useAttributeGrid.setState({ open: true })
}

export function closeAttributeGrid(): void {
  useAttributeGrid.setState({ open: false })
}
