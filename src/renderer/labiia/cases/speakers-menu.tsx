/** What a document's menu offers about who speaks: recognise the speakers, or
 *  say whose the whole document is. */
import { useTranslation } from 'react-i18next'
import { useDocumentStore } from '../../stores/document-store'
import { checkoutLockedTitle, useCheckoutLockedBy } from '../../stores/project-store'
import { sourceTypeFromFilename } from '../../utils/format-registry'
import { keyActivate } from '../../utils/key-activate'
import { editRefused } from '../state/edit'
import { recogniseSpeakers } from './speakers-actions'
import { useSpeakers } from './speakers-store'

const SPOKEN = new Set(['text', 'pdf', 'note', 'audio', 'video'])

/** For the document under the pointer, or all the selected ones with it. */
export function SpeakerMenuItems({ sourceGuid, onDone }: { sourceGuid: string; onDone: () => void }) {
  const { t } = useTranslation()
  const lockedBy = useCheckoutLockedBy()
  const sources = useDocumentStore((s) => s.sources)
  const selected = useDocumentStore((s) => s.selectedDocumentGuids)

  const chosen = selected.has(sourceGuid) && selected.size > 1 ? selected : new Set([sourceGuid])
  // A survey is many people's: who answers is its respondents'.
  const documents = sources.filter((s) => chosen.has(s.guid) && s.sourceType !== 'survey')
  if (documents.length === 0) return null
  const spoken = documents.filter((s) => SPOKEN.has(s.sourceType ?? sourceTypeFromFilename(s.name)))

  const item = (label: string, run: () => void) => (
    <div
      className="context-menu-item"
      title={lockedBy ? checkoutLockedTitle(lockedBy) : undefined}
      onClick={() => { onDone(); run() }}
      {...keyActivate({ role: 'menuitem' })}
    >
      {label}
    </div>
  )

  return (
    <>
      {spoken.length > 0 && item(t('labiia.cases.speakers.recognise'), () => recogniseSpeakers(spoken.map((s) => s.guid)))}
      {item(t('labiia.cases.whole.menu', { count: documents.length }), () => {
        if (!editRefused()) useSpeakers.setState({ whole: documents.map((s) => s.guid) })
      })}
    </>
  )
}
