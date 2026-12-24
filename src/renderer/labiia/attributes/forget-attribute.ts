/** What the project says about an attribute goes with it. */
import { editLabiia } from '../state/edit'

export function forgetAttribute(categoryGuid: string): void {
  editLabiia((d) => {
    if (!d.attributeMeta[categoryGuid]) return undefined
    const { [categoryGuid]: _gone, ...attributeMeta } = d.attributeMeta
    return { attributeMeta }
  })
}
