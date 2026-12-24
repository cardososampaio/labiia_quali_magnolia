/**
 * The spreadsheet the manual's pictures import, in each of its languages:
 * made-up answers, so the pictures can be published.
 */
const SHEETS = {
  pt: {
    file: 'Consulta aos estudantes.csv',
    separator: ';',
    header: ['ID', 'Data', 'Cidade', 'Nota de ingresso', 'Pensou em trancar?', 'O que mais ajuda você a continuar?'],
    yes: 'Sim', no: 'Não', cities: ['Curitiba', 'São Paulo', 'Belém'],
    answers: [
      'O grupo de estudos. Quando alguém falta, os outros mandam as anotações.', 'A bolsa. Sem ela eu teria que trabalhar o dia inteiro.',
      'Minha família, que cuida do meu filho nos dias de prova.', 'Os professores que respondem fora do horário de aula.',
      'O restaurante universitário, porque a comida pesa no orçamento.', 'Ter um lugar quieto para estudar na biblioteca.',
      'As amizades que fiz no primeiro semestre.', 'O transporte de graça até o campus.',
      'Saber que o diploma vai abrir portas no trabalho.', 'A coordenação, que me ajudou a refazer a matrícula.',
      'As monitorias de cálculo, que salvaram meu semestre.', ''
    ]
  },
  es: {
    file: 'Consulta a estudiantes.csv',
    separator: ';',
    header: ['ID', 'Fecha', 'Ciudad', 'Nota de ingreso', '¿Pensaste en dejar la carrera?', '¿Qué es lo que más te ayuda a seguir?'],
    yes: 'Sí', no: 'No', cities: ['Bogotá', 'Ciudad de México', 'Córdoba'],
    answers: [
      'El grupo de estudio. Cuando alguien falta, los demás le pasan los apuntes.', 'La beca. Sin ella tendría que trabajar todo el día.',
      'Mi familia, que cuida a mi hijo los días de examen.', 'Los profesores que contestan fuera del horario de clase.',
      'El comedor universitario, porque la comida pesa en el presupuesto.', 'Tener un lugar tranquilo para estudiar en la biblioteca.',
      'Las amistades que hice en el primer semestre.', 'El transporte gratis hasta el campus.',
      'Saber que el título me va a abrir puertas en el trabajo.', 'La coordinación, que me ayudó a rehacer la inscripción.',
      'Las tutorías de cálculo, que me salvaron el semestre.', ''
    ]
  },
  en: {
    file: 'Student check-in.csv',
    separator: ',',
    header: ['ID', 'Date', 'City', 'Entry score', 'Thought about dropping out?', 'What helps you most to keep going?'],
    yes: 'Yes', no: 'No', cities: ['Chicago', 'New York', 'Houston'],
    answers: [
      'My study group. When someone misses class, the others share their notes.', 'The scholarship. Without it I would have to work all day.',
      'My family, who look after my son on exam days.', 'Professors who answer outside class hours.',
      'The campus cafeteria, because food takes up a lot of my budget.', 'Having a quiet place to study in the library.',
      'The friends I made in my first semester.', 'Free transportation to campus.',
      'Knowing the degree will open doors at work.', 'The program office, which helped me fix my enrollment.',
      'The calculus tutoring, which saved my semester.', ''
    ]
  }
}

export function sheet(language) {
  const s = SHEETS[language]
  const cell = (v) => (/["\n\r]/.test(v) || v.includes(s.separator) ? `"${v.replace(/"/g, '""')}"` : v)
  const rows = s.answers.map((answer, i) => {
    const [day, month] = [String(3 + i * 2).padStart(2, '0'), i % 2 ? '10' : '09']
    const score = (6.1 + ((i * 7) % 11) * 0.3).toFixed(1)
    return [
      `E${String(i + 1).padStart(3, '0')}`,
      language === 'en' ? `${month}/${day}/2026` : `${day}/${month}/2026`,
      s.cities[i % s.cities.length],
      language === 'en' ? score : score.replace('.', ','),
      i % 4 === 1 ? s.yes : s.no,
      answer
    ]
  })
  return { file: s.file, text: '\uFEFF' + [s.header, ...rows].map((r) => r.map(cell).join(s.separator)).join('\r\n') + '\r\n' }
}
