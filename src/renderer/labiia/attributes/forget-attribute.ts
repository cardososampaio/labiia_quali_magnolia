/** What the project says about an attribute, and its relations, go with it. */
import { editLabiia } from '../state/edit'

export function forgetAttribute(categoryGuid: string): void {
  editLabiia((d) => {
    const links = d.links.filter((l) => ![l.from, l.to].some((e) => e.kind === 'category' && e.guid === categoryGuid))
    const related = links.length !== d.links.length
    if (!d.attributeMeta[categoryGuid]) return related ? { links } : undefined
    const { [categoryGuid]: _gone, ...attributeMeta } = d.attributeMeta
    return { attributeMeta, ...(related ? { links } : {}) }
  })
}
