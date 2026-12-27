/**
 * The text side of the anonymisation both analyses run before the model
 * reads the corpus: how the corpus is cut into chunks, what each call asks
 * and how its answer is read. Pure (no helper calls), so the window's
 * estimate counts the same chunks the engine sends.
 *
 * - A chunk never goes past `budget` characters unless a single piece is
 *   longer and cannot be cut at a boundary: every name of the corpus must be
 *   seen by some call.
 * - The content analysis cuts at units (`[U12]`); the thematic analysis cuts
 *   at files and, inside a long file, at paragraphs (then lines, then
 *   spaces). Each part of a file is headed by `[arquivo <name>]`, a line the
 *   program writes and the model is told is not an identifier.
 */

import { idioma, tx } from './idioma'

export interface AnonName {
  texto: string
  classe: 'PESSOA' | 'LOCAL' | 'ORG' | 'CONTATO'
}

const ANON_CLASSES = new Set(['PESSOA', 'LOCAL', 'ORG', 'CONTATO'])

/** The JSON in a reply, with or without a code fence around it; a list
 *  inside other text is taken from its brackets. */
export function jsonOf(content: string): unknown {
  const text = content.trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '')
  try {
    return JSON.parse(text)
  } catch {
    const from = text.indexOf('[')
    const to = text.lastIndexOf(']')
    if (from < 0 || to <= from) return undefined
    try {
      return JSON.parse(text.slice(from, to + 1))
    } catch {
      return undefined
    }
  }
}

/** The names of an anonymisation answer, or `null` when it is unreadable. */
export function parseNames(content: string): AnonName[] | null {
  const data = jsonOf(content)
  if (!Array.isArray(data)) return null
  const out: AnonName[] = []
  for (const item of data) {
    if (!item || typeof item !== 'object') return null
    const e = item as Record<string, unknown>
    const texto = typeof e.texto === 'string' ? e.texto.trim() : ''
    const classe = typeof e.classe === 'string' ? e.classe.trim().toUpperCase() : ''
    if (!texto || !ANON_CLASSES.has(classe)) return null
    if (!out.some((n) => n.texto === texto)) out.push({ texto, classe: classe as AnonName['classe'] })
  }
  return out
}

/** Pieces joined by a blank line into chunks of up to `budget` characters;
 *  a piece longer than that is a chunk of its own. */
export function packChunks(pieces: string[], budget: number): string[] {
  const chunks: string[] = []
  let current = ''
  for (const piece of pieces) {
    if (current && current.length + 2 + piece.length > budget) {
      chunks.push(current)
      current = ''
    }
    current = current ? `${current}\n\n${piece}` : piece
  }
  if (current) chunks.push(current)
  return chunks
}

/** `text` cut at `separator` into parts of up to `budget` characters each,
 *  as far as the separator allows (a part with no separator stays whole). */
function cutAt(text: string, separator: RegExp, budget: number): string[] {
  const parts: string[] = []
  let current = ''
  let rest = text
  for (;;) {
    const m = separator.exec(rest)
    const head = m ? rest.slice(0, m.index + m[0].length) : rest
    if (current && current.length + head.length > budget) {
      parts.push(current)
      current = ''
    }
    current += head
    if (!m) break
    rest = rest.slice(m.index + m[0].length)
    if (!rest) break
  }
  if (current) parts.push(current)
  return parts
}

/** A long text in parts of up to `budget` characters: at paragraphs, then
 *  lines, then spaces. A word longer than the budget stays whole. */
export function splitText(text: string, budget: number): string[] {
  if (text.length <= budget) return [text]
  const out: string[] = []
  for (const paragraph of cutAt(text, /\n[ \t]*\n/, budget)) {
    if (paragraph.length <= budget) {
      out.push(paragraph)
      continue
    }
    for (const line of cutAt(paragraph, /\n/, budget)) {
      if (line.length <= budget) out.push(line)
      else out.push(...cutAt(line, /\s+/, budget))
    }
  }
  return out
}

/** Header of one part of a corpus file in an anonymisation chunk. */
export function fileHeader(path: string): string {
  return tx`[arquivo ${path.split('/').pop() ?? path}]`
}

/**
 * The corpus files in chunks for the anonymisation calls: cut at files and,
 * inside a file longer than the budget, at paragraphs; each part carries the
 * header of its file. The files go in path order, whatever order they come
 * in, so the window's estimate and the engine cut the same chunks.
 */
export function fileChunks(files: { path: string; text: string }[], budget: number): string[] {
  const pieces: string[] = []
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  for (const f of sorted) {
    const header = fileHeader(f.path)
    const room = Math.max(1, budget - header.length - 1)
    for (const part of splitText(f.text.replace(/\r\n?/g, '\n'), room)) {
      if (part.trim()) pieces.push(`${header}\n${part}`)
    }
  }
  return packChunks(pieces, budget)
}

/** The analyses whose corpus is anonymised; all but the content analysis send
 *  whole files. */
export type AnonymizedKind = 'ac' | 'atr' | 'tf' | 'ad'

const linhasDoArquivo = (): string => tx('Cada mensagem traz um trecho do corpus. Cada parte começa com uma linha [arquivo D001.txt]; essa linha e as outras ' +
  'linhas entre colchetes que abrem trechos ([resposta ...], [código: ...]) foram escritas pelo programa e não são identificadores.')
const intro = (): Record<AnonymizedKind, string[]> => ({
  ac: [
    tx('Você prepara a anonimização do corpus de uma análise de conteúdo feita pelo labiia_quali.'),
    tx('Cada mensagem traz um trecho do corpus, dividido em unidades marcadas como [U12]; as marcas não são identificadores.')
  ],
  atr: [
    tx('Você prepara a anonimização do corpus de uma análise temática feita pelo labiia_quali.'),
    linhasDoArquivo()
  ],
  tf: [tx('Você prepara a anonimização do corpus de uma análise por teoria fundamentada feita pelo labiia_quali.'), linhasDoArquivo()],
  ad: [tx('Você prepara a anonimização do corpus de uma análise do discurso feita pelo labiia_quali.'), linhasDoArquivo()]
})

/** How the program uses the list, for an analysis not in Portuguese; in
 *  Portuguese it is the anonymising tool's own description. */
const comoUsa = (): string => tx(
  'O programa troca cada nome da lista, em todo o corpus, por um substituto estável, como [PESSOA_1], e troca sozinho e-mails, telefones, documentos de identidade e endereços de site. ' +
  'A troca vale só para a palavra inteira e não distingue maiúsculas: um nome que também é palavra comum é trocado também onde é a palavra comum. ' +
  'Indique o nome com a grafia que aparece no texto. As classes ficam como estão aqui: PESSOA, LOCAL, ORG e CONTATO.'
)

/** The instructions of an anonymisation call: what counts, from the
 *  anonymising tool's own description, and the answer asked. */
export function anonymizeSystem(toolDescription: string, kind: AnonymizedKind): string {
  return [
    ...intro()[kind],
    tx('Liste os identificadores pessoais do trecho: nomes de pessoas (PESSOA), lugares que identifiquem alguém (LOCAL), ' +
      'organizações (ORG) e contatos que o programa não acha sozinho (CONTATO).'),
    idioma() === 'pt' ? `O programa usa a lista assim: ${toolDescription}` : comoUsa(),
    tx('Responda SEMPRE só com JSON válido, sem texto fora dele: uma lista no formato ' +
      '[{"texto": "Ana Souza", "classe": "PESSOA"}], ou [] se o trecho não tiver nenhum identificador.'),
    tx('O pesquisador não está disponível durante a execução: siga com a melhor escolha documentada.')
  ].join('\n')
}
