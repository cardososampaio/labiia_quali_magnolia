import type { AnalysisInitData, PlainTextSelection } from '../../src/renderer/models/types'

// A focus group (two participants and whoever moderates), an interview that is
// all Ana's but for the interviewer's questions, a conversation no one was made
// a case in, a spreadsheet, a plain document and an image.

let n = 0
export const sel = (start: number, end: number, codes: string[], extra: Partial<PlainTextSelection> = {}): PlainTextSelection =>
  ({ guid: `P${++n}`, startPosition: start, endPosition: end, codings: codes.map((codeGuid, i) => ({ guid: `P${n}-${i}`, codeGuid })), ...extra }) as PlainTextSelection

/** Code points of the `nth` time `part` is in `text`. */
export const span = (text: string, part: string, nth = 0): [number, number] => {
  let i = -1
  for (let k = 0; k <= nth; k++) i = text.indexOf(part, i + 1)
  const start = [...text.slice(0, i)].length
  return [start, start + [...part].length]
}

export const GROUP = 'Moderadora: como é o posto?\nAna: o posto 😀 fechou.\nBia: fica longe\nModeradora: e a água?\nAna: a água é cara.\nBia: muito cara.'
export const INTERVIEW = 'Entrevistadora: quando mudou?\nAna: em maio, no posto.\nEntrevistadora: e depois?\nAna: depois melhorou.'
export const TALK = 'Rui: a rua alagou\nLia: de novo\nRui: e ninguém veio\nLia: nem a defesa civil'
export const PLAIN = 'Uma lei sobre o posto.'

const group = (part: string, code: string, nth = 0) => sel(...span(GROUP, part, nth), [code])
const interview = (part: string, code: string, nth = 0) => sel(...span(INTERVIEW, part, nth), [code])

export const data = {
  toolType: 'code-frequencies', theme: 'light',
  sources: [
    { guid: 'G', name: 'Grupo.txt', sourceType: 'text' }, { guid: 'N', name: 'Entrevista.txt', sourceType: 'text' },
    { guid: 'T', name: 'Conversa.txt', sourceType: 'text' }, { guid: 'S', name: 'Planilha.csv', sourceType: 'survey' },
    { guid: 'L', name: 'Lei.txt', sourceType: 'text' }, { guid: 'I', name: 'Foto.png', sourceType: 'image' }
  ],
  folders: [{ guid: 'F1', name: 'Bairro Água Verde', parentGuid: null }],
  sourceFolder: { G: 'F1' },
  codes: [{ guid: 'SAUDE', name: 'Saúde', isCodable: true }, { guid: 'AGUA', name: 'Água', isCodable: true }],
  categories: [{ guid: 'GEN', name: 'Gênero', type: 'text' }, { guid: 'ANO', name: 'Ano', type: 'date' }],
  tags: [
    { guid: 'f', name: 'F', categoryGuid: 'GEN', value: 'F' }, { guid: 'm', name: 'M', categoryGuid: 'GEN', value: 'M' },
    { guid: 'y', name: '2024', categoryGuid: 'ANO', value: '2024' }
  ],
  tagMembers: { y: ['N'] },
  respondentTagMembers: {},
  sourceContents: { G: GROUP, N: INTERVIEW, T: TALK, S: 'id,fala\n1,x', L: PLAIN, I: '' },
  surveyCodableCells: { S: [{ respondentId: 'r1', questionId: 'q1', text: 'o posto é bom' }, { respondentId: 'r2', questionId: 'q1', text: 'a água falta' }] },
  surveyEntityLabels: { S: { respondents: { r1: 'Um', r2: 'Dois', r3: 'Três' }, questions: { q1: 'Como é?' } } },
  sourceSelections: {
    G: [group('o posto 😀 fechou.', 'SAUDE'), group('e a água?', 'AGUA'), group('a água é cara.', 'AGUA'), group('Bia: muito cara.', 'AGUA')],
    N: [interview('no posto', 'SAUDE'), interview('quando mudou?', 'SAUDE')],
    L: [sel(...span(PLAIN, 'o posto'), ['SAUDE'])]
  },
  labiia: {
    cases: [
      { codeGuid: 'ANA', name: 'Ana Lúcia', role: 'participant', aliases: ['Ana'], wholeSourceGuids: ['N'] },
      { codeGuid: 'BIA', name: 'Bia', role: 'participant', aliases: [], wholeSourceGuids: [] },
      { codeGuid: 'MOD', name: 'Moderadora', role: 'moderator', aliases: [], wholeSourceGuids: [] }
    ],
    caseSelections: {
      G: [
        group('como é o posto?', 'MOD'), group('o posto 😀 fechou.', 'ANA'), group('fica longe', 'BIA'), group('e a água?', 'MOD'),
        group('a água é cara.', 'ANA'), group('muito cara.', 'BIA')
      ],
      N: [interview('quando mudou?', 'MOD'), interview('e depois?', 'MOD')]
    },
    codeTagMembers: { f: ['ANA', 'BIA'] }, attributeMeta: {}
  }
} as unknown as AnalysisInitData

export const ALL = ['G', 'N', 'T', 'S', 'L', 'I']
export const CODES = ['SAUDE', 'AGUA']
