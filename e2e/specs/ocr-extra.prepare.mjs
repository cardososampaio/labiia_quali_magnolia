// The language data ocr-extra.js reads with (E2E_OCR_DATA, as in
// ocr.prepare.mjs, but whole). The second reader is not put there: the spec
// downloads it through the window, as a person would.
import { existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export default function prepare(project) {
  const from = process.env.E2E_OCR_DATA
  if (!from || !existsSync(join(from, 'por.traineddata'))) return
  const to = join(dirname(project), 'userdata', 'ocr', 'tessdata')
  mkdirSync(to, { recursive: true })
  copyFileSync(join(from, 'por.traineddata'), join(to, 'por.traineddata'))
}
