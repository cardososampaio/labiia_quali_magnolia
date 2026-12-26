/**
 * The speech process: reads one recording and ends. It runs apart from the
 * helper so that running out of memory, or a fault in the speech library,
 * ends this process and nothing else.
 *
 * It gets its job as one line of JSON and answers with JSON lines. Nothing
 * here uses the network.
 */
import { closeSync, fstatSync, openSync, readSync } from 'fs'
import { constants, setPriority } from 'os'
import { createInterface } from 'readline'
import { SPEECH_RATE, type SpeakerTurn, type SpokenBlock } from '../../renderer/labiia/transcription/protocol'
import { loadAddon } from './addon'
import { loudness, missedSpeech, splitLong, toBlocks, type Span } from './blocks'
import { recognizerConfig } from './models'
import { scoreVoices, toTurns, voiceWindows } from './voices'
import { toWords, type ModelResult } from './words'
import type { SpeechJob, SpeechMessage } from './job'

const say = (message: SpeechMessage): void => { process.stdout.write(JSON.stringify(message) + '\n') }

/** The recording: 16-bit mono samples, read a piece at a time so its length doesn't matter. */
class Recording {
  private readonly file: number
  readonly samples: number
  constructor(path: string) {
    this.file = openSync(path, 'r')
    this.samples = Math.floor(fstatSync(this.file).size / 2)
  }
  get duration(): number { return this.samples / SPEECH_RATE }
  read(from: number, count: number): Float32Array {
    const n = Math.max(0, Math.min(count, this.samples - from))
    const bytes = Buffer.alloc(n * 2)
    let have = 0
    while (have < bytes.length) {
      const got = readSync(this.file, bytes, have, bytes.length - have, from * 2 + have)
      if (got === 0) break
      have += got
    }
    const out = new Float32Array(n)
    for (let i = 0; i < n; i++) out[i] = bytes.readInt16LE(i * 2) / 32768
    return out
  }
  between(start: number, end: number): Float32Array {
    const from = Math.round(start * SPEECH_RATE)
    return this.read(from, Math.round(end * SPEECH_RATE) - from)
  }
  close(): void { closeSync(this.file) }
}

const VAD_WINDOW = 512

function run(job: SpeechJob): void {
  const began = Date.now()
  const addon = loadAddon()
  const recording = new Recording(job.audio)
  const { duration } = recording

  // ── Where there is speech ────────────────────────────────────────────
  const vad = addon.createVoiceActivityDetector({
    sileroVad: { model: 'common/vad.onnx', threshold: 0.3, minSilenceDuration: 0.25, minSpeechDuration: 0.1, maxSpeechDuration: 18, windowSize: VAD_WINDOW },
    sampleRate: SPEECH_RATE, numThreads: 1, provider: 'cpu', debug: false
  }, 120)
  const heard: Span[] = []
  const levels: number[] = []
  const collect = (): void => {
    while (!addon.voiceActivityDetectorIsEmpty(vad)) {
      const s = addon.voiceActivityDetectorFront(vad, false)
      heard.push({ start: s.start / SPEECH_RATE, end: (s.start + s.samples.length) / SPEECH_RATE })
      addon.voiceActivityDetectorPop(vad)
    }
  }
  const MINUTE = VAD_WINDOW * Math.floor((60 * SPEECH_RATE) / VAD_WINDOW)
  for (let at = 0; at < recording.samples; at += MINUTE) {
    const piece = recording.read(at, MINUTE)
    levels.push(...loudness(piece))
    for (let i = 0; i < piece.length; i += VAD_WINDOW) {
      const window = new Float32Array(VAD_WINDOW)
      window.set(piece.subarray(i, i + VAD_WINDOW))
      addon.voiceActivityDetectorAcceptWaveform(vad, window)
    }
    collect()
    say({ stage: 'listening', done: Math.min(1, (at + MINUTE) / recording.samples) })
  }
  addon.voiceActivityDetectorFlush(vad)
  collect()
  const detected = heard.map((s) => ({ start: s.start, end: Math.min(duration, s.end) })).filter((s) => s.end > s.start)
  const speech = [...detected, ...missedSpeech(levels, detected)]
    .sort((a, b) => a.start - b.start)
    .flatMap((s) => splitLong(s, (a, b) => recording.between(a, b)))
  const spoken = speech.reduce((n, s) => n + s.end - s.start, 0)

  // ── Whose voice ──────────────────────────────────────────────────────
  let turns: SpeakerTurn[] = []
  if (job.speakers !== 'none' && speech.length > 0) {
    const extractor = addon.createSpeakerEmbeddingExtractor({ model: 'common/voice.onnx', numThreads: job.threads, provider: 'cpu', debug: false })
    const { windows, of } = voiceWindows(speech)
    const prints = windows.map((w, i) => {
      const stream = addon.speakerEmbeddingExtractorCreateStream(extractor)
      addon.acceptWaveformOnline(stream, { samples: recording.between(w.start, w.end), sampleRate: SPEECH_RATE })
      addon.inputFinished(stream)
      const print = Float32Array.from(addon.speakerEmbeddingExtractorComputeEmbedding(extractor, stream, false))
      if (i % 20 === 0) say({ stage: 'voices', done: i / windows.length })
      return print
    })
    const people = typeof job.speakers === 'number' ? job.speakers : null
    turns = toTurns(speech, windows, of, scoreVoices(prints, windows, people))
  }
  say({ stage: 'voices', done: 1 })

  // ── What is said ─────────────────────────────────────────────────────
  const blocks: SpokenBlock[] = []
  if (speech.length > 0) {
    const recognizer = addon.createOfflineRecognizer(recognizerConfig(job.folder, job.kind, job.language, job.threads))
    const spans = toBlocks(speech, duration)
    const total = spans.reduce((n, s) => n + s.end - s.start, 0)
    let done = 0
    for (const span of spans) {
      const stream = addon.createOfflineStream(recognizer)
      addon.acceptWaveformOffline(stream, { samples: recording.between(span.start, span.end), sampleRate: SPEECH_RATE })
      addon.decodeOfflineStream(recognizer, stream)
      const words = toWords(JSON.parse(addon.getOfflineStreamResultAsJson(stream)) as ModelResult, span.start, span.end)
      blocks.push({ ...span, words })
      done += span.end - span.start
      say({ stage: 'reading', done: done / total, text: words.map((w) => w.text).join(' ') })
    }
  }
  recording.close()
  say({ result: { blocks, turns, duration, speech: spoken, seconds: (Date.now() - began) / 1000 } })
}

// The person goes on using the computer while a long recording is read.
try { setPriority(constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* not allowed on this system */ }

const input = createInterface({ input: process.stdin })
input.once('line', (line) => {
  input.close()
  try {
    run(JSON.parse(line) as SpeechJob)
    process.stdout.write('', () => process.exit(0))
  } catch (error) {
    say({ error: error instanceof Error ? error.message : String(error) })
    process.stdout.write('', () => process.exit(1))
  }
})
