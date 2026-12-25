/**
 * The first time the program's window opens on this computer, an offer of
 * the guided tour in the corner. It never covers the work nor takes the
 * keyboard, and any answer is the last time it is made.
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import labiiaIconUrl from '../../assets/labiia-icon.png'
import { declineInvitation, openTour, useTour } from './tour-store'
import './tour.css'

const WAIT = 2600

export function TourInvitation() {
  const { t } = useTranslation()
  const due = useTour((s) => !s.invited && !s.open)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!due) return
    const timer = window.setTimeout(() => setReady(true), WAIT)
    return () => clearTimeout(timer)
  }, [due])
  if (!due || !ready) return null
  return (
    <aside className="tour-invitation" role="complementary" aria-label={t('labiia.tour.title')}>
      <span className="tour-invitation-art" aria-hidden><img src={labiiaIconUrl} alt="" /></span>
      <div>
        <strong>{t('labiia.tour.invitation.title')}</strong>
        <p>{t('labiia.tour.invitation.text')}</p>
        <div className="tour-invitation-actions">
          <button type="button" className="tour-go" onClick={openTour}>{t('labiia.tour.invitation.yes')}</button>
          <button type="button" className="tour-quiet" onClick={declineInvitation}>{t('labiia.tour.opening.notNow')}</button>
        </div>
      </div>
    </aside>
  )
}
