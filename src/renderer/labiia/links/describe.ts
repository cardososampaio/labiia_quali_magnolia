/** How the ends of relations are named, coloured and offered for choosing. */
import { t } from '../../i18n'
import type { Code } from '../../models/types'
import { useCodeStore } from '../../stores/code-store'
import { useTagStore } from '../../stores/tag-store'
import type { Link, LinkEnd, LinkType } from '../state/model'
import { analyticCodes, systemCodes } from '../system-codes'
import { endName, linkTypeName, linkTypeOf } from './edit'

export const kindName = (kind: LinkEnd['kind']): string => t(`labiia.links.kind.${kind}`)

/** The name of an end, or what to say of one that was deleted. */
export const endLabel = (end: LinkEnd): string => endName(end) || t('labiia.links.gone')

export const endColor = (end: LinkEnd): string | undefined =>
  end.kind === 'category' ? undefined : useCodeStore.getState().findCode(end.guid)?.color

/** "A is a cause of B". */
export const linkSentence = (l: Link): string => `${endLabel(l.from)} ${linkTypeName(linkTypeOf(l.typeGuid))} ${endLabel(l.to)}`

export const directionName = (d: LinkType['direction']): string => t(d === 'directed' ? 'labiia.links.directed' : 'labiia.links.undirected')

export interface EndChoice {
  end: LinkEnd
  name: string
  /** The codes above it, to tell apart two of the same name. */
  path: string
  color?: string
}

/** Everything a relation can join: the researcher's codes, the cases and the attributes. */
export function endChoices(): EndChoice[] {
  const codes = useCodeStore.getState().codes
  const out: EndChoice[] = []
  const walk = (list: Code[], path: string[]): void => {
    for (const c of list) {
      // A code that only groups others can be related too.
      out.push({ end: { kind: 'code', guid: c.guid }, name: c.name, path: path.join(' › '), color: c.color })
      walk(c.children ?? [], [...path, c.name])
    }
  }
  walk(analyticCodes(codes), [])
  for (const c of systemCodes('cases', codes)) out.push({ end: { kind: 'case', guid: c.guid }, name: c.name, path: '', color: c.color })
  for (const c of useTagStore.getState().categories) out.push({ end: { kind: 'category', guid: c.guid }, name: c.name, path: '' })
  return out
}
