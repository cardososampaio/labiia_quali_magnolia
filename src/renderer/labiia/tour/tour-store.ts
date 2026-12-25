/**
 * Whether the guided tour is open, and what this computer remembers of it:
 * the stops already seen, where it was left, and that the invitation of the
 * first time was answered, so it is made only once.
 */
import { create } from 'zustand'
import { STOPS, type StopId } from './stops'

const KEY = 'labiia.tour'

interface Remembered {
  invited: boolean
  seen: StopId[]
  /** The stop to go on from; none after the tour is finished. */
  left: StopId | null
}

export function readRemembered(text: string | null): Remembered {
  let raw: Partial<Record<keyof Remembered, unknown>> = {}
  try { raw = (JSON.parse(text ?? '{}') as typeof raw) ?? {} } catch { /* unreadable: as on a new computer */ }
  const known = (v: unknown): v is StopId => STOPS.some((s) => s.id === v)
  return {
    invited: raw.invited === true,
    seen: Array.isArray(raw.seen) ? raw.seen.filter(known) : [],
    left: known(raw.left) ? raw.left : null
  }
}

const stored = (): Remembered => {
  try { return readRemembered(localStorage.getItem(KEY)) } catch { return readRemembered(null) }
}

interface TourState extends Remembered {
  open: boolean
}

export const useTour = create<TourState>(() => ({ open: false, ...stored() }))

function remember(change: Partial<Remembered>): void {
  useTour.setState(change)
  const { invited, seen, left } = useTour.getState()
  try { localStorage.setItem(KEY, JSON.stringify({ invited, seen, left })) } catch { /* kept for this session */ }
}

export const openTour = (): void => {
  remember({ invited: true })
  useTour.setState({ open: true })
}
export const declineInvitation = (): void => remember({ invited: true })
export const markSeen = (id: StopId): void => {
  const { seen } = useTour.getState()
  remember({ left: id, seen: seen.includes(id) ? seen : [...seen, id] })
}
export const finishTour = (): void => remember({ left: null })
export const closeTour = (): void => useTour.setState({ open: false })
