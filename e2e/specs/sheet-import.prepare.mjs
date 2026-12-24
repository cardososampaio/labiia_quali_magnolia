// The spreadsheet of sheet-import.js, written next to the project: separated
// by ";", with accents, days before months, decimal commas, a repeated row
// and a row with no text.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ROWS = [
  ['id', 'nome', 'resposta', 'cidade', 'data', 'nota', 'ativo', 'rascunho'],
  ['1', 'João Araújo', 'A fila é longa; mas o atendimento, às vezes, compensa a espera.', 'São Paulo', '25/03/2025', '7,5', 'sim', 'a'],
  ['2', 'Conceição Lima', 'Não consegui marcar consulta pelo telefone nenhuma vez este mês.', 'Brasília', '02/04/2025', '8,0', 'não', 'b'],
  ['3', 'Zoë Simões', 'O posto mudou de endereço e ninguém avisou os moradores antigos.', 'Belém', '13/04/2025', '6,25', 'sim', 'c'],
  ['4', 'Antônio Gonçalves', 'A enfermeira explicou tudo com muita calma e paciência comigo.', 'São Paulo', '14/05/2025', '9,5', 'sim', 'd'],
  ['5', 'Íris Melo', 'Falta remédio na farmácia quase todas as semanas por aqui.', 'Brasília', '30/05/2025', '4,0', 'não', 'e'],
  ['6', 'Raí Souza', 'O horário estendido ajudou muito quem trabalha o dia inteiro.', 'Belém', '01/06/2025', '10', 'sim', 'f'],
  ['7', 'Luísa Prado', '', 'São Paulo', '07/06/2025', '5,5', 'não', 'g'],
  ['8', 'Márcio Nunes', 'Esperei três horas e fui embora sem ser atendido por ninguém.', 'Brasília', '18/06/2025', '3,0', 'não', 'h'],
  ['9', 'Bárbara Dias', 'Gostei do acolhimento, a recepção melhorou bastante este ano.', 'Belém', '21/07/2025', '8,75', 'sim', 'i'],
  ['10', 'Otávio Reis', 'A vacinação foi rápida e bem organizada pela equipe toda.', 'São Paulo', '29/07/2025', '9,0', 'sim', 'j'],
  ['3', 'Zoë Simões', 'O posto mudou de endereço e ninguém avisou os moradores antigos.', 'Belém', '13/04/2025', '6,25', 'sim', 'c'],
  ['11', 'João Araújo', 'Segunda visita: a sala de espera continua sem ventilação alguma.', 'Brasília', '30/08/2025', '2,5', 'não', 'k']
]

export default function prepare(project) {
  const cell = (c) => (/[;"\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)
  writeFileSync(join(dirname(project), 'respostas da população.csv'), ROWS.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n', 'utf8')
}
