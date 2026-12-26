/**
 * Small invented projects the tests share, so that the rule of "who says
 * what" is checked on the same texts in the crosstab, the matrix, the
 * counts of people, the exports and what goes to the AI.
 *
 * Texts have an emoji where it matters: positions count characters as a
 * person sees them, not the units JavaScript stores.
 */
import type { Code, PlainTextSelection, TextSource } from '../../../src/renderer/models/types'
import type { CaseInfo, LabiiaData } from '../../../src/renderer/labiia/state/model'
import { EMPTY_DATA } from '../../../src/renderer/labiia/state/model'
import { SYSTEM_ROOT_GUID } from '../../../src/renderer/labiia/system-codes'
import { useLabiiaState } from '../../../src/renderer/labiia/state/store'
import { useCodeStore } from '../../../src/renderer/stores/code-store'
import { useDocumentStore } from '../../../src/renderer/stores/document-store'
import { useProjectStore } from '../../../src/renderer/stores/project-store'
import { useTagStore } from '../../../src/renderer/stores/tag-store'

export interface FixtureTag { guid: string; name: string; value: string; categoryGuid: string; memberSourceGuids: string[]; memberCodeGuids: string[] }
export interface FixtureProject {
  sources: TextSource[]
  contents: Record<string, string>
  codes: Code[]
  categories: { guid: string; name: string; type?: string }[]
  tags: FixtureTag[]
  labiia: LabiiaData
}

export const code = (guid: string, name: string, children: Code[] = [], isCodable = true): Code =>
  ({ guid, name, isCodable, color: '#123456', children }) as Code

/** Where a part of a text is, in characters; `from` tells repeated parts apart. */
export function at(text: string, part: string, from = 0): [number, number] {
  const i = text.indexOf(part, from)
  if (i < 0) throw new Error(`"${part}" is not in the text`)
  return [[...text.slice(0, i)].length, [...text.slice(0, i + part.length)].length]
}

export const sel = (guid: string, [startPosition, endPosition]: [number, number], ...codeGuids: string[]): PlainTextSelection =>
  ({ guid, startPosition, endPosition, codings: codeGuids.map((c) => ({ guid: `${guid}-${c}`, codeGuid: c })) }) as PlainTextSelection

export const source = (guid: string, name: string, selections: PlainTextSelection[]): TextSource =>
  ({ guid, name, sourceType: 'text', selections }) as unknown as TextSource

export const tag = (guid: string, value: string, categoryGuid: string, memberCodeGuids: string[], memberSourceGuids: string[] = []): FixtureTag =>
  ({ guid, name: value, value, categoryGuid, memberCodeGuids, memberSourceGuids })

const person = (codeGuid: string, more: Partial<CaseInfo> = {}): CaseInfo =>
  ({ codeGuid, role: 'participant', aliases: [], wholeSourceGuids: [], ...more })

// ── A focus group in two rounds ───────────────────────────────────────

export const F1 = 'Mod: Como é a escola? 😀 P07: A escola é longe. P08: Perto não é. P07: E falta ônibus.'
export const F2 = 'Mod: O que mudou? P07: Agora tem ônibus na escola.'

/**
 * P07 speaks in both rounds, P08 only in the first, and the moderator in
 * both. Two people are called "Maria", so counting by name would make them
 * one. "Idade" leaves P08 without a value; "Bairro" puts P07 in two groups.
 *
 * Code X: P07 in F1 and in F2, and P08. Code Y: one passage of F1 that runs
 * from P07's first speech into P08's.
 */
export function focusGroup(): FixtureProject {
  return {
    contents: { F1, F2 },
    sources: [
      source('F1', 'Grupo, rodada 1', [
        sel('F1-mod', at(F1, 'Como é a escola? 😀'), 'MOD'),
        sel('F1-p07a', at(F1, 'A escola é longe.'), 'P07'),
        sel('F1-p08', at(F1, 'Perto não é.'), 'P08'),
        sel('F1-p07b', at(F1, 'E falta ônibus.'), 'P07'),
        sel('F1-x-p07', at(F1, 'longe'), 'X'),
        sel('F1-x-p08', at(F1, 'Perto'), 'X'),
        sel('F1-y-both', at(F1, 'é longe. P08: Perto não'), 'Y')
      ]),
      source('F2', 'Grupo, rodada 2', [
        sel('F2-mod', at(F2, 'O que mudou?'), 'MOD'),
        sel('F2-p07', at(F2, 'Agora tem ônibus na escola.'), 'P07'),
        sel('F2-x-p07', at(F2, 'ônibus'), 'X')
      ])
    ],
    codes: [
      code('X', 'Acesso'), code('Y', 'Distância'),
      code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('P07', 'Maria'), code('P08', 'Maria'), code('MOD', 'Moderação')], false)
    ],
    categories: [{ guid: 'ROLE', name: 'Vínculo' }, { guid: 'AGE', name: 'Idade' }, { guid: 'AREA', name: 'Bairro' }],
    tags: [
      tag('STUDENT', 'Estudante', 'ROLE', ['P07', 'P08']),
      tag('AGE-20', '20', 'AGE', ['P07']),
      tag('NORTH', 'Norte', 'AREA', ['P07', 'P08']), tag('SOUTH', 'Sul', 'AREA', ['P07'])
    ],
    labiia: { ...EMPTY_DATA, cases: { P07: person('P07', { aliases: ['P07'] }), P08: person('P08', { aliases: ['P08'] }), MOD: person('MOD', { role: 'moderator', aliases: ['Mod'] }) } }
  }
}

// ── Documents of institutions ─────────────────────────────────────────

const RULE_1 = 'Art. 1 O dado é público. Art. 2 O prazo é de dez dias.'
const RULE_2 = 'Art. 1 O dado pessoal não é público. Art. 2 O prazo pode dobrar. Art. 3 Cabe multa.'
const RULE_3 = 'Art. 1 O acesso é aberto a todos.'
const RULE_4 = 'Art. 1 O pedido tem prazo.'

/**
 * Four rules, two of each institution, and each institution is a case whose
 * documents are its own from beginning to end. By document the codes are
 * R1 {A, B}, R2 {A, B, C}, R3 {A} and R4 {B}; by institution, City {A, B, C}
 * and State {A, B}: a profile no document of the State has. In R2, the first
 * article restricts the first of R1.
 */
export function institutionalRules(): FixtureProject {
  return {
    contents: { R1: RULE_1, R2: RULE_2, R3: RULE_3, R4: RULE_4 },
    sources: [
      source('R1', 'Decreto da Prefeitura', [sel('R1-public', at(RULE_1, 'O dado é público.'), 'A'), sel('R1-term', at(RULE_1, 'O prazo é de dez dias.'), 'B')]),
      source('R2', 'Portaria da Prefeitura', [
        sel('R2-restricts', at(RULE_2, 'O dado pessoal não é público.'), 'A'),
        sel('R2-term', at(RULE_2, 'O prazo pode dobrar.'), 'B'), sel('R2-term-again', at(RULE_2, 'prazo'), 'B'),
        sel('R2-fine', at(RULE_2, 'Cabe multa.'), 'C')
      ]),
      source('R3', 'Lei do Estado', [sel('R3-open', at(RULE_3, 'O acesso é aberto a todos.'), 'A')]),
      source('R4', 'Resolução do Estado', [sel('R4-term', at(RULE_4, 'prazo'), 'B')])
    ],
    codes: [
      code('A', 'Transparência'), code('B', 'Prazo'), code('C', 'Sanção'),
      code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('CITY', 'Prefeitura'), code('STATE', 'Estado')], false)
    ],
    categories: [{ guid: 'LEVEL', name: 'Esfera' }],
    tags: [tag('LOCAL', 'Municipal', 'LEVEL', ['CITY'], ['R1', 'R2']), tag('REGIONAL', 'Estadual', 'LEVEL', ['STATE'], ['R3', 'R4'])],
    labiia: { ...EMPTY_DATA, cases: { CITY: person('CITY', { wholeSourceGuids: ['R1', 'R2'] }), STATE: person('STATE', { wholeSourceGuids: ['R3', 'R4'] }) } }
  }
}

// ── What must not leave the program ───────────────────────────────────

/** The masked name, and a passage only a sensitive code marks. No output may have either. */
export const MASKED = 'Joaquina Prado'
export const SENSITIVE_PASSAGE = 'Fui demitida por adoecer.'
export const MASK = '[NOME]'
const PRIVATE = `Eu sou ${MASKED}. ${SENSITIVE_PASSAGE} A escola ajudou.`

export function sensitiveInterview(): FixtureProject {
  return {
    contents: { S1: PRIVATE },
    sources: [source('S1', 'Entrevista', [
      sel('S1-name', at(PRIVATE, `Eu sou ${MASKED}.`), 'X'), sel('S1-health', at(PRIVATE, SENSITIVE_PASSAGE), 'HEALTH'), sel('S1-school', at(PRIVATE, 'A escola ajudou.'), 'X')
    ])],
    codes: [code('X', 'Acesso'), code('HEALTH', 'Saúde'), code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('P01', MASKED)], false)],
    categories: [], tags: [],
    labiia: {
      ...EMPTY_DATA, cases: { P01: person('P01', { wholeSourceGuids: ['S1'] }) },
      redaction: { sensitiveCodeGuids: ['HEALTH'], terms: [{ text: MASKED, replacement: MASK }] }
    }
  }
}

/** Opens a project in the stores, as the program has it after reading the file. */
export function openProject(project: FixtureProject, savedAnalyses: { guid: string; toolType: string; name: string; config: unknown }[] = []): void {
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useCodeStore.getState().setCodes(project.codes)
  useTagStore.setState({ tags: project.tags as never, categories: project.categories as never })
  useDocumentStore.setState({ sources: project.sources, sourceContents: project.contents, folders: [], sourceFolder: {} })
  useLabiiaState.setState({ data: project.labiia })
  useProjectStore.setState({ savedAnalyses: savedAnalyses as never })
}
