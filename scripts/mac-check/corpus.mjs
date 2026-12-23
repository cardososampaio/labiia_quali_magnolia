/**
 * A made-up Portuguese corpus for checking the lexical analyses on every
 * system the program is built for: twelve short interviews about three
 * themes (school, health care, the city), with accents, cedillas and
 * plurals, so text encoding and lemmatisation are exercised too.
 *
 * The texts come from a fixed seed, so every machine gets exactly the same
 * corpus and the results of two systems can be compared word for word.
 * Written here, not downloaded, so the check needs no outside files.
 *
 * There are a Latin American Spanish corpus (language 'es') and an English
 * one ('en') too, built the same way, for checking the analyses in Spanish
 * and for the pictures of the manual in each language.
 */

/** Small deterministic generator (mulberry32). */
function random(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const THEMES = {
  escola: {
    subjects: ['A professora', 'O diretor da escola', 'A coordenação pedagógica', 'Os alunos do ensino médio', 'A merendeira', 'As famílias dos estudantes'],
    verbs: ['organizou', 'discutiu', 'criticou', 'defendeu', 'avaliou', 'acompanhou'],
    objects: ['o currículo da escola', 'as aulas de matemática', 'a merenda escolar', 'o reforço de leitura', 'as provas bimestrais', 'a formação dos professores', 'a biblioteca da escola', 'o projeto de redação'],
    tails: ['durante o semestre letivo', 'com muita dedicação', 'apesar da falta de recursos', 'nas reuniões de pais', 'junto com a secretaria de educação', 'para melhorar a aprendizagem']
  },
  saude: {
    subjects: ['A enfermeira', 'O médico da família', 'Os agentes comunitários de saúde', 'A equipe do posto', 'As gestantes do bairro', 'O farmacêutico'],
    verbs: ['atendeu', 'orientou', 'registrou', 'encaminhou', 'acompanhou', 'reclamou de'],
    objects: ['as consultas de pré-natal', 'a fila de espera do posto', 'a vacinação das crianças', 'os remédios da farmácia popular', 'o atendimento de urgência', 'as visitas domiciliares', 'os exames de sangue', 'a saúde mental dos pacientes'],
    tails: ['na unidade básica de saúde', 'com atenção e cuidado', 'mesmo sem médicos suficientes', 'ao longo da campanha', 'junto ao sistema único de saúde', 'para evitar internações']
  },
  cidade: {
    subjects: ['O prefeito', 'Os moradores da periferia', 'A associação de bairro', 'Os motoristas de ônibus', 'As comerciantes do centro', 'O conselho municipal'],
    verbs: ['debateu', 'cobrou', 'aprovou', 'denunciou', 'planejou', 'questionou'],
    objects: ['o transporte público', 'as ciclovias da avenida', 'a coleta de lixo', 'a iluminação das praças', 'os alagamentos no verão', 'o preço das passagens', 'as obras de saneamento', 'a segurança nas ruas'],
    tails: ['na audiência pública', 'com bastante preocupação', 'depois das chuvas fortes', 'em frente à câmara de vereadores', 'junto com os vizinhos', 'para melhorar a mobilidade urbana']
  }
}

const THEMES_ES = {
  escuela: {
    subjects: ['La maestra', 'El director de la escuela', 'La coordinación pedagógica', 'Los alumnos de secundaria', 'La cocinera', 'Las familias de los estudiantes'],
    verbs: ['organizó', 'discutió', 'criticó', 'defendió', 'evaluó', 'acompañó'],
    objects: ['el currículo de la escuela', 'las clases de matemáticas', 'el almuerzo escolar', 'el refuerzo de lectura', 'los exámenes bimestrales', 'la formación de los maestros', 'la biblioteca de la escuela', 'el proyecto de redacción'],
    tails: ['durante el semestre', 'con mucha dedicación', 'a pesar de la falta de recursos', 'en las reuniones de padres', 'junto con la secretaría de educación', 'para mejorar el aprendizaje']
  },
  salud: {
    subjects: ['La enfermera', 'El médico de familia', 'Las promotoras de salud', 'El equipo de la clínica', 'Las embarazadas del barrio', 'El farmacéutico'],
    verbs: ['atendió', 'orientó', 'registró', 'derivó', 'acompañó', 'se quejó de'],
    objects: ['las consultas prenatales', 'la fila de espera de la clínica', 'la vacunación de los niños', 'los medicamentos de la farmacia', 'la atención de urgencia', 'las visitas domiciliarias', 'los análisis de sangre', 'la salud mental de los pacientes'],
    tails: ['en el centro de salud', 'con atención y cuidado', 'aunque faltaban médicos', 'a lo largo de la campaña', 'junto al hospital público', 'para evitar hospitalizaciones']
  },
  ciudad: {
    subjects: ['El alcalde', 'Los vecinos de la periferia', 'La asociación de vecinos', 'Los choferes de autobús', 'Las comerciantes del centro', 'El concejo municipal'],
    verbs: ['debatió', 'exigió', 'aprobó', 'denunció', 'planificó', 'cuestionó'],
    objects: ['el transporte público', 'las ciclovías de la avenida', 'la recolección de basura', 'la iluminación de las plazas', 'las inundaciones del verano', 'el precio del pasaje', 'las obras de saneamiento', 'la seguridad en las calles'],
    tails: ['en la audiencia pública', 'con bastante preocupación', 'después de las lluvias fuertes', 'frente a la municipalidad', 'junto con los vecinos', 'para mejorar la movilidad urbana']
  }
}

const THEMES_EN = {
  school: {
    subjects: ['The teacher', 'The principal', 'The guidance counselor', 'The high school students', 'The school cook', 'The families'],
    verbs: ['organized', 'discussed', 'criticized', 'defended', 'reviewed', 'followed'],
    objects: ['the school curriculum', 'the math classes', 'the school lunches', 'the reading support', 'the term exams', 'the teacher training', 'the school library', 'the writing project'],
    tails: ['during the semester', 'with great dedication', 'despite the lack of resources', 'at the parent meetings', 'together with the school district', 'to improve learning']
  },
  health: {
    subjects: ['The nurse', 'The family doctor', 'The community health workers', 'The clinic staff', 'The pregnant women in the neighborhood', 'The pharmacist'],
    verbs: ['handled', 'explained', 'recorded', 'followed', 'questioned', 'complained about'],
    objects: ['the prenatal visits', 'the waiting line at the clinic', 'the vaccination of the children', 'the medicines at the pharmacy', 'the emergency care', 'the home visits', 'the blood tests', 'the mental health of the patients'],
    tails: ['at the health center', 'with care and attention', 'even without enough doctors', 'throughout the campaign', 'together with the public hospital', 'to prevent hospital stays']
  },
  city: {
    subjects: ['The mayor', 'The residents of the outskirts', 'The neighborhood association', 'The bus drivers', 'The downtown shopkeepers', 'The city council'],
    verbs: ['debated', 'demanded', 'approved', 'reported', 'planned', 'questioned'],
    objects: ['the public transit', 'the bike lanes on the avenue', 'the garbage collection', 'the lighting in the squares', 'the summer floods', 'the bus fares', 'the sewer works', 'the safety of the streets'],
    tails: ['at the public hearing', 'with real concern', 'after the heavy rains', 'in front of city hall', 'together with the neighbors', 'to improve urban mobility']
  }
}

const OPENINGS_EN = ['In my opinion,', 'I think that', 'I remember that', 'Everyone knows that', 'Last year,', 'Honestly,']

const OPENINGS_ES = ['En mi opinión,', 'Yo creo que', 'Me acuerdo de que', 'Todos saben que', 'El año pasado,', 'Sinceramente,']

const OPENINGS = ['Na minha opinião,', 'Eu acho que', 'Lembro que', 'Todo mundo sabe que', 'No ano passado,', 'Sinceramente,']

const LANGUAGES = {
  pt: { themes: THEMES, openings: OPENINGS, interview: 'Entrevista', theme: 'tema' },
  es: { themes: THEMES_ES, openings: OPENINGS_ES, interview: 'Entrevista', theme: 'tema' },
  en: { themes: THEMES_EN, openings: OPENINGS_EN, interview: 'Interview', theme: 'theme' }
}

function sentence(theme, next, words) {
  const pick = (list) => list[Math.floor(next() * list.length)]
  const t = words.themes[theme]
  const opening = next() < 0.4 ? pick(words.openings) + ' ' : ''
  const subject = pick(t.subjects)
  const s = `${opening}${opening ? subject.charAt(0).toLowerCase() + subject.slice(1) : subject} ${pick(t.verbs)} ${pick(t.objects)} ${pick(t.tails)}.`
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** The twelve interviews: four per theme, each with a little of another theme. */
export function corpus(language = 'pt') {
  const words = LANGUAGES[language] ?? LANGUAGES.pt
  const next = random(20260512)
  const themes = Object.keys(words.themes)
  const docs = []
  for (let i = 0; i < 12; i++) {
    const main = themes[i % 3]
    const other = themes[(i + 1) % 3]
    const paragraphs = []
    for (let p = 0; p < 6; p++) {
      const sentences = []
      for (let s = 0; s < 8; s++) sentences.push(sentence(next() < 0.85 ? main : other, next, words))
      paragraphs.push(sentences.join(' '))
    }
    const name = `${words.interview} ${String(i + 1).padStart(2, '0')}.txt`
    docs.push({ name, theme: main, text: `${words.interview} ${i + 1} | ${words.theme}: ${main}\n\n${paragraphs.join('\n\n')}\n` })
  }
  return docs
}

// `node scripts/mac-check/corpus.mjs <folder> [pt|es|en]` writes the interviews as .txt files.
if (process.argv[1] && (await import('node:url')).pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { mkdirSync, writeFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const dir = process.argv[2]
  if (!dir) {
    console.error('usage: corpus.mjs <folder> [pt|es|en]')
    process.exit(2)
  }
  mkdirSync(dir, { recursive: true })
  for (const d of corpus(process.argv[3])) writeFileSync(join(dir, d.name), d.text, 'utf8')
  console.log(`${corpus(process.argv[3]).length} interviews written to ${dir}`)
}
