// Proves that the small transcription model reads speech on this system: its
// library is compiled for each one, and a package without it, or with one
// that doesn't load, would only fail when a person asks for a transcript.
//
// node scripts/mac-check/small-model.mjs <the program's helper folder>
// Run it with the program's own Node. The model is the pinned one of
// speech_models.rs; the speech is spoken by the system itself.
import { execFileSync } from 'child_process'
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
const SAID = 'The researcher asked the teacher about the school and the students.'
const dir = mkdtempSync(join(tmpdir(), 'small-model-'))

/** The sentence at 16 kHz, in one channel. */
function speech() {
  const wav = join(dir, 'speech.wav')
  if (process.platform === 'darwin') execFileSync('say', ['-o', wav, '--data-format=LEI16@16000', SAID])
  else if (process.platform === 'win32') {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoiceByHints('NotSet', 'NotSet', 0, 'en-US'); $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, 'Sixteen', 'Mono'); $s.SetOutputToWaveFile('${wav}', $f); $s.Speak('${SAID}'); $s.Dispose()`])
  } else {
    execFileSync('espeak-ng', ['-v', 'en-us', '-s', '140', '-w', join(dir, 'raw.wav'), SAID])
    execFileSync('ffmpeg', ['-loglevel', 'error', '-i', join(dir, 'raw.wav'), '-ar', '16000', '-ac', '1', wav])
  }
  const bytes = readFileSync(wav)
  const at = bytes.indexOf('data') + 8
  return Float32Array.from({ length: Math.floor((bytes.length - at) / 2) }, (_, i) => bytes.readInt16LE(at + i * 2) / 32768)
}

try {
  const packed = Buffer.from(await (await fetch(url)).arrayBuffer())
  if (createHash('sha256').update(packed).digest('hex') !== sha256) throw new Error('the downloaded model is not the pinned one')
  const file = join(dir, 'model.tzf')
  writeFileSync(file, gunzipSync(packed))
  const { SmallModel } = createRequire(import.meta.url)(join(helper, 'asr', 'tinyasr.node'))
  const samples = speech()
  const start = Date.now()
  const words = new SmallModel(file, 2).read(samples, 'en')
  const read = words.map((w) => w.text).join(' ')
  console.log(`small model on ${process.platform} ${process.arch}: ${(samples.length / 16000).toFixed(1)} s of speech in ${Date.now() - start} ms: ${read}`)
  const clean = (s) => s.toLowerCase().replace(/[^a-z ]/g, '').split(/\s+/)
  const found = clean(SAID).filter((w) => clean(read).includes(w)).length / clean(SAID).length
  // The voice of Linux is a robot's: there it is enough that something was read.
  if (process.platform === 'linux' ? words.length === 0 : found < 0.7) throw new Error(`expected: ${SAID}`)
} finally {
  // On Windows the library may still hold the model open.
  try { rmSync(dir, { recursive: true, force: true }) } catch { /* the system's temporary folder */ }
}
