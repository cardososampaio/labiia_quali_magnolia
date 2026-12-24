// Builds resources/lexical/synonyms/{pt,es,en}.syn.br, the index behind the
// search's "Similar terms", from the Open Multilingual Wordnet 2.0 packages.
//
//   node scripts/build-synonyms.mjs [folder with the omw-*-2.0.tar.xz files]
//
// Packages missing from the folder are downloaded; each is used only when its
// SHA-256 is the one below. `tar` (with xz) must be on the PATH.
//
// Format (Brotli, UTF-8): a first line "labiia-synonyms 1", comment lines
// starting with "#", then one sense per line, the most used senses first:
//   class \t lemma|lemma \t definition \t narrower \t broader \t related \t antonyms
// The last four are comma-separated sense numbers (base 36, counting sense
// lines from 0); empty fields at the end are left out. Each language is its own
// file because each has its own licence (see synonyms/LICENSE-*.txt).
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { brotliCompressSync, constants } from 'zlib'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'resources/lexical/synonyms')
const RELEASE = 'https://github.com/omwn/omw-data/releases/download/v2.0/'
const PACKAGES = {
  en: '0e09dfb7f096bc3f10b9de68ffecf13839fa22ae46fd9b227cec890d204ca1dc',
  es: 'd8450d42885cd51f3db39fe64219a7a003eeb432b4caa00428285fe6ab224303',
  pt: 'ee1d2b1686299cbed057aba34468576aaa977270902a836c24a01c1f64772c5d'
}
const NOTICE = {
  pt: ['Portuguese senses and lemmas: OpenWN-PT (Valeria de Paiva and Alexandre Rademaker), CC BY-SA 3.0. This file is under CC BY-SA 3.0.',
    'Relations between senses: Princeton WordNet 3.0, Copyright 2006 by Princeton University.'],
  es: ['Spanish senses, lemmas and definitions: Multilingual Central Repository 3.0 (Gonzalez-Agirre, Laparra and Rigau), CC BY 3.0.',
    'Relations between senses: Princeton WordNet 3.0, Copyright 2006 by Princeton University.'],
  en: ['WordNet 3.0 Copyright 2006 by Princeton University, under the WordNet 3.0 licence.']
}
/** A group of neighbours longer than this is cut (only the most general words have so many). */
const MOST_NEIGHBOURS = 150

const source = resolve(process.argv[2] ?? join(tmpdir(), 'labiia-omw'))
mkdirSync(source, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'labiia-omw-x-'))

async function xmlOf(language) {
  const name = `omw-${language}-2.0.tar.xz`
  const archive = join(source, name)
  if (!existsSync(archive)) {
    const res = await fetch(RELEASE + name)
    if (!res.ok) throw new Error(`${name}: ${res.status}`)
    writeFileSync(archive, Buffer.from(await res.arrayBuffer()))
  }
  if (createHash('sha256').update(readFileSync(archive)).digest('hex') !== PACKAGES[language]) throw new Error(`${name}: unexpected SHA-256`)
  // Relative names only: GNU tar reads "C:" as a host.
  copyFileSync(archive, join(work, name))
  execFileSync('tar', ['-xJf', name], { cwd: work })
  return readFileSync(join(work, `omw-${language}`, `omw-${language}.xml`), 'utf-8')
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescape = (s) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) =>
    e[0] === '#' ? String.fromCodePoint(parseInt(e[1] === 'x' ? e.slice(2) : e.slice(1), e[1] === 'x' ? 16 : 10)) : (ENTITIES[e] ?? all))
const attr = (line, name) => {
  const m = line.match(new RegExp(` ${name}="([^"]*)"`))
  return m ? unescape(m[1]) : undefined
}

/** The package's XML has one element per line. */
function parse(xml) {
  const synsets = new Map() // id -> { ili, pos, definition, relations: [type, target synset] }
  const senses = new Map() // sense id -> synset id
  const lemmasOf = new Map() // synset id -> Set of lemmas
  const senseRelations = [] // [sense id, type, target sense id]
  const uses = new Map() // synset id -> corpus occurrences (English only)
  let lemma = null
  let sense = null
  let synset = null
  for (const line of xml.split('\n')) {
    const tag = line.trimStart()
    if (tag.startsWith('<Lemma ')) {
      lemma = attr(tag, 'writtenForm').replace(/_/g, ' ').replace(/\s+/g, ' ').normalize('NFC').toLowerCase().trim()
    } else if (tag.startsWith('<Sense ')) {
      sense = attr(tag, 'id')
      const id = attr(tag, 'synset')
      senses.set(sense, id)
      if (lemma && !/[|\t]/.test(lemma)) {
        if (!lemmasOf.has(id)) lemmasOf.set(id, new Set())
        lemmasOf.get(id).add(lemma)
      }
    } else if (tag.startsWith('<SenseRelation ')) {
      senseRelations.push([sense, attr(tag, 'relType'), attr(tag, 'target')])
    } else if (tag.startsWith('<Count')) {
      const id = senses.get(sense)
      uses.set(id, (uses.get(id) ?? 0) + Number(tag.replace(/<[^>]*>/g, '')))
    } else if (tag.startsWith('<Synset ')) {
      synset = { ili: attr(tag, 'ili'), pos: attr(tag, 'partOfSpeech'), definition: '', relations: [] }
      synsets.set(attr(tag, 'id'), synset)
    } else if (tag.startsWith('<Definition')) {
      // The first clause says what the sense is; the rest are asides and quotes.
      synset.definition ||= unescape(tag.replace(/<[^>]*>/g, '')).split(';')[0].replace(/\s+/g, ' ').trim()
    } else if (tag.startsWith('<SynsetRelation ')) {
      synset.relations.push([attr(tag, 'relType'), attr(tag, 'target')])
    }
  }
  return { synsets, senses, lemmasOf, senseRelations, uses }
}

const GROUP = { hyponym: 0, hypernym: 1, instance_hypernym: 1, derivation: 2, similar: 2, also: 2, attribute: 2, pertainym: 2, antonym: 3 }

const english = parse(await xmlOf('en'))
// Relations and frequency of use come from the English package, by the
// interlingual id every package shares.
const iliOf = (id) => english.synsets.get(id)?.ili
const graph = new Map() // ili -> four Sets of ili
const link = (from, type, to) => {
  const group = GROUP[type]
  if (group === undefined || !from || !to || from === to) return
  let sets = graph.get(from)
  if (!sets) graph.set(from, (sets = [new Set(), new Set(), new Set(), new Set()]))
  sets[group].add(to)
}
for (const synset of english.synsets.values()) for (const [type, target] of synset.relations) link(synset.ili, type, iliOf(target))
for (const [from, type, to] of english.senseRelations) {
  const a = iliOf(english.senses.get(from))
  const b = iliOf(english.senses.get(to))
  link(a, type, b)
  // Derivation and the like are read both ways.
  if (GROUP[type] === 2) link(b, type, a)
}
const usesByIli = new Map()
for (const [id, n] of english.uses) usesByIli.set(iliOf(id), n)

mkdirSync(outDir, { recursive: true })
let total = 0
for (const language of ['pt', 'es', 'en']) {
  const data = language === 'en' ? english : parse(await xmlOf(language))
  const senses = [...data.synsets]
    .map(([id, s]) => ({ ...s, lemmas: [...(data.lemmasOf.get(id) ?? [])] }))
    .filter((s) => s.ili && s.lemmas.length)
    .sort((a, b) => (usesByIli.get(b.ili) ?? 0) - (usesByIli.get(a.ili) ?? 0) || (a.ili < b.ili ? -1 : 1))
  const at = new Map(senses.map((s, i) => [s.ili, i]))
  const sensesOf = new Map() // lemma -> how many senses
  for (const s of senses) for (const l of s.lemmas) sensesOf.set(l, (sensesOf.get(l) ?? 0) + 1)
  // A definition tells senses apart: it is kept only where a lemma has more than one.
  for (const s of senses) if (!s.lemmas.some((l) => sensesOf.get(l) > 1)) s.definition = ''
  const lines = senses.map((s) => {
    const neighbours = [0, 1, 2, 3].map((group) =>
      [...(graph.get(s.ili)?.[group] ?? [])]
        .filter((ili) => at.has(ili))
        .map((ili) => at.get(ili))
        .sort((a, b) => a - b)
        .slice(0, MOST_NEIGHBOURS)
        .map((i) => i.toString(36))
        .join(','))
    return [s.pos === 's' ? 'a' : s.pos, s.lemmas.join('|'), s.definition.replace(/\t/g, ' '), ...neighbours].join('\t').replace(/\t+$/, '')
  })
  const text = ['labiia-synonyms 1', ...NOTICE[language].map((l) => `# ${l}`), ...lines, ''].join('\n')
  const packed = brotliCompressSync(Buffer.from(text, 'utf-8'), {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT, [constants.BROTLI_PARAM_LGWIN]: 24 }
  })
  const file = join(outDir, `${language}.syn.br`)
  writeFileSync(file, packed)
  total += statSync(file).size
  console.log(`${language}: ${lines.length} senses, ${senses.filter((s) => s.definition).length} with a definition, ${(text.length / 1e6).toFixed(1)} MB -> ${(packed.length / 1e6).toFixed(2)} MB`)
}
console.log(`total ${(total / 1e6).toFixed(2)} MB`)
rmSync(work, { recursive: true, force: true })
