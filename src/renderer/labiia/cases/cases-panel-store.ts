/**
 * Whether the Cases panel is on screen. A project without cases has no use
 * for it, so it appears by itself with the first case. Closing it is the
 * person's choice on this computer and is remembered; so is opening it, while
 * the program is open, like the other panels.
 */
import { create } from 'zustand'
import { useCodeStore } from '../../stores/code-store'
import { systemCodes } from '../system-codes'

const STORAGE_KEY = 'labiia.casesPanelClosed'

function readClosed(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
}

interface CasesPanelState {
  closed: boolean
  opened: boolean
}

export const useCasesPanel = create<CasesPanelState>(() => ({ closed: readClosed(), opened: false }))

function choose(open: boolean): void {
  useCasesPanel.setState({ closed: !open, opened: open })
  try { localStorage.setItem(STORAGE_KEY, open ? '0' : '1') } catch { /* viewing convenience only */ }
}

export const closeCasesPanel = (): void => choose(false)
export const openCasesPanel = (): void => choose(true)

export function casesPanelShown(state: CasesPanelState, hasCases: boolean): boolean {
  return !state.closed && (state.opened || hasCases)
}

const hasCases = (): boolean => systemCodes('cases', useCodeStore.getState().codes).length > 0

export function useCasesPanelShown(): boolean {
  const there = useCodeStore((s) => systemCodes('cases', s.codes).length > 0)
  return useCasesPanel((s) => casesPanelShown(s, there))
}

/** The View tab's button and menu item. */
export function toggleCasesPanel(): void {
  choose(!casesPanelShown(useCasesPanel.getState(), hasCases()))
}
