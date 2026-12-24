/**
 * A corpus in IRaMuTeQ's format: each text after a line
 * `**** *variable_value …`, with the variables of the unit.
 *
 * IRaMuTeQ reads names and values as one word each, without accents or
 * punctuation. Two that only differ in what is taken away would become one,
 * so the second gets a number: "Sao Paulo" next to "São Paulo" is
 * `saopaulo2`.
 */
import type { AnalysisInitData } from '../../models/types'
import { rawVariablesFor, variablePart, type AnalysisUnit, type RawVariable } from '../units'

/** The names the program gives. An attribute of the project with one of them
 *  is told apart from it. */
const FIXED_NAMES = ['doc', 'pasta', 'codigo', 'caso', 'caracteristica']

const identity = (text: string): string => text.normalize('NFC').trim().toLocaleLowerCase()

/** A sanitized word for each different original, never the same for two. */
class Words {
  private readonly byOriginal = new Map<string, string>()
  private readonly used = new Set<string>()

  for(key: string, text: string): string {
    let word = this.byOriginal.get(key)
    if (word) return word
    const base = variablePart(text)
    word = base
    for (let n = 2; this.used.has(word); n++) word = `${base}${n}`
    this.used.add(word)
    this.byOriginal.set(key, word)
    return word
  }
}

/** A line that starts like a text or a theme would cut the corpus there when
 *  read back: it gets a mark in front, and keeps all it had. */
export function corpusText(text: string): string {
  return text
    .split(/\r\n|[\r\n\u000b\u000c\u001c-\u001e\u0085\u2028\u2029]/)
    .map((line) => (/^[\s\u0085]*(\*\*\*\*|-\*)/.test(line) ? `· ${line}` : line))
    .join('\n')
}

export function toIramuteq(data: AnalysisInitData, units: AnalysisUnit[]): string {
  const names = new Words()
  for (const name of FIXED_NAMES) names.for(`fixed:${name}`, name)
  const values = new Map<string, Words>()
  const documentName = new Map(data.sources.map((s) => [s.guid, s.name]))

  const token = (v: RawVariable): string => {
    const name = names.for(v.fixed ? `fixed:${v.name}` : identity(v.name), v.name)
    let words = values.get(name)
    if (!words) values.set(name, (words = new Words()))
    return `*${name}_${words.for(identity(v.value), v.value)}`
  }

  const pairs = (unit: AnalysisUnit): RawVariable[] => {
    if (!unit.subject) return [{ name: 'codigo', value: unit.label, fixed: true }]
    const own = rawVariablesFor(unit.subject, data).pairs
    // What a case says in one document has that document's variables too.
    const sourceGuid = unit.kind === 'case-in-document' ? unit.parts[0].sourceGuid : unit.subject.kind === 'case' ? undefined : unit.subject.sourceGuid
    if (unit.kind === 'case-in-document') own.push(...rawVariablesFor({ kind: 'document', sourceGuid: sourceGuid! }, data, false).pairs)
    // As the analyses do, a text of a document says which one (a row, its spreadsheet).
    if (sourceGuid) own.push({ name: 'doc', value: documentName.get(sourceGuid) ?? unit.label, fixed: true })
    return own
  }

  return units
    .map((unit) => {
      const line = ['****', ...[...new Set(pairs(unit).map(token))].sort()].join(' ')
      return `${line}\n${corpusText(unit.parts.map((p) => p.text).join('\n'))}\n`
    })
    .join('\n')
}
