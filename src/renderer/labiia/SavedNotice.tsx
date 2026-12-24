/**
 * "Project saved", shown for a moment when the researcher saves.
 *
 * The program also writes the project by itself after every edit, so the
 * state in the title bar says "Saved" either way. Closing without saving
 * goes back to the last save the researcher asked for (last-saved.ts), and
 * this is how they know that it happened. It closes by itself and takes
 * neither the focus nor a click, so saving never interrupts the work;
 * automatic saves show nothing.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { t } from '../i18n'
import { useProjectStore } from '../stores/project-store'
import { Icon, faCheck } from '../components/Icon'

export const SAVED_NOTICE_MS = 2500

/** How many saves were announced (each one starts the time again), and
 *  whether the last is still on screen. */
const useSavedNotice = create<{ saves: number; shown: boolean }>(() => ({ saves: 0, shown: false }))

/** After a save the researcher asked for has reached the file. */
export function announceSaved(): void {
  useSavedNotice.setState((s) => ({ saves: s.saves + 1, shown: true }))
}

export function SavedNotice(): JSX.Element {
  const { saves, shown } = useSavedNotice()
  const name = useProjectStore((s) => s.name)
  useEffect(() => {
    if (!shown) return
    const timer = setTimeout(() => useSavedNotice.setState({ shown: false }), SAVED_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [saves, shown])
  // The region is always there, so that screen readers read what enters it.
  return (
    <div className="labiia-saved-region" role="status">
      {shown && (
        <div key={saves} className="labiia-saved-notice" data-testid="saved-notice">
          <span className="labiia-saved-mark"><Icon icon={faCheck} /></span>
          <span className="labiia-saved-text">
            <strong>{t('labiia.savedNotice')}</strong>
            <span>{name}</span>
          </span>
        </div>
      )}
    </div>
  )
}
