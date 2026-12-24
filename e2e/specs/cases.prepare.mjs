// The transcripts of cases.js, written next to the project: a focus group of
// six participants and a moderator, with speeches of more than one
// paragraph; an interview with one of them; and a conversation of 2 thousand
// turns, for the time it takes.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const PEOPLE = ['Ana', 'Bruno', 'Célia', 'Davi', 'Eva', 'Fábio']
const SAID = [
  'O posto fecha cedo e quem trabalha não consegue consulta.', 'A fila começa de madrugada, mesmo com chuva.', 'A enfermeira me explicou o remédio com calma.',
  'Falta médico quase toda semana no nosso bairro.', 'Marcar pelo telefone nunca funcionou para mim 😀.', 'Depois da reforma, a espera diminuiu bastante.'
]

export default function prepare(project) {
  const at = (name) => join(dirname(project), name)
  const group = ['Moderadora: Boa tarde. Como é o atendimento no posto?']
  for (let round = 0; round < 3; round++) {
    PEOPLE.forEach((p, i) => {
      group.push(`${p}: ${SAID[(i + round) % SAID.length]}`)
      if (i === 1) group.push('E no inverno é pior, porque não há cobertura.')
      if (i === 3) group.push('Moderadora: Alguém pensa diferente?')
    })
  }
  writeFileSync(at('Grupo focal.txt'), group.join('\r\n\r\n') + '\r\n', 'utf8')
  writeFileSync(at('Entrevista com Ana.txt'), [
    '[00:00:02] Entrevistadora: O que mudou desde o grupo?', '[00:00:09] ANA: O posto agora abre aos sábados.', '[00:00:21] Entrevistadora: E a fila?', '[00:00:24] ANA: Continua, mas anda mais rápido no posto.'
  ].join('\n'), 'utf8')
  writeFileSync(at('Conversa longa.txt'), Array.from({ length: 2000 }, (_, i) => `P${(i % 8) + 1}: ${SAID[i % SAID.length]} Fala de número ${i + 1}.`).join('\n'), 'utf8')
}
