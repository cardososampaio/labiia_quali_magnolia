// large-sheet.js times a spreadsheet, not the large project: the small sample
// project takes its place, with a spreadsheet of 25,000 rows written next to
// it (one text and five attributes, the same every time).
import { copyFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROWS = 25000
const WORDS = 'the queue at health centre was long but staff kind appointment telephone address nurse explained calmly medicine pharmacy week hours waiting room vaccine reception doctor visit family answer question'.split(' ')
const CITIES = ['Recife', 'São Paulo', 'Belém', 'Brasília', 'Curitiba', 'Manaus', 'Natal', 'Goiânia']
const PROFILES = ['patient', 'relative', 'worker', 'volunteer']

export default function prepare(project) {
  copyFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'fixture', 'sample.qdpx'), project)
  let seed = 20261223
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const pick = (list) => list[Math.floor(random() * list.length)]
  const lines = ['answer;city;profile;age;date;satisfied']
  for (let i = 0; i < ROWS; i++) {
    const words = Array.from({ length: 12 + Math.floor(random() * 25) }, () => pick(WORDS))
    if (i % 500 === 0) words.splice(3, 0, 'sunflower')
    const date = `${13 + Math.floor(random() * 15)}/0${1 + Math.floor(random() * 9)}/2025`
    lines.push([`Row ${i + 1}: ${words.join(' ')}.`, pick(CITIES), pick(PROFILES), 18 + Math.floor(random() * 70), date, pick(['yes', 'no'])].join(';'))
  }
  writeFileSync(join(dirname(project), 'large-sheet.csv'), lines.join('\r\n') + '\r\n', 'utf8')
}
