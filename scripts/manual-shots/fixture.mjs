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

/** A made-up focus group, one for each language. It is not part of the
 *  project: the walk imports it on screen, so the speakers' dialog opens as it
 *  does for a researcher. `values` are the participants' gender, and `codings`
 *  pairs a code of the project with what a participant says. */
const GROUPS = {
  pt: {
    name: 'Grupo focal - permanência.txt',
    text: `Moderadora: Boa tarde. O que mais pesa na rotina de vocês neste semestre?

Júlia: Para mim são as leituras. Chego do estágio cansada e ainda tem texto para o dia seguinte.

Marcos: Para mim é o dinheiro. Peguei mais turnos no trabalho e sobra pouco tempo para estudar.

Renata: Os dois pesam. O que me segura é o grupo de estudos, a gente divide os textos.

Tiago: Eu sinto falta de orientação. Quando procuro os professores, eles ajudam, mas demoro a procurar.

Moderadora: E quando aperta, a quem vocês recorrem?

Júlia: Às minhas colegas de turma. A gente estuda junto na biblioteca antes das provas.

Marcos: A bolsa ajudaria, mas o edital saiu tarde e perdi o prazo.

Renata: Eu falo com a orientadora. Ela responde rápido e me ajuda a escolher o que priorizar.

Tiago: Os monitores de estatística salvaram a minha nota no semestre passado.

Moderadora: O que a universidade poderia fazer de diferente?

Júlia: Publicar o calendário das provas mais cedo, para dar tempo de se organizar.

Marcos: Abrir o restaurante universitário à noite, porque quem trabalha janta mal.

Renata: Ter salas de estudo abertas no fim de semana.

Tiago: Explicar melhor os programas de apoio logo no primeiro ano.

Moderadora: Muito obrigada pela conversa.`,
    attribute: 'Gênero',
    values: { Júlia: 'F', Renata: 'F', Marcos: 'M', Tiago: 'M' },
    codings: [
      ['Carga de leitura', 'ainda tem texto para o dia seguinte'],
      ['Dinheiro e trabalho', 'Peguei mais turnos no trabalho'],
      ['Amigos e colegas', 'O que me segura é o grupo de estudos'],
      ['Professores e equipe', 'eles ajudam'],
      ['Amigos e colegas', 'Às minhas colegas de turma'],
      ['Dinheiro e trabalho', 'o edital saiu tarde e perdi o prazo'],
      ['Professores e equipe', 'Ela responde rápido e me ajuda a escolher o que priorizar'],
      ['Professores e equipe', 'Os monitores de estatística salvaram a minha nota']
    ]
  },
  es: {
    name: 'Grupo focal - permanencia.txt',
    text: `Moderadora: Buenas tardes. ¿Qué es lo que más pesa en su rutina este semestre?

Julia: Para mí son las lecturas. Llego cansada de las prácticas y todavía hay textos para el día siguiente.

Marcos: Para mí es el dinero. Tomé más turnos en el trabajo y queda poco tiempo para estudiar.

Renata: Las dos cosas pesan. Lo que me sostiene es el grupo de estudio, nos repartimos los textos.

Tomás: Yo echo de menos orientación. Cuando busco a los profesores, ayudan, pero tardo en buscarlos.

Moderadora: Y cuando se complica, ¿a quién acuden?

Julia: A mis compañeras de clase. Estudiamos juntas en la biblioteca antes de los exámenes.

Marcos: La beca ayudaría, pero la convocatoria salió tarde y se me pasó el plazo.

Renata: Yo hablo con mi asesora. Contesta rápido y me ayuda a decidir qué va primero.

Tomás: Los tutores de estadística me salvaron la nota el semestre pasado.

Moderadora: ¿Qué podría hacer la universidad de otra manera?

Julia: Publicar antes el calendario de exámenes, para poder organizarse.

Marcos: Abrir el comedor por la noche, porque quien trabaja cena mal.

Renata: Tener salas de estudio abiertas el fin de semana.

Tomás: Explicar mejor los programas de apoyo desde el primer año.

Moderadora: Muchas gracias por la conversación.`,
    attribute: 'Género',
    values: { Julia: 'F', Renata: 'F', Marcos: 'M', 'Tomás': 'M' },
    codings: [
      ['Carga de lectura', 'todavía hay textos para el día siguiente'],
      ['Dinero y trabajo', 'Tomé más turnos en el trabajo'],
      ['Amigos y compañeros', 'Lo que me sostiene es el grupo de estudio'],
      ['Profesores y personal', 'Cuando busco a los profesores, ayudan'],
      ['Amigos y compañeros', 'A mis compañeras de clase'],
      ['Dinero y trabajo', 'la convocatoria salió tarde y se me pasó el plazo'],
      ['Profesores y personal', 'Contesta rápido y me ayuda a decidir qué va primero'],
      ['Profesores y personal', 'Los tutores de estadística me salvaron la nota']
    ]
  },
  en: {
    name: 'Focus group - staying on.txt',
    text: `Moderator: Good afternoon. What weighs most on your routine this semester?

Julia: For me it is the reading. I get back from my internship tired and there are still texts for the next day.

Mark: For me it is money. I took more shifts at work and there is little time left to study.

Renee: Both weigh on me. What keeps me going is the study group, we split the texts.

Tom: I miss having guidance. When I go to the professors, they help, but it takes me a while to go.

Moderator: And when things get tight, who do you turn to?

Julia: My classmates. We study together in the library before exams.

Mark: The scholarship would help, but the call came out late and I missed the deadline.

Renee: I talk to my advisor. She answers quickly and helps me decide what comes first.

Tom: The statistics tutors saved my grade last semester.

Moderator: What could the university do differently?

Julia: Publish the exam calendar earlier, so there is time to get organized.

Mark: Open the cafeteria in the evening, because people who work eat badly.

Renee: Keep study rooms open on weekends.

Tom: Explain the support programs better in the first year.

Moderator: Thank you all for the conversation.`,
    attribute: 'Gender',
    values: { Julia: 'F', Renee: 'F', Mark: 'M', Tom: 'M' },
    codings: [
      ['Reading load', 'there are still texts for the next day'],
      ['Money and work', 'I took more shifts at work'],
      ['Friends and classmates', 'What keeps me going is the study group'],
      ['Professors and staff', 'When I go to the professors, they help'],
      ['Friends and classmates', 'My classmates'],
      ['Money and work', 'the call came out late and I missed the deadline'],
      ['Professors and staff', 'She answers quickly and helps me decide what comes first'],
      ['Professors and staff', 'The statistics tutors saved my grade']
    ]
  }
}

/** What the walk makes up for the screens of the code tools and of the
 *  records, in each language. `split` names two subcodes of the code with the
 *  money and work passages; `relations` are comments and a type of the
 *  researcher's own; `rows` are the records about each interview, in order,
 *  one value for each field (null: not stated; '': left empty). `team` has the
 *  second coder, the words looked up in the similar terms, the label of the
 *  restore point and the terms to mask, all found in the interviews. */
const TOOLS = {
  pt: {
    dictionary: [{ name: 'Dinheiro e trabalho', terms: 'dinheiro\nbolsa*\ntrabalh*; emprego\nestágio' }, { name: 'Apoio', terms: 'orientadora\nprofessor*\ngrupo de estudos; amigos\nbiblioteca' }],
    team: { coder: 'Marina', about: 'Segunda codificadora da equipe.', similar: 'turma, trabalho', restoreLabel: 'Antes de revisar os códigos',
      masked: [['biblioteca', '[lugar]'], ['centro acadêmico', '[entidade]'], ['laboratório', '[lugar]']] },
    split: { names: ['Jornada de trabalho', 'Bolsa e renda'], why: 'Falta de tempo e falta de dinheiro pedem respostas diferentes.' },
    relations: { comment: 'Quem aumentou as horas de trabalho conta que a leitura ficou para a noite.', custom: 'dificulta' },
    record: { type: 'Dificuldade relatada', description: 'Uma ficha para cada dificuldade que alguém conta.',
      fields: ['O que acontece', 'Área', 'Desde quando', 'O que fez'], options: ['Trabalho', 'Dinheiro', 'Transporte'],
      rows: [
        ['Trabalha duas noites por semana, além das aulas.', 'Trabalho', null, 'Divide as leituras com o grupo de estudos.'],
        ['Precisou passar para meio período por causa do emprego.', 'Trabalho', 'Este ano', 'Reorganizou as disciplinas.'],
        ['O estágio não é remunerado e o dinheiro é curto.', 'Dinheiro', 'Começo do estágio', ''],
        ['A bolsa paga o transporte, mas às vezes atrasa.', 'Transporte', '', null]
      ] }
  },
  es: {
    dictionary: [{ name: 'Dinero y trabajo', terms: 'dinero\nbeca*\ntrabaj*; empleo\nprácticas' }, { name: 'Apoyo', terms: 'asesora\nprofesor*\ngrupo de estudio; amigos\nbiblioteca' }],
    team: { coder: 'Marina', about: 'Segunda codificadora del equipo.', similar: 'grupo, trabajo', restoreLabel: 'Antes de revisar los códigos',
      masked: [['biblioteca', '[lugar]'], ['centro de estudiantes', '[entidad]'], ['laboratorio', '[lugar]']] },
    split: { names: ['Jornada laboral', 'Beca e ingresos'], why: 'La falta de tiempo y la falta de dinero piden respuestas distintas.' },
    relations: { comment: 'Quien aumentó sus horas de trabajo cuenta que la lectura quedó para la noche.', custom: 'dificulta' },
    record: { type: 'Dificultad relatada', description: 'Una ficha por cada dificultad que alguien cuenta.',
      fields: ['Qué pasa', 'Área', 'Desde cuándo', 'Qué hizo'], options: ['Trabajo', 'Dinero', 'Transporte'],
      rows: [
        ['Trabaja dos noches por semana, además de las clases.', 'Trabajo', null, 'Reparte las lecturas con su grupo de estudio.'],
        ['Tuvo que pasar a medio tiempo por el empleo.', 'Trabajo', 'Este año', 'Reorganizó sus materias.'],
        ['Las prácticas no son pagadas y el dinero no alcanza.', 'Dinero', 'Inicio de las prácticas', ''],
        ['La beca paga el transporte, pero a veces se atrasa.', 'Transporte', '', null]
      ] }
  },
  en: {
    dictionary: [{ name: 'Money and work', terms: 'money\ngrant*\nwork*; job\ninternship' }, { name: 'Support', terms: 'advisor\nprofessor*\nstudy group; friends\nlibrary' }],
    team: { coder: 'Marina', about: 'Second coder of the team.', similar: 'class, work', restoreLabel: 'Before revising the codes',
      masked: [['library', '[place]'], ['student union', '[organisation]'], ['lab', '[place]']] },
    split: { names: ['Working hours', 'Grants and income'], why: 'Lack of time and lack of money call for different answers.' },
    relations: { comment: 'Those who took on more work say the reading was left for the night.', custom: 'gets in the way of' },
    record: { type: 'Reported difficulty', description: 'One record for each difficulty someone describes.',
      fields: ['What happens', 'Area', 'Since when', 'What they did'], options: ['Work', 'Money', 'Transportation'],
      rows: [
        ['Works two nights a week on top of classes.', 'Work', null, 'Splits the readings with a study group.'],
        ['Had to switch to part-time because of a job.', 'Work', 'This year', 'Rearranged their courses.'],
        ['The internship is unpaid and money is short.', 'Money', 'Start of the internship', ''],
        ['The grant pays for transportation, but is sometimes late.', 'Transportation', '', null]
      ] }
  }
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
  names: { project: words.project, user: words.user, firstInterview: names[0], firstCode: CODES[0].children[0].name, search: words.search, group: GROUPS[language], tools: TOOLS[language] }
}
}

