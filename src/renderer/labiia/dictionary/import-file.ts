/**
 * A dictionary read from a file: a table with a column for the category, one
 * for the term and, if there is one, one for the variant (CSV, Excel or ODS,
 * headed in any of the interface's languages), or the JSON other versions of
 * this analysis wrote.
 *
 * Nothing is guessed: a line that can't be used is told apart by its number,
 * and the person sees what was read before it goes into the analysis.
 */
import { invoke } from '@tauri-apps/api/core'
import { unaccented } from '../text-match/prepare'
import { readTable, releaseTable } from '../tabular-import/reader'
import { nameKey, newCategory, type Dictionary, type DictionaryCategory } from './model'

export interface ReadDictionary {
  categories: DictionaryCategory[]
  /** Lines of the file left out, with why. */
  problems: { line: number; problem: 'noCategory' | 'noTerm' }[]
  /** Terms the file gives only as a name for other forms, which here are searched too. */
  namesSearched: number
}

/** Why a file has no dictionary in it. */
export class DictionaryFileError extends Error {
  constructor(readonly reason: 'columns' | 'json' | 'empty') { super(reason) }
}

const HEADINGS = {
  category: ['categoria', 'category', 'nome da categoria', 'nombre de la categoria', 'category name', 'categoria nome', 'categoria nombre'],
  term: ['termo', 'termino', 'term', 'expressao', 'expresion', 'expression', 'palavra', 'palabra', 'word', 'canonical', 'regra', 'regla', 'rule'],
  variant: ['variante', 'variantes', 'variant', 'variants', 'literal', 'sinonimo', 'sinonimos', 'synonym', 'synonyms']
}

const heading = (cell: string): string => nameKey(unaccented(cell).replace(/[\uFEFF]/g, '').replace(/[_-]+/g, ' '))
const clean = (cell: string | undefined): string => (cell ?? '').replace(/\s+/g, ' ').trim()

/** Lines "term; variant", one category after the other, in the file's order. */
class Builder {
  private readonly categories = new Map<string, { name: string; terms: Map<string, { forms: string[]; named: boolean }> }>()

  add(category: string, term: string, variants: string[], variantsListed: boolean): void {
    let at = this.categories.get(nameKey(category))
    if (!at) this.categories.set(nameKey(category), (at = { name: category, terms: new Map() }))
    let of = at.terms.get(nameKey(term))
    if (!of) at.terms.set(nameKey(term), (of = { forms: [term], named: variantsListed }))
    for (const v of variants) {
      if (nameKey(v) === nameKey(term)) of.named = false
      else if (!of.forms.some((f) => nameKey(f) === nameKey(v))) of.forms.push(v)
    }
  }

  result(): { categories: DictionaryCategory[]; namesSearched: number } {
    const all = [...this.categories.values()]
    return {
      categories: all.map((c) => newCategory(c.name, [...c.terms.values()].map((t) => t.forms.join('; ')).join('\n'))),
      namesSearched: all.reduce((n, c) => n + [...c.terms.values()].filter((t) => t.named).length, 0)
    }
  }
}

const formsIn = (cell: string): string[] => cell.split(';').map(clean).filter(Boolean)

export function dictionaryFromRows(rows: readonly string[][]): ReadDictionary {
  const top = rows.findIndex((r) => r.some((c) => c.trim()))
  if (top < 0) throw new DictionaryFileError('empty')
  const headings = rows[top].map(heading)
  const columnOf = (names: string[]): number => {
    for (const name of names) { const at = headings.indexOf(name); if (at >= 0) return at }
    return -1
  }
  const category = columnOf(HEADINGS.category)
  const variant = columnOf(HEADINGS.variant)
  const term = columnOf(HEADINGS.term)
  if (category < 0 || (term < 0 && variant < 0)) throw new DictionaryFileError('columns')

  const out = new Builder()
  const problems: ReadDictionary['problems'] = []
  for (let i = top + 1; i < rows.length; i++) {
    const name = clean(rows[i][category])
    const terms = formsIn(rows[i][term] ?? '')
    const variants = formsIn(rows[i][variant] ?? '')
    if (!name && !terms.length && !variants.length) continue
    if (!name) { problems.push({ line: i + 1, problem: 'noCategory' }); continue }
    const first = terms[0] ?? variants[0]
    if (!first) { problems.push({ line: i + 1, problem: 'noTerm' }); continue }
    out.add(name, first, [...terms.slice(1), ...variants], terms.length === 1 && variants.length > 0)
  }
  const read = out.result()
  if (!read.categories.length && !problems.length) throw new DictionaryFileError('empty')
  return { ...read, problems }
}

export function dictionaryFromJson(text: string): ReadDictionary {
  const out = new Builder()
  try {
    const file = JSON.parse(text.replace(/^\uFEFF/, '')) as { categories: { name: string; entries: { canonical?: string; variants?: { rawText: string }[] }[] }[] }
    for (const c of file.categories) {
      for (const e of c.entries) {
        const variants = (e.variants ?? []).flatMap((v) => formsIn(v.rawText))
        const term = clean(e.canonical).replace(/;/g, ',') || variants[0]
        if (clean(c.name) && term) out.add(clean(c.name), term, variants, variants.length > 0)
      }
    }
  } catch {
    throw new DictionaryFileError('json')
  }
  const read = out.result()
  if (!read.categories.length) throw new DictionaryFileError('empty')
  return { ...read, problems: [] }
}

/** The kinds of file the picker offers. */
export const DICTIONARY_FILES = '.csv,.tsv,.xlsx,.xls,.ods,.json'

export async function readDictionaryFile(file: File): Promise<ReadDictionary> {
  if (/\.json$/i.test(file.name)) return dictionaryFromJson(await file.text())
  // The backend reads tables of any encoding, separator or workbook. Asked
  // here directly: this is not a document coming into the project.
  const read = await invoke<{ sheetToken?: string; error?: string }>('read_dropped_file', new Uint8Array(await file.arrayBuffer()), {
    headers: { 'x-file-name': encodeURIComponent(file.name) }
  })
  if (read.error) throw new Error(read.error)
  if (!read.sheetToken) throw new DictionaryFileError('columns')
  try {
    return dictionaryFromRows((await readTable(read.sheetToken, {})).rows)
  } finally {
    void releaseTable(read.sheetToken)
  }
}

/** What was read in the place of the dictionary, or added to it. A category
 *  of the same name goes on being the same one, so its review is kept. */
export function takeCategories(current: Dictionary, read: readonly DictionaryCategory[], how: 'replace' | 'add'): Dictionary {
  const known = new Map(current.categories.filter((c) => c.name.trim()).map((c) => [nameKey(c.name), c]))
  if (how === 'replace') return { categories: read.map((c) => ({ ...c, id: known.get(nameKey(c.name))?.id ?? c.id })) }
  const more = new Map(read.map((c) => [nameKey(c.name), c]))
  const kept = current.categories.filter((c) => c.name.trim() || c.terms.trim())
  return {
    categories: [
      ...kept.map((c) => {
        const add = more.get(nameKey(c.name))
        return add ? { ...c, terms: [c.terms.trimEnd(), add.terms].filter(Boolean).join('\n') } : c
      }),
      ...read.filter((c) => !known.has(nameKey(c.name)))
    ]
  }
}
