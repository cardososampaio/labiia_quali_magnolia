/**
 * The recording the manual's pictures transcribe, in each of its languages:
 * a silent sound file and a made-up conversation, so the pictures can be
 * published and no speech model has to be on the computer that takes them.
 * The video (interview.mp4) is a drawn scene, for the same reason.
 */
const CONVERSATIONS = {
  pt: {
    file: 'Entrevista Teresa.wav', names: ['Entrevistadora', 'Teresa'],
    lines: [
      [0, 'Obrigada por conversar comigo. Para começar, como foi o seu primeiro semestre na universidade?'],
      [1, 'Foi difícil. Eu trabalhava de manhã e chegava na aula já cansada, sem ter lido o texto.'],
      [1, 'Mas a turma ajudou muito. A gente dividia os resumos e estudava junto na biblioteca.'],
      [0, 'E em algum momento você pensou em desistir?'],
      [1, 'Pensei, no fim do segundo mês. O que me segurou foi a bolsa, que saiu bem naquela semana.'],
      [0, 'O que mudou depois que a bolsa saiu?'],
      [1, 'Eu pude largar um dos empregos. Passei a ter duas tardes livres, e isso fez toda a diferença.'],
      [1, 'Também comecei a frequentar a monitoria, que antes eu nem sabia que existia.']
    ]
  },
  es: {
    file: 'Entrevista Teresa.wav', names: ['Entrevistadora', 'Teresa'],
    lines: [
      [0, 'Gracias por conversar conmigo. Para empezar, ¿cómo fue tu primer semestre en la universidad?'],
      [1, 'Fue difícil. Trabajaba en la mañana y llegaba a clase cansada, sin haber leído el texto.'],
      [1, 'Pero el grupo ayudó mucho. Nos repartíamos los resúmenes y estudiábamos juntos en la biblioteca.'],
      [0, '¿Y en algún momento pensaste en dejar la carrera?'],
      [1, 'Sí, al final del segundo mes. Lo que me sostuvo fue la beca, que salió justo esa semana.'],
      [0, '¿Qué cambió después de la beca?'],
      [1, 'Pude dejar uno de los trabajos. Empecé a tener dos tardes libres, y eso hizo toda la diferencia.'],
      [1, 'También empecé a ir a las tutorías, que antes ni sabía que existían.']
    ]
  },
  en: {
    file: 'Interview Teresa.wav', names: ['Interviewer', 'Teresa'],
    lines: [
      [0, 'Thank you for talking to me. To begin with, how was your first semester at university?'],
      [1, 'It was hard. I worked in the mornings and got to class already tired, without having read the text.'],
      [1, 'But the class helped a lot. We shared our summaries and studied together in the library.'],
      [0, 'And did you think about dropping out at any point?'],
      [1, 'I did, at the end of the second month. What kept me going was the scholarship, which came that same week.'],
      [0, 'What changed after the scholarship came?'],
      [1, 'I could leave one of my jobs. I began to have two free afternoons, and that made all the difference.'],
      [1, 'I also started going to the tutoring sessions, which I had no idea existed.']
    ]
  }
}

const MINUTES = 48
const RATE = 8000

/** The sound file, and what the speech models would have answered about it. */
export function recording(language) {
  const { file, names, lines } = CONVERSATIONS[language]
  const samples = MINUTES * 60 * RATE
  const header = Buffer.alloc(44)
  header.write('RIFF', 0); header.writeUInt32LE(36 + samples, 4); header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22)
  header.writeUInt32LE(RATE, 24); header.writeUInt32LE(RATE, 28); header.writeUInt16LE(1, 32); header.writeUInt16LE(8, 34)
  header.write('data', 36); header.writeUInt32LE(samples, 40)
  let at = 2
  const blocks = []
  const turns = []
  for (const [speaker, text] of lines) {
    const start = at
    const words = text.split(' ').map((word) => { const w = { text: word, start: at, end: at + 0.3 }; at += 0.38; return w })
    blocks.push({ start, end: at, words })
    turns.push({ speaker, start, end: at })
    at += 0.9
  }
  return {
    file,
    video: file.replace('.wav', '.mp4'),
    // Silence in 8 bits is the middle value.
    sound: Buffer.concat([header, Buffer.alloc(samples, 128)]),
    speech: { names, result: { blocks, turns, duration: MINUTES * 60, speech: at, seconds: 540 } }
  }
}
