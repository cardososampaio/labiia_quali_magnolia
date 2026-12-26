/**
 * What labiia_quali does is described by what it does for the researcher,
 * never by another qualitative analysis program, its maker or a feature of
 * its own name. This fails when one of those names enters a file, by its
 * text or by its path.
 *
 * The list is of hashes, so the names are not written here either. To add
 * one: write it in lower case, without spaces or punctuation, and keep the
 * first 16 characters of its SHA-256.
 *
 * Not covered: Magnolia, which labiia_quali derives from and credits, and
 * file formats the program reads or writes, named so people know what opens.
 */
import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '../..')

const NAMES = new Set([
  '6772da6b8a4800cf', '9c6d73e94c6a32e3', 'f8f968acfb5e6083', '7d4bcfa6db230ae3', 'bc42aff898c06520', '0a78b6a9a5835285',
  '72fec3a0d7525e70', '31b5d678652d52d4', 'a3af3b57471b348d', '2cbc8a06136be58f', 'ed5bb7750bda6bd8', '405d1c00bb3d5a27',
  'b90338d1e8868aa5', 'b91ec3d23b10f1c7', 'e74cc53a3bde5570', '433981102bbf3fe7', 'c6a8f972dd84b740', 'd3ee719cc1a5702c',
  'e555097cc6a98ada', '7ce671e349c55bb9', 'b9007817aff25919', 'abcc95e73b5e9361', 'b592dd3c66cb0257', 'b64def41cfcf0f8f',
  '38d1df01fd493ad2', '2afe279f40522fa3', 'dc6cec3f2ac616be', '5df33717957fa4bd', '5b5fb0e7c15f2d5f', 'e2ea5c728a62dec1'
])

/** How many mentions a file may have: Magnolia's own history and comments
 *  about files other programs write, and the manual pages that say how to
 *  open a project that came from one. A number here only goes down. */
const ALLOWED: Record<string, number> = {
  'CHANGELOG.md': 23,
  'README.magnolia.md': 2,
  'crates/magnolia-core/src/qdpx/archive.rs': 4,
  'crates/magnolia-core/src/qdpx/deserializer.rs': 2,
  'crates/magnolia-core/src/qdpx/reader.rs': 2,
  'crates/magnolia-core/src/qdpx/serializer.rs': 4,
  'crates/magnolia-core/src/qdpx/survey_refi.rs': 1,
  'crates/magnolia-core/src/qdpx/writer.rs': 2,
  'crates/magnolia-core/src/xml_build.rs': 2,
  'crates/magnolia-core/tests/foreign_files.rs': 3,
  'crates/magnolia-core/tests/serializer.rs': 9,
  'crates/magnolia-core/tests/storage.rs': 7,
  'manual/guide/introduction.md': 2,
  'manuais/problemas.html': 5,
  'manuais/projetos.html': 8,
  'manuais/en/problemas.html': 5,
  'manuais/en/projetos.html': 8,
  'manuais/es/problemas.html': 5,
  'manuais/es/projetos.html': 8,
  'src/renderer/components/Analysis/intercoder/intercoder-model.ts': 2,
  'src/renderer/components/DocumentBrowser/DocumentBrowser.tsx': 1,
  'src/renderer/utils/guid.ts': 2
}

const TEXT_FILE = /\.(tsx?|m?js|rs|css|html|md|jsonl?|toml|ya?ml|txt|nsh|ps1|sh|py|R|desktop|xml)$/
/** Word lists of whole languages, where any string can be a word. */
const WORD_LISTS = /^resources\/lexical\//
const LONGEST = 24

const known = new Map<string, boolean>()
function isName(joined: string, names: Set<string>): boolean {
  let found = known.get(joined)
  if (found === undefined) {
    found = names.has(createHash('sha256').update(joined).digest('hex').slice(0, 16))
    known.set(joined, found)
  }
  return found
}

/** The mentions in a text. A name can be one word, several ("Two Words"),
 *  part of an identifier (`fromName`) or carry a version ("Name24"). */
function mentions(text: string, names = NAMES): string[] {
  const words = text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const found: string[] = []
  words.forEach((word, i) => {
    let joined = ''
    for (let k = 0; k < 3 && i + k < words.length; k++) {
      joined += words[i + k]
      if (joined.length > LONGEST) break
      if (isName(joined, names) || (/\p{L}\d+$/u.test(joined) && isName(joined.replace(/\d+$/, ''), names))) {
        found.push(words.slice(i, i + k + 1).join(' '))
        break
      }
    }
  })
  return found
}

describe('names of other qualitative analysis programs', () => {
  it('finds a name however it is written', () => {
    const names = new Set([createHash('sha256').update('programax').digest('hex').slice(0, 16)])
    for (const text of ['ProgramaX', 'from Programa X.', 'programa.x', 'openProgramax()', 'PROGRAMAX24']) expect(mentions(text, names), text).toHaveLength(1)
    expect(mentions('programa y', names)).toEqual([])
    known.clear()
  })

  it('enter no file, by its text or its path', () => {
    const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0')
    const over: string[] = []
    for (const file of new Set(files)) {
      if (!file) continue
      let text = ''
      if (TEXT_FILE.test(file) && !WORD_LISTS.test(file)) {
        try { text = readFileSync(join(ROOT, file), 'utf8') } catch { continue } // removed, not yet committed
      }
      const found = mentions(`${file}\n${text}`)
      if (found.length > (ALLOWED[file] ?? 0)) over.push(`${file}: ${found.length} (${[...new Set(found)].join(', ')}), allowed ${ALLOWED[file] ?? 0}`)
    }
    expect(over).toEqual([])
  }, 120_000)
})
