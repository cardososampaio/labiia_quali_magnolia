// The transcription's own logic in the helper: what is read at once, the
// times of the words, and telling voices apart.
import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { loudness, MAX_BLOCK, missedSpeech, splitLong, toBlocks } from '../../src/helper/transcription/blocks'
import { cancel, failureCode, speechThreads, transcribe } from '../../src/helper/transcription/engine'
import type { SpeechJob } from '../../src/helper/transcription/job'
import { openReader } from '../../src/helper/transcription/models'
import { scoreVoices, toTurns, voiceWindows } from '../../src/helper/transcription/voices'
import { toWords } from '../../src/helper/transcription/words'
import type { TranscriptionProgress } from '../../src/renderer/labiia/transcription/protocol'

describe('what is read at once', () => {
  it('keeps short pauses inside a block and never makes one too long or overlapping', () => {
    const speech = Array.from({ length: 40 }, (_, i) => ({ start: i * 3 + 1, end: i * 3 + 3.2 }))
    const blocks = toBlocks([...speech, { start: 200, end: 201 }], 201.05)
    expect(blocks.length).toBeLessThan(12)
    blocks.forEach((b, i) => {
      expect(b.end - b.start).toBeLessThanOrEqual(MAX_BLOCK + 0.4)
      if (i > 0) expect(b.start).toBeGreaterThanOrEqual(blocks[i - 1].end)
    })
    expect(blocks.at(-1)!.end).toBeLessThanOrEqual(201.05)
    for (const s of speech) expect(blocks.some((b) => b.start <= s.start && b.end >= s.end)).toBe(true)
  })

  it('cuts speech without a pause where it is quietest', () => {
    const quiet = 14
    const read = (start: number, end: number): Float32Array =>
      Float32Array.from({ length: Math.round((end - start) * 16000) }, (_, i) => (Math.abs(start + i / 16000 - quiet) < 0.2 ? 0 : 0.5))
    const parts = splitLong({ start: 0, end: 30 }, read)
    expect(parts).toHaveLength(2)
    expect(parts[0].end).toBeCloseTo(quiet, 0)
    expect(parts[1]).toEqual({ start: parts[0].end, end: 30 })
  })
})

describe('the small model', () => {
  it('times its words in the whole recording, never after the block it was given', () => {
    const asked: unknown[] = []
    const job = { kind: 'tinyasr', folder: 'multi-small', language: 'es', threads: 3 } as SpeechJob
    const read = openReader({} as never, job, (...how) => {
      asked.push(how)
      return { read: (_, language) => { asked.push(language); return [{ text: 'hola', start: 0.5, end: 0.9 }, { text: 'mundo.', start: 1.8, end: 2.3 }] } }
    })
    expect(read(new Float32Array(32000), { start: 60, end: 62 })).toEqual([
      { text: 'hola', start: 60.5, end: 60.9 },
      { text: 'mundo.', start: 61.8, end: 62 }
    ])
    expect(asked).toEqual([['multi-small/model.tzf', 3], 'es'])
  })
})

describe('speech the detector passed over', () => {
  /** Tenths of a second: [how many, how loud]. */
  const sound = (...parts: [number, number][]): number[] => parts.flatMap(([n, level]) => new Array<number>(n).fill(level))

  it('is read when it is as loud as the speech that was found', () => {
    const levels = sound([100, -20], [20, -60], [100, -26], [20, -60])
    expect(missedSpeech(levels, [{ start: 0, end: 10 }])).toEqual([{ start: 12, end: 22 }])
  })

  it('leaves alone silence, steady noise and a short bang', () => {
    expect(missedSpeech(sound([100, -20], [100, -60]), [{ start: 0, end: 10 }])).toEqual([])
    expect(missedSpeech(sound([100, -20], [100, -25]), [{ start: 0, end: 10 }])).toEqual([])
    expect(missedSpeech(sound([100, -20], [50, -60], [6, -15], [50, -60]), [{ start: 0, end: 10 }])).toEqual([])
    expect(missedSpeech(sound([100, -20]), [])).toEqual([])
  })

  it('measures loudness a tenth of a second at a time', () => {
    const levels = loudness(new Float32Array(3200).fill(0.1, 1600))
    expect(levels).toHaveLength(2)
    expect(levels[0]).toBeLessThan(-90)
    expect(levels[1]).toBeCloseTo(-20, 1)
  })
})

describe('the words and their times', () => {
  it('joins the pieces of a word and leaves the pause after it out', () => {
    const words = toWords({ text: 'Não sei. Vou.', tokens: [' N', 'ão', ' sei', '.', ' Vou', '.'], timestamps: [0, 0.2, 0.5, 0.9, 3, 3.2] }, 10, 14)
    expect(words.map((w) => w.text)).toEqual(['Não', 'sei.', 'Vou.'])
    expect(words.map((w) => w.start)).toEqual([10, 10.5, 13])
    expect(words[1].end).toBeLessThan(11)
  })
  it('starts a word after a space that comes as a piece of its own', () => {
    const words = toWords({ text: 'consegue respeitar horário', tokens: [' ', 'con', 'segue', ' ', 'res', 'peitar', ' ', 'horário'], timestamps: [0, 0.1, 0.2, 0.5, 0.6, 0.7, 1, 1.1] }, 0, 2)
    expect(words.map((w) => w.text)).toEqual(['consegue', 'respeitar', 'horário'])
    expect(words[1].start).toBeCloseTo(0.6)
  })

  it('trusts the text when the pieces say something else, or have no times', () => {
    const plain = toWords({ text: 'um dois três' }, 0, 6)
    expect(plain.map((w) => w.text)).toEqual(['um', 'dois', 'três'])
    expect(plain.at(-1)!.end).toBeCloseTo(6)
    expect(toWords({ text: 'um dois', tokens: [' um'], timestamps: [0] }, 0, 1).map((w) => w.text)).toEqual(['um', 'dois'])
    expect(toWords({ text: '  ' }, 0, 1)).toEqual([])
  })
})

/** Voice prints as they come: each voice around its own direction, never twice the same. */
function voices(plan: number[], dimensions = 32) {
  let seed = 7
  const noise = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5 }
  const directions = Array.from({ length: 9 }, () => Array.from({ length: dimensions }, noise))
  const speech = plan.map((_, i) => ({ start: i * 6, end: i * 6 + 5 }))
  const { windows, of } = voiceWindows(speech)
  const prints = windows.map((_, i) => Float32Array.from(directions[plan[of[i]]], (d) => d + 0.7 * noise()))
  return { speech, windows, of, prints }
}

describe('telling voices apart', () => {
  const plan = [0, 1, 0, 1, 1, 0, 2, 0, 1, 2, 0, 1]
  it.each([[3, 'told how many'], [null, 'finding out how many']] as const)('gives each voice its turns, %s people (%s)', (people) => {
    const { speech, windows, of, prints } = voices(plan)
    const turns = toTurns(speech, windows, of, scoreVoices(prints, windows, people))
    expect(turns.map((t) => t.speaker)).toEqual(plan)
  })
  it('doesn’t cut one voice in two because two people were announced', () => {
    const { speech, windows, of, prints } = voices(Array(8).fill(0))
    expect(new Set(toTurns(speech, windows, of, scoreVoices(prints, windows, 2)).map((t) => t.speaker)).size).toBe(1)
    expect(new Set(toTurns(speech, windows, of, scoreVoices(prints, windows, null)).map((t) => t.speaker)).size).toBe(1)
  })
  it('doesn’t take a cough for a person', () => {
    const { speech, windows, of, prints } = voices([...plan.map((p) => p % 2), 5])
    // The last voice makes a single short sound.
    const last = windows.length - 7
    const scores = scoreVoices(prints.slice(0, last + 1), windows.slice(0, last + 1), null)
    expect(new Set(toTurns(speech, windows.slice(0, last + 1), of.slice(0, last + 1), scores).map((t) => t.speaker)).size).toBe(2)
  })
  it('has nothing to say about silence or a single sound', () => {
    expect(toTurns([], [], [], scoreVoices([], [], 2))).toEqual([])
    const { windows, of } = voiceWindows([{ start: 0, end: 1 }])
    expect(toTurns([{ start: 0, end: 1 }], windows, of, scoreVoices([Float32Array.of(1, 0)], windows, 2))).toEqual([{ speaker: 0, start: 0, end: 1 }])
  })
})

describe('the speech process', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fala ção '))
  mkdirSync(join(dir, 'm'))
  writeFileSync(join(dir, 'm', 'tokens.txt'), '')
  const job: SpeechJob = { audio: 'a', folder: 'm', kind: 'nemo-ctc', language: 'pt', speakers: 'none', threads: 1 }
  const script = (body: string): string => {
    const path = join(dir, `${Math.random()}.cjs`)
    writeFileSync(path, `process.stdin.once('data',()=>{${body}});const say=m=>process.stdout.write(JSON.stringify(m)+'\\n')`)
    return path
  }
  it('says how far it is and gives the result', async () => {
    const seen: TranscriptionProgress[] = []
    const started: number[] = []
    const result = await transcribe(dir, 'j', job, (p) => seen.push(p), script(`say({stage:'reading',done:1,text:'oi'});say({result:{blocks:[]}});process.exit(0)`), (pid) => started.push(pid))
    expect(started, 'the system is asked not to slow this process down').toEqual([expect.any(Number)])
    expect(result).toEqual({ blocks: [] })
    expect(seen[0]).toMatchObject({ jobId: 'j', stage: 'reading', progress: 1, text: 'oi' })
  })
  it('explains a process that dies, refuses a second one and can be cancelled', async () => {
    await expect(transcribe(dir, 'j', job, () => {}, script(`console.error('std::bad_alloc');process.exit(3)`))).rejects.toThrow('speech-memory')
    const first = transcribe(dir, 'j', job, () => {}, script('setInterval(()=>{},1000)'))
    await expect(transcribe(dir, 'k', job, () => {})).rejects.toThrow('speech-busy')
    cancel('other')
    cancel('j')
    await expect(first).rejects.toThrow('speech-cancelled')
    await expect(transcribe(dir, 'j', { ...job, folder: 'none' }, () => {})).rejects.toThrow('speech-no-model')
  })
  it('leaves cores for the rest of the computer', () => {
    expect([1, 2, 4, 8, 32].map(speechThreads)).toEqual([1, 1, 2, 4, 4])
    expect(failureCode('Error: The specified module could not be found', 1)).toMatch(/^speech-library/)
  })
})
