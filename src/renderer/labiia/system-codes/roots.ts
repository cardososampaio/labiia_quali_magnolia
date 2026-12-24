/** Making the top-level codes of the system families, the first time a
 *  project needs them. A project that never had a case or a record has none,
 *  and stays as other versions of the program write it. */
import type { Code } from '../../models/types'
import { t } from '../../i18n'
import { useCodeStore } from '../../stores/code-store'
import { useProjectStore } from '../../stores/project-store'
import { SYSTEM_ROOT_GUID, type SystemFamily } from './index'

/** The family's top-level code, named in the interface's language when it is
 *  made: other programs show that name. It groups; passages can't be coded with it. */
export function ensureRoot(family: SystemFamily): Code {
  const guid = SYSTEM_ROOT_GUID[family]
  const found = useCodeStore.getState().findCode(guid)
  if (found) return found
  const root: Code = { guid, name: t(`labiia.systemCodes.${family}`), isCodable: false, children: [] }
  useCodeStore.setState((s) => ({ codes: [...s.codes, root] }))
  useProjectStore.getState().markDirty()
  return root
}
