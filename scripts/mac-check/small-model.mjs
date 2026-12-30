// Proves that the small transcription model reads speech on this system: its
// library is compiled for each one, and a package without it, or with one
// that doesn't load, would only fail when a person asks for a transcript.
//
// node scripts/mac-check/small-model.mjs <the program's helper folder>
// Run it with the program's own Node. The model is the pinned one of
// speech_models.rs. Every system reads the same recording, of a person: the
// voices that systems have to speak differ, and the robot's of Linux isn't read.
import { createHash } from 'crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import { dirname, join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { gunzipSync } from 'zlib'

const helper = resolve(process.argv[2] ?? 'helper/dist')
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const catalog = readFileSync(join(root, 'src-tauri/src/labiia/speech_models.rs'), 'utf-8')
const [, url, sha256] = catalog.match(/kind: "tinyasr"[\s\S]*?url: "([^"]+)"[\s\S]*?sha256: "([0-9a-f]{64})"/)
// Part of a speech of a president of the United States, in the public domain.
const RECORDING = 'https://raw.githubusercontent.com/ggml-org/whisper.cpp/b0a11594aec50892a02cd8d129eee2dfe93a8bb8/samples/jfk.wav'
const RECORDING_SHA256 = '59dfb9a4acb36fe2a2affc14bacbee2920ff435cb13cc314a08c13f66ba7860e'
const SAID = 'And so my fellow Americans ask not what your country can do for you ask what you can do for your country'
const dir = mkdtempSync(join(tmpdir(), 'small-model-'))

/** What a pinned address gives, checked. */
async function download(from, sum) {
  const bytes = Buffer.from(await (await fetch(from)).arrayBuffer())
  if (createHash('sha256').update(bytes).digest('hex') !== sum) throw new Error(`not the pinned file: ${from}`)
  return bytes
}

/** The recording at 16 kHz, in one channel. */
async function speech() {
  const bytes = await download(RECORDING, RECORDING_SHA256)
  const at = bytes.indexOf('data') + 8
  return Float32Array.from({ length: Math.floor((bytes.length - at) / 2) }, (_, i) => bytes.readInt16LE(at + i * 2) / 32768)
}

try {
  const packed = await download(url, sha256)
  const file = join(dir, 'model.tzf')
  writeFileSync(file, gunzipSync(packed))
  const { SmallModel } = createRequire(import.meta.url)(join(helper, 'asr', 'tinyasr.node'))
  const samples = await speech()
  const start = Date.now()
  const words = new SmallModel(file, 2).read(samples, 'en')
  const read = words.map((w) => w.text).join(' ')
  console.log(`small model on ${process.platform} ${process.arch}: ${(samples.length / 16000).toFixed(1)} s of speech in ${Date.now() - start} ms: ${read}`)
  const clean = (s) => s.toLowerCase().replace(/[^a-z ]/g, '').split(/\s+/)
  const found = clean(SAID).filter((w) => clean(read).includes(w)).length / clean(SAID).length
  if (found < 0.8) throw new Error(`expected: ${SAID}`)
} finally {
  // On Windows the library may still hold the model open.
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* the system's temporary folder */ }
}
