/**
 * The recording's sound as the models want it: one channel, 16 kHz, 16-bit,
 * handed over a stretch at a time so its length doesn't matter.
 */
import type { ByteSource } from '../../models/types'
import { decodeSamples } from '../../utils/waveform-peaks'
import { SPEECH_RATE } from './protocol'

/** Samples handed over at once: a minute, about 2 MB. */
const PIECE = 60 * SPEECH_RATE
/** Zero crossings on each side of the filter: enough for speech to lose nothing audible. */
const REACH = 16

/**
 * Changes the sample rate as the sound arrives. The filter takes out what
 * the lower rate can't hold, which would otherwise come back as noise.
 */
export class Resampler {
  private readonly step: number
  private readonly half: number
  private readonly filters: Float32Array[]
  private readonly phases: number
  private pending: Float32Array<ArrayBufferLike>
  /** Where the next output sample falls in `pending`, in 1/`phases` of an input sample. */
  private at: number

  constructor(from: number, to = SPEECH_RATE) {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
    const common = gcd(from, to)
    this.phases = to / common
    this.step = from / common
    const cutoff = Math.min(1, to / from) * 0.95
    this.half = Math.ceil(REACH / cutoff)
    this.filters = Array.from({ length: this.phases }, (_, phase) => {
      const taps = new Float32Array(2 * this.half)
      let sum = 0
      for (let i = 0; i < taps.length; i++) {
        const x = i - this.half + 1 - phase / this.phases
        const window = Math.abs(x) >= this.half ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / this.half)
        const angle = Math.PI * cutoff * x
        taps[i] = window * (angle === 0 ? cutoff : (cutoff * Math.sin(angle)) / angle)
        sum += taps[i]
      }
      return taps.map((v) => v / sum)
    })
    // Silence before the first sample, so the output isn't delayed by the filter.
    this.pending = new Float32Array(this.half - 1)
    this.at = 0
  }

  process(input: Float32Array): Float32Array {
    const data = new Float32Array(this.pending.length + input.length)
    data.set(this.pending)
    data.set(input, this.pending.length)
    const out = new Float32Array(Math.ceil(((data.length + 1) * this.phases) / this.step) + 1)
    const length = 2 * this.half
    let n = 0
    for (;;) {
      const first = Math.floor(this.at / this.phases)
      if (first + length > data.length) break
      const taps = this.filters[this.at % this.phases]
      let sum = 0
      for (let i = 0; i < length; i++) sum += taps[i] * data[first + i]
      out[n++] = sum
      this.at += this.step
    }
    const used = Math.min(data.length, Math.floor(this.at / this.phases))
    this.pending = data.slice(used)
    this.at -= used * this.phases
    return out.subarray(0, n)
  }

  /** The last samples, still waiting for what would come after them. */
  flush(): Float32Array { return this.process(new Float32Array(this.half)) }
}

function mono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const out = new Float32Array(channels[0]?.length ?? 0)
  for (const channel of channels) for (let i = 0; i < out.length; i++) out[i] += channel[i] / channels.length
  return out
}

export interface Stretch { start: number; end: number }

/** Collects decoded sound, keeping every stretch at its own time in the recording. */
export class SpeechSamples {
  estimatedDuration = 0
  private resampler: Resampler | null = null
  private rate = 0
  /** Input samples taken so far at the current rate, from `origin` seconds. */
  private taken = 0
  private origin = 0
  private readonly ready: Int16Array[] = []
  private waiting = 0
  /** Samples given out or waiting, which is how long the recording is so far. */
  written = 0

  /** Stretches of a damaged file that couldn't be read, in seconds. */
  readonly lost: Stretch[] = []

  constructor(readonly duration: number | null) {}

  unread(start: number, end: number): void { this.lost.push({ start, end }) }

  add(channels: Float32Array[], startTime: number, sampleRate: number): void {
    let input = mono(channels)
    if (input.length === 0) return
    if (sampleRate !== this.rate) {
      this.finish()
      this.resampler = new Resampler(sampleRate)
      this.rate = sampleRate
      this.taken = 0
      this.origin = this.written / SPEECH_RATE
    }
    const gap = Math.round((startTime - this.origin) * sampleRate) - this.taken
    // A stretch missing from the file is silence, so what follows stays in time; one that overlaps is cut.
    if (gap > sampleRate * 0.02) this.feed(new Float32Array(gap))
    else if (gap < -sampleRate * 0.02) input = input.subarray(Math.min(input.length, -gap))
    this.feed(input)
  }

  private feed(input: Float32Array): void {
    this.taken += input.length
    this.push(this.resampler!.process(input))
  }

  private push(samples: Float32Array): void {
    const out = new Int16Array(samples.length)
    for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767)
    this.ready.push(out)
    this.waiting += out.length
    this.written += out.length
  }

  finish(): void {
    if (this.resampler) this.push(this.resampler.flush())
    this.resampler = null
  }

  /** What is waiting, once there is enough of it (or all of it, at the end). */
  take(all = false): Int16Array | null {
    if (this.waiting === 0 || (!all && this.waiting < PIECE)) return null
    const out = new Int16Array(this.waiting)
    let at = 0
    for (const piece of this.ready) { out.set(piece, at); at += piece.length }
    this.ready.length = 0
    this.waiting = 0
    return out
  }
}

/** The format isn't one that can be read bit by bit: smaller files are decoded whole. */
const WHOLE_FILE_LIMIT = 300 << 20

async function decodeWhole(src: ByteSource, open: (duration: number | null) => SpeechSamples): Promise<void> {
  const bytes = await src.read(0, src.size)
  const context = new OfflineAudioContext(1, 1, SPEECH_RATE)
  const audio = await context.decodeAudioData(bytes.slice().buffer as ArrayBuffer)
  open(audio.duration).add(Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)), 0, audio.sampleRate)
}

/**
 * Reads a recording's sound and hands it to `send` in order. Resolves with
 * its length in seconds; rejects with `speech-no-sound` when there is no
 * sound the program can read.
 */
export async function sendSpeech(
  src: ByteSource,
  send: (samples: Int16Array, first: boolean) => Promise<void>,
  options: { stopped: () => boolean; onProgress: (share: number) => void; onLost?: (lost: Stretch[]) => void }
): Promise<number> {
  let samples: SpeechSamples | null = null
  let first = true
  const open = (duration: number | null): SpeechSamples => (samples = new SpeechSamples(duration))
  const pass = async (all = false): Promise<void> => {
    if (options.stopped()) throw new Error('speech-cancelled')
    const piece = samples?.take(all)
    if (!piece) return
    await send(piece, first)
    first = false
    const total = samples!.duration ?? samples!.estimatedDuration
    if (total > 0) options.onProgress(Math.min(1, samples!.written / SPEECH_RATE / total))
  }
  try {
    await decodeSamples(src, open, () => pass())
  } catch (error) {
    if (options.stopped()) throw new Error('speech-cancelled')
    // Once some of it was sent the failure isn't about the format.
    if (!first || src.size > WHOLE_FILE_LIMIT) throw new Error(`speech-no-sound: ${error instanceof Error ? error.message : String(error)}`)
    samples = null
    try {
      await decodeWhole(src, open)
    } catch {
      throw new Error(`speech-no-sound: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const read = samples as SpeechSamples | null
  read?.finish()
  await pass(true)
  if (!read || read.written === 0) throw new Error('speech-no-sound')
  if (read.lost.length > 0) options.onLost?.(read.lost)
  return read.written / SPEECH_RATE
}
