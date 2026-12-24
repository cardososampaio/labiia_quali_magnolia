// The language data ocr.js reads with, put where the program looks for it, so
// the test downloads nothing. E2E_OCR_DATA names a folder with Tesseract's
// tessdata_fast files (por.traineddata and eng.traineddata). English is put
// there with one byte changed: a file that isn't the expected one must not count
// as installed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export default function prepare(project) {
  const from = process.env.E2E_OCR_DATA
  if (!from || !existsSync(join(from, 'por.traineddata'))) return
  const to = join(dirname(project), 'userdata', 'ocr', 'tessdata')
  mkdirSync(to, { recursive: true })
  writeFileSync(join(to, 'por.traineddata'), readFileSync(join(from, 'por.traineddata')))
  const eng = Buffer.from(readFileSync(join(from, 'eng.traineddata')))
  eng[eng.length >> 1] ^= 1
  writeFileSync(join(to, 'eng.traineddata'), eng)
}
