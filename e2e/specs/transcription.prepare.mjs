// The speech models transcription.js reads with, put where the program looks
// for them, so the test downloads nothing. E2E_SPEECH names a folder with
// `models/common` and `models/multi-small`, as the program downloads them, and
// the recordings the spec imports.
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CATALOGUE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src-tauri', 'src', 'labiia', 'speech_models.rs')

export default function prepare(project) {
  const from = process.env.E2E_SPEECH && join(process.env.E2E_SPEECH, 'models')
  if (!from || !existsSync(join(from, 'multi-small', 'model.tzf'))) return
  const to = join(dirname(project), 'userdata', 'transcription', 'models')
  const catalogue = readFileSync(CATALOGUE, 'utf8')
  for (const id of ['common', 'multi-small']) {
    cpSync(join(from, id), join(to, id), { recursive: true })
    // What the program writes after checking a download.
    const entry = catalogue.slice(catalogue.indexOf(`id: "${id}"`)).split('Model {')[0]
    writeFileSync(join(to, id, 'complete.txt'), [...entry.matchAll(/sha256: "(\w+)"/g)].map((m) => m[1]).join('\n'))
  }
}
