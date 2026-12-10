/**
 * The project the manual's pictures show: made-up interviews about university
 * life, coded, plus the made-up interviews of the Mac check so the lexical
 * analyses have enough text. Nothing in it comes from real research data,
 * so the pictures can be published.
 */
import { corpus } from '../mac-check/corpus.mjs'

export function fixture() {
let n = 0
const id = () => `00000000-0000-4000-8000-${(++n).toString(16).toUpperCase().padStart(12, '0')}`
const WHEN = '2026-11-15T10:00:00.000Z'
const T = {
'Entrevista 1 - Ana.txt': `Participante 1 | primeiro ano | integral

Como foi o primeiro semestre?

Corrido. A carga de leitura é maior do que eu esperava, principalmente os textos semanais. Também trabalho duas noites por semana, então quase todo fim de semana vai para os trabalhos.

A quem você recorre quando aperta?

Minha orientadora tem sido muito atenciosa. Ela responde rápido e as monitorias me ajudaram com as referências. Também conto com um grupo de estudos da minha primeira turma.`,
'Entrevista 2 - Bruno.txt': `Participante 2 | terceiro ano | meio período

O que mudou desde que você entrou?

Passei para meio período por causa do emprego. A carga de leitura ficou administrável, mas sinto falta do campus. A maioria das aulas é on-line, o que combina com meus horários, mas às vezes é solitário.

Que apoio você gostaria de ter mais?

Orientação de carreira. O pessoal da biblioteca é ótimo e o atendimento on-line é rápido, mas ninguém conversou comigo sobre o que vem depois da graduação.`,
'Entrevista 3 - Carla.txt': `Participante 3 | segundo ano | integral

Como é uma semana típica?

Aulas três dias, estágio às quintas e o resto é estudo. O estágio não é remunerado, então o dinheiro é curto e a carga vai se acumulando.

O que ajuda?

Os amigos do centro acadêmico. A gente cozinha junto aos domingos e planeja a semana. Sem eles acho que eu teria desistido no primeiro ano.`,
'Entrevista 4 - Diego.txt': `Participante 4 | quarto ano | integral

Como você descreveria o curso hoje?

Mais tranquilo que no começo. Aprendi a organizar a rotina com uma agenda, e isso fez diferença. O trabalho de conclusão ainda me preocupa.

E o apoio da universidade?

Os professores do laboratório são muito presentes. A bolsa de pesquisa ajuda a pagar o transporte, mas atrasa às vezes, e aí o dinheiro aperta.`
}
const CODES = [
  { name: 'Estudos', color: '#E5674B', children: [
    { name: 'Carga de leitura', color: '#EC927D', phrases: ['A carga de leitura é maior do que eu esperava, principalmente os textos semanais', 'A carga de leitura ficou administrável', 'a carga vai se acumulando', 'O trabalho de conclusão ainda me preocupa'] },
    { name: 'Ensino on-line', color: '#F0B2A3', phrases: ['A maioria das aulas é on-line, o que combina com meus horários, mas às vezes é solitário'] },
    { name: 'Organização da rotina', color: '#F4C9BE', phrases: ['Aprendi a organizar a rotina com uma agenda, e isso fez diferença'] } ] },
  { name: 'Apoio', color: '#5B8DEF', children: [
    { name: 'Professores e equipe', color: '#8FB0F3', phrases: ['Minha orientadora tem sido muito atenciosa', 'O pessoal da biblioteca é ótimo e o atendimento on-line é rápido', 'Os professores do laboratório são muito presentes', 'as monitorias me ajudaram com as referências'] },
    { name: 'Amigos e colegas', color: '#B9CDF7', phrases: ['Também conto com um grupo de estudos da minha primeira turma', 'Os amigos do centro acadêmico', 'Sem eles acho que eu teria desistido no primeiro ano'] } ] },
  { name: 'Dinheiro e trabalho', color: '#4CAF8E', phrases: ['Também trabalho duas noites por semana', 'Passei para meio período por causa do emprego', 'O estágio não é remunerado, então o dinheiro é curto', 'A bolsa de pesquisa ajuda a pagar o transporte, mas atrasa às vezes'] },
  { name: 'Futuro profissional', color: '#9C6ADE', phrases: ['ninguém conversou comigo sobre o que vem depois da graduação'] }
]
const user = id()
const sources = [...Object.entries(T), ...corpus().map((d) => [d.name, d.text])].map(([name, text]) => ({ guid: id(), name, text, selections: [] }))
const mk = (c) => { const guid = id()
  for (const p of c.phrases ?? []) { const s = sources.find((x) => x.text.includes(p)); if (!s) throw new Error(p); const st = s.text.indexOf(p)
    s.selections.push({ guid: id(), startPosition: st, endPosition: st + p.length, creatingUser: user, creationDateTime: WHEN, modifyingUser: '', codings: [{ guid: id(), codeGuid: guid, creatingUser: user, creationDateTime: WHEN }] }) }
  return { guid, name: c.name, isCodable: true, color: c.color, description: '', children: (c.children ?? []).map(mk) } }
const codes = CODES.map(mk)
const ano = { guid: id(), name: 'Ano', type: 'text' }
const tag = (value, names) => ({ guid: id(), name: value, value, categoryGuid: ano.guid, memberCodeGuids: [], memberSurveyRespondents: [], memberSourceGuids: sources.filter((s) => names.includes(s.name)).map((s) => s.guid) })
const project = { name: 'Vida universitária', origin: 'labiia_quali', description: 'Entrevistas inventadas.', creatingUserGUID: user, creationDateTime: WHEN, modifyingUserGUID: '', modifiedDateTime: WHEN,
  users: [{ guid: user, name: 'Pesquisadora' }], codes,
  sources: sources.map(({ guid, name, selections }) => ({ guid, name, plainTextPath: `internal://${guid}.txt`, creatingUser: user, creationDateTime: WHEN, modifyingUser: '', selections })),
  folders: [], sourceFolder: {}, quotes: [], notes: [], savedAnalyses: [], tagCategories: [ano], sets: [tag('Primeiro ano', ['Entrevista 1 - Ana.txt']), tag('Segundo e terceiro anos', ['Entrevista 2 - Bruno.txt', 'Entrevista 3 - Carla.txt']), tag('Quarto ano', ['Entrevista 4 - Diego.txt'])], savedQueries: [], memos: [] }

return { project, sourceContents: Object.fromEntries(sources.map((s) => [s.guid, s.text])) }
}

