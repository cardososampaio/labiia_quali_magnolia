#!/usr/bin/env node
// Compiles the reader of the small transcription model (crates/labiia-fala,
// with tinyasr) and puts it in helper/dist/asr/, for the system Tauri is
// building for: the same choice of target as scripts/fetch-asr-runtime.mjs,
// which must run first, because it empties that folder.
import { execFileSync } from 'child_process'
import { copyFileSync, mkdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const argTarget = process.argv.indexOf('--target')
const triple = (argTarget > 0 && process.argv[argTarget + 1]) || process.env.TAURI_ENV_TARGET_TRIPLE
const args = ['build', '--release', '--locked', '-p', 'labiia-fala', '--message-format', 'json-render-diagnostics']
// Only when asked for: naming even this computer's own target would compile everything again in another folder.
if (triple) args.push('--target', triple)

const said = execFileSync('cargo', args, { cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 })
const built = said.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
  .find((m) => m.reason === 'compiler-artifact' && m.target.name === 'labiia_fala')
const library = built?.filenames.find((f) => /\.(dll|so|dylib)$/.test(f))
if (!library) {
  console.error('cargo did not say where the speech addon is')
  process.exit(1)
}
const out = join(root, 'helper', 'dist', 'asr')
mkdirSync(out, { recursive: true })
copyFileSync(library, join(out, 'tinyasr.node'))
// The licences go again: fetch-asr-runtime.mjs only copies them when it downloads.
copyFileSync(join(root, 'src', 'helper', 'transcription', 'LICENSES.txt'), join(out, 'LICENSES.txt'))
console.log(`speech addon saved to ${out}`)
