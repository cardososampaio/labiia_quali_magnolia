/**
 * The project the manual's pictures show, in each of its languages: made-up interviews about university
 * life, coded, plus the made-up interviews of the Mac check so the lexical
 * analyses have enough text. Nothing in it comes from real research data,
 * so the pictures can be published.
 */
import { corpus } from '../mac-check/corpus.mjs'

function portuguese() {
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
return { T, CODES, project: 'Vida universitária', description: 'Entrevistas inventadas.', user: 'Pesquisadora', year: 'Ano', years: ['Primeiro ano', 'Segundo e terceiro anos', 'Quarto ano'], search: 'escola' }
}

function spanish() {
const T = {
'Entrevista 1 - Ana.txt': `Participante 1 | primer año | tiempo completo

¿Cómo fue el primer semestre?

Pesado. La carga de lectura es mayor de lo que esperaba, sobre todo los textos semanales. También trabajo dos noches por semana, así que casi todos los fines de semana se me van en tareas.

¿A quién acudes cuando se complica?

Mi asesora ha sido muy atenta. Contesta rápido, y las tutorías me ayudaron con las referencias. También cuento con un grupo de estudio de mi primera generación.`,
'Entrevista 2 - Bruno.txt': `Participante 2 | tercer año | medio tiempo

¿Qué cambió desde que entraste?

Pasé a medio tiempo por el empleo. La carga de lectura se volvió manejable, pero extraño el campus. La mayoría de las clases son en línea, lo que se acomoda a mis horarios, aunque a veces me siento solo.

¿Qué apoyo te gustaría tener más?

Orientación profesional. El personal de la biblioteca es excelente y la atención en línea es rápida, pero nadie ha hablado conmigo sobre lo que viene después de la carrera.`,
'Entrevista 3 - Carla.txt': `Participante 3 | segundo año | tiempo completo

¿Cómo es una semana típica?

Clases tres días, prácticas los jueves y el resto es estudiar. Las prácticas no son pagadas, así que el dinero no alcanza y la carga se va acumulando.

¿Qué ayuda?

Los amigos del centro de estudiantes. Cocinamos juntos los domingos y planeamos la semana. Sin ellos creo que habría abandonado en el primer año.`,
'Entrevista 4 - Diego.txt': `Participante 4 | cuarto año | tiempo completo

¿Cómo describirías la carrera hoy?

Más tranquila que al principio. Aprendí a organizar la rutina con una agenda, y eso marcó la diferencia. La tesis todavía me preocupa.

¿Y el apoyo de la universidad?

Los profesores del laboratorio están muy presentes. La beca de investigación ayuda a pagar el transporte, pero a veces se atrasa, y entonces el dinero aprieta.`
}
const CODES = [
  { name: 'Estudios', color: '#E5674B', children: [
    { name: 'Carga de lectura', color: '#EC927D', phrases: ['La carga de lectura es mayor de lo que esperaba, sobre todo los textos semanales', 'La carga de lectura se volvió manejable', 'la carga se va acumulando', 'La tesis todavía me preocupa'] },
    { name: 'Clases en línea', color: '#F0B2A3', phrases: ['La mayoría de las clases son en línea, lo que se acomoda a mis horarios, aunque a veces me siento solo'] },
    { name: 'Organización de la rutina', color: '#F4C9BE', phrases: ['Aprendí a organizar la rutina con una agenda, y eso marcó la diferencia'] } ] },
  { name: 'Apoyo', color: '#5B8DEF', children: [
    { name: 'Profesores y personal', color: '#8FB0F3', phrases: ['Mi asesora ha sido muy atenta', 'El personal de la biblioteca es excelente y la atención en línea es rápida', 'Los profesores del laboratorio están muy presentes', 'las tutorías me ayudaron con las referencias'] },
    { name: 'Amigos y compañeros', color: '#B9CDF7', phrases: ['También cuento con un grupo de estudio de mi primera generación', 'Los amigos del centro de estudiantes', 'Sin ellos creo que habría abandonado en el primer año'] } ] },
  { name: 'Dinero y trabajo', color: '#4CAF8E', phrases: ['También trabajo dos noches por semana', 'Pasé a medio tiempo por el empleo', 'Las prácticas no son pagadas, así que el dinero no alcanza', 'La beca de investigación ayuda a pagar el transporte, pero a veces se atrasa'] },
  { name: 'Futuro profesional', color: '#9C6ADE', phrases: ['nadie ha hablado conmigo sobre lo que viene después de la carrera'] }
]
return { T, CODES, project: 'Vida universitaria', description: 'Entrevistas inventadas.', user: 'Investigadora', year: 'Año', years: ['Primer año', 'Segundo y tercer año', 'Cuarto año'], search: 'escuela' }
}

function english() {
const T = {
'Interview 1 - Ana.txt': `Participant 1 | first year | full-time

How was your first semester?

Busy. The reading load is heavier than I expected, especially the weekly texts. I also work two nights a week, so almost every weekend goes to assignments.

Who do you turn to when things get tight?

My advisor has been very thoughtful. She answers quickly, and the tutoring sessions helped me with the references. I also have a study group from my first class.`,
'Interview 2 - Bruno.txt': `Participant 2 | third year | part-time

What has changed since you started?

I switched to part-time because of my job. The reading load became manageable, but I miss the campus. Most of my classes are online, which fits my schedule, but it gets lonely sometimes.

What support would you like more of?

Career guidance. The library staff are great and the online help is quick, but nobody has talked to me about what comes after graduation.`,
'Interview 3 - Carla.txt': `Participant 3 | second year | full-time

What does a typical week look like?

Classes three days, my internship on Thursdays, and the rest is studying. The internship is unpaid, so money is short and the load keeps piling up.

What helps?

My friends from the student union. We cook together on Sundays and plan the week. Without them I think I would have dropped out in my first year.`,
'Interview 4 - Diego.txt': `Participant 4 | fourth year | full-time

How would you describe the program today?

Calmer than at the beginning. I learned to organize my routine with a planner, and that made a difference. The final thesis still worries me.

And the support from the university?

The professors in the lab are always around. The research grant helps pay for transportation, but it is late sometimes, and then money gets tight.`
}
const CODES = [
  { name: 'Studies', color: '#E5674B', children: [
    { name: 'Reading load', color: '#EC927D', phrases: ['The reading load is heavier than I expected, especially the weekly texts', 'The reading load became manageable', 'the load keeps piling up', 'The final thesis still worries me'] },
    { name: 'Online classes', color: '#F0B2A3', phrases: ['Most of my classes are online, which fits my schedule, but it gets lonely sometimes'] },
    { name: 'Organizing the routine', color: '#F4C9BE', phrases: ['I learned to organize my routine with a planner, and that made a difference'] } ] },
  { name: 'Support', color: '#5B8DEF', children: [
    { name: 'Professors and staff', color: '#8FB0F3', phrases: ['My advisor has been very thoughtful', 'The library staff are great and the online help is quick', 'The professors in the lab are always around', 'the tutoring sessions helped me with the references'] },
    { name: 'Friends and classmates', color: '#B9CDF7', phrases: ['I also have a study group from my first class', 'My friends from the student union', 'Without them I think I would have dropped out in my first year'] } ] },
  { name: 'Money and work', color: '#4CAF8E', phrases: ['I also work two nights a week', 'I switched to part-time because of my job', 'The internship is unpaid, so money is short', 'The research grant helps pay for transportation, but it is late sometimes'] },
  { name: 'Career', color: '#9C6ADE', phrases: ['nobody has talked to me about what comes after graduation'] }
]
return { T, CODES, project: 'University life', description: 'Made-up interviews.', user: 'Researcher', year: 'Year', years: ['First year', 'Second and third years', 'Fourth year'], search: 'school' }
}

const CONTENTS = { pt: portuguese, es: spanish, en: english }

/** The project in one of the manual's languages, and the names in it the
 *  walk through the screens looks for. */
export function fixture(language = 'pt') {
let n = 0
const id = () => `00000000-0000-4000-8000-${(++n).toString(16).toUpperCase().padStart(12, '0')}`
const WHEN = '2026-11-15T10:00:00.000Z'
const { T, CODES, ...words } = CONTENTS[language]()
const names = Object.keys(T)
const user = id()
const sources = [...Object.entries(T), ...corpus(language).map((d) => [d.name, d.text])].map(([name, text]) => ({ guid: id(), name, text, selections: [] }))
const mk = (c) => { const guid = id()
  for (const p of c.phrases ?? []) { const s = sources.find((x) => x.text.includes(p)); if (!s) throw new Error(p); const st = s.text.indexOf(p)
    s.selections.push({ guid: id(), startPosition: st, endPosition: st + p.length, creatingUser: user, creationDateTime: WHEN, modifyingUser: '', codings: [{ guid: id(), codeGuid: guid, creatingUser: user, creationDateTime: WHEN }] }) }
  return { guid, name: c.name, isCodable: true, color: c.color, description: '', children: (c.children ?? []).map(mk) } }
const codes = CODES.map(mk)
const ano = { guid: id(), name: words.year, type: 'text' }
const tag = (value, names) => ({ guid: id(), name: value, value, categoryGuid: ano.guid, memberCodeGuids: [], memberSurveyRespondents: [], memberSourceGuids: sources.filter((s) => names.includes(s.name)).map((s) => s.guid) })
const project = { name: words.project, origin: 'labiia_quali', description: words.description, creatingUserGUID: user, creationDateTime: WHEN, modifyingUserGUID: '', modifiedDateTime: WHEN,
  users: [{ guid: user, name: words.user }], codes,
  sources: sources.map(({ guid, name, selections }) => ({ guid, name, plainTextPath: `internal://${guid}.txt`, creatingUser: user, creationDateTime: WHEN, modifyingUser: '', selections })),
  folders: [], sourceFolder: {}, quotes: [], notes: [], savedAnalyses: [], tagCategories: [ano], sets: [tag(words.years[0], [names[0]]), tag(words.years[1], [names[1], names[2]]), tag(words.years[2], [names[3]])], savedQueries: [], memos: [] }

return {
  data: { project, sourceContents: Object.fromEntries(sources.map((s) => [s.guid, s.text])) },
  names: { project: words.project, user: words.user, firstInterview: names[0], firstCode: CODES[0].children[0].name, search: words.search }
}
}

