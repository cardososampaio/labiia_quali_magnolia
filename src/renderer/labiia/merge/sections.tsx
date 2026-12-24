/** Cases, records and relations in the review of a merge: a section each,
 *  shown when the two copies differ in them. */
import { useTranslation } from 'react-i18next'
import type { MergeDiff } from '../../utils/project-diff'
import { useMergeReviewStore } from '../../stores/merge-review-store'
import type { StateDiffItem, StatePart } from './state-diff'

const PARTS: Record<OwnSection, StatePart[]> = { cases: ['cases'], records: ['recordTypes', 'records'], links: ['links'] }

/** A case is a person; a record type is not. */
const sameName = (part: StatePart, apart: boolean): string =>
  part === 'cases' ? (apart ? 'labiia.merge.apart' : 'labiia.merge.joined') : (apart ? 'labiia.merge.apartType' : 'labiia.merge.joinedType')

export type OwnSection = 'cases' | 'records' | 'links'
export const OWN_SECTIONS: OwnSection[] = ['cases', 'records', 'links']

export function isOwnSection(id: string): id is OwnSection {
  return id in PARTS
}

/** The comparison with only that section's items. */
export function ownSection(diff: MergeDiff, id: OwnSection): MergeDiff {
  return diff.labiia ? { ...diff, labiia: { ...diff.labiia, items: diff.labiia.items.filter((i) => PARTS[id].includes(i.part)) } } : diff
}

/** What the item is. A case or record type of theirs named like one here says
 *  that the two will become one, which the researcher can refuse. */
export function StateItemLabel({ item }: { item: StateDiffItem }): JSX.Element {
  const { t } = useTranslation()
  const apart = useMergeReviewStore((s) => s.casesApart.has(item.guid))
  const toggleApart = useMergeReviewStore((s) => s.toggleApart)
  const same = item.sameNameAs
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      {item.part === 'cases' && <span className="color-pip" style={{ background: item.color || '#888', width: 8, height: 8, flexShrink: 0 }} />}
      {item.name}
      {same && (
        <>
          <span style={{ color: 'var(--text-secondary)' }}>({t(sameName(item.part, apart), { name: same.name })})</span>
          <button type="button" className="secondary" style={{ padding: '1px 8px', fontSize: 11.5 }} onClick={() => toggleApart(item.guid)}>
            {t(apart ? 'labiia.merge.join' : 'labiia.merge.keepApart')}
          </button>
        </>
      )}
    </span>
  )
}
