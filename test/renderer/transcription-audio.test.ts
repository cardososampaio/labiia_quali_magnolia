// The sound handed to the speech models: one channel, 16 kHz, in time.
import { describe, expect, it, vi } from 'vitest'
import { Resampler, sendSpeech, SpeechSamples } from '../../src/renderer/labiia/transcription/audio'
import { bufferSource } from '../../src/renderer/utils/waveform-peaks'

const tone = (frequency: number, rate: number, seconds: number): Float32Array =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * frequency * i) / rate))
const loudness = (samples: ArrayLike<number>): number => Math.sqrt(Array.from(samples).reduce((s, v) => s + v * v, 0) / samples.length)

function wav(rate: number, channels: Float32Array[]): ArrayBuffer {
  const frames = channels[0].length
  const view = new DataView(new ArrayBuffer(44 + frames * channels.length * 2))
  const text = (at: number, s: string): void => { [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0))) }
  text(0, 'RIFF'); view.setUint32(4, view.byteLength - 8, true); text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels.length, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * channels.length * 2, true)
  view.setUint16(32, channels.length * 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, frames * channels.length * 2, true)
  for (let i = 0; i < frames; i++) channels.forEach((c, k) => view.setInt16(44 + (i * channels.length + k) * 2, c[i] * 32767, true))
  return view.buffer
}

describe('changing the sample rate', () => {
  it.each([44100, 48000, 8000, 22050, 16000])('keeps a voice as it is, from %i Hz, whatever the size of the stretches', (rate) => {
    const input = tone(440, rate, 1)
    const whole = new Resampler(rate)
    const expected = [...whole.process(input), ...whole.flush()]
    const pieces = new Resampler(rate)
    const out: number[] = []
    for (let i = 0; i < input.length; i += 997) out.push(...pieces.process(input.subarray(i, i + 997)))
    out.push(...pieces.flush())
    expect(out.length).toBe(expected.length)
    expect(Math.max(...out.map((v, i) => Math.abs(v - expected[i])))).toBeLessThan(1e-6)
    expect(Math.abs(out.length - 16000)).toBeLessThanOrEqual(40)
    const ideal = tone(440, 16000, 1)
    // Away from the ends, where the filter meets the silence around the sound.
    const wrong = out.slice(400, 15000).map((v, i) => v - ideal[i + 400])
    expect(loudness(wrong)).toBeLessThan(0.01)
  })

  it('takes out what 16 kHz cannot hold', () => {
    const r = new Resampler(48000)
    expect(loudness(r.process(tone(12000, 48000, 1)).slice(200))).toBeLessThan(0.005)
  })
})

describe('the recording', () => {
  it('keeps each stretch at its time when part of the file is missing or repeated', () => {
    const s = new SpeechSamples(4)
    const second = tone(440, 16000, 1)
    s.add([second], 0, 16000)
    s.add([second], 2, 16000)
    s.add([second], 2.5, 16000)
    s.finish()
    const out = s.take(true)!
    expect(Math.abs(out.length / 16000 - 3.5)).toBeLessThan(0.01)
    expect(loudness(out.subarray(17000, 31000))).toBeLessThan(1)
    expect(loudness(out.subarray(33000, 47000))).toBeGreaterThan(1000)
  })

  it('is handed over in order and without its header, as one channel', async () => {
    const sent: { first: boolean; length: number }[] = []
    const shares: number[] = []
    const seconds = await sendSpeech(
      bufferSource(wav(8000, [tone(300, 8000, 150), new Float32Array(150 * 8000)])),
      async (samples, first) => { sent.push({ first, length: samples.length }) },
      { stopped: () => false, onProgress: (s) => shares.push(s) }
    )
    expect(Math.abs(seconds - 150)).toBeLessThan(0.02)
    expect(sent[0].first).toBe(true)
    expect(sent.slice(1).every((p) => !p.first)).toBe(true)
    expect(sent.length).toBeGreaterThan(1)
    expect(sent.reduce((n, p) => n + p.length, 0) / 16000).toBeCloseTo(seconds)
    expect(shares.at(-1)).toBeCloseTo(1, 2)
  })

  it('stops when asked, and says so when there is no sound to read', async () => {
    const source = bufferSource(wav(8000, [tone(300, 8000, 200)]))
    await expect(sendSpeech(source, async () => {}, { stopped: () => true, onProgress: () => {} })).rejects.toThrow('speech-cancelled')
    await expect(sendSpeech(bufferSource(new ArrayBuffer(100)), async () => {}, { stopped: () => false, onProgress: () => {} })).rejects.toThrow('speech-no-sound')
  })
})

describe('a damaged file', () => {
  it('says which stretch is missing and keeps what follows in its place', async () => {
    // MPEG-1 layer III, 128 kbps, 44.1 kHz: 417 bytes a frame, about 26 ms.
    const frames = 7600
    const bytes = new Uint8Array(frames * 417)
    for (let i = 0; i < frames; i++) bytes.set([0xff, 0xfb, 0x90, 0x00], i * 417)
    let slice = 0
    vi.stubGlobal('OfflineAudioContext', class {
      async decodeAudioData(b: ArrayBuffer) {
        if (slice++ === 1) throw new Error('damaged')
        const seconds = (Math.floor(b.byteLength / 417) * 1152) / 44100
        return { numberOfChannels: 1, sampleRate: 16000, duration: seconds, getChannelData: () => new Float32Array(Math.round(seconds * 16000)) }
      }
    })
    let lost: { start: number; end: number }[] = []
    const seconds = await sendSpeech(bufferSource(bytes.buffer), async () => {}, { stopped: () => false, onProgress: () => {}, onLost: (l) => { lost = l } })
    vi.unstubAllGlobals()
    expect(Math.abs(seconds - (frames * 1152) / 44100)).toBeLessThan(0.1)
    expect(lost).toHaveLength(1)
    expect(lost[0].start).toBeCloseTo(65.7, 0)
    expect(lost[0].end - lost[0].start).toBeCloseTo(65.7, 0)
  })
})
