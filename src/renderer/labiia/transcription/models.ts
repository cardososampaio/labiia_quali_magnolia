/**
 * The speech models offered for each language, how accurate and quick each
 * one is, and which one suits a computer. The files themselves are in
 * src-tauri/src/labiia/speech_models.rs.
 */
import type { Computer, SpeechStatus } from './api'
import type { SpeakerChoice, SpeechLanguage } from './protocol'

export type ModelSize = 'small' | 'medium' | 'large'
export const MODEL_SIZES: ModelSize[] = ['small', 'medium', 'large']

export interface SpeechModel {
  id: string
  /** The size it is offered as in each language it reads, and how many words
   *  in a hundred it got wrong in recorded interviews, not counting
   *  hesitations or other spellings of the same word. */
  languages: Partial<Record<SpeechLanguage, { size: ModelSize; errors: number }>>
  /** Seconds of recording read in a second on a notebook with 10 cores and 4 of them in use. */
  speed: number
  /** Most memory used in a recording of about an hour, in megabytes. */
  memory: number
  /** Writes capital letters and punctuation. */
  punctuation: boolean
  /** Its licence only allows uses that aren't commercial. */
  nonCommercial?: boolean
}

export const SPEECH_MODELS: SpeechModel[] = [
  { id: 'pt-small', languages: { pt: { size: 'small', errors: 25 } }, speed: 20, memory: 630, punctuation: true, nonCommercial: true },
  { id: 'pt-large', languages: { pt: { size: 'large', errors: 10 } }, speed: 7, memory: 1400, punctuation: true },
  { id: 'es-small', languages: { es: { size: 'small', errors: 39 } }, speed: 20, memory: 630, punctuation: true },
  { id: 'es-medium', languages: { es: { size: 'medium', errors: 36 } }, speed: 13, memory: 850, punctuation: true },
  { id: 'en-small', languages: { en: { size: 'small', errors: 16 } }, speed: 40, memory: 410, punctuation: false },
  { id: 'en-medium', languages: { en: { size: 'medium', errors: 11 } }, speed: 22, memory: 630, punctuation: true },
  { id: 'multi-large', languages: { pt: { size: 'medium', errors: 14 }, es: { size: 'large', errors: 25 }, en: { size: 'large', errors: 8 } }, speed: 8, memory: 1400, punctuation: true }
]

/** Seconds of recording whose voices are told apart in a second. */
const VOICES_SPEED = 25

/** The models for a language, from the smallest to the largest. */
export function modelsFor(language: SpeechLanguage): SpeechModel[] {
  return SPEECH_MODELS.filter((m) => m.languages[language]).sort(
    (a, b) => MODEL_SIZES.indexOf(a.languages[language]!.size) - MODEL_SIZES.indexOf(b.languages[language]!.size)
  )
}

/** Memory the program and the system need besides the model. */
const REST_OF_THE_COMPUTER = 4500

export const fitsMemory = (model: SpeechModel, computer: Computer | null): boolean =>
  !computer || computer.memory / 1_000_000 >= model.memory + REST_OF_THE_COMPUTER

/**
 * The most accurate model this computer runs comfortably. Transcribing takes
 * longer with it, but correcting a worse transcript takes the researcher
 * longer still. The one already downloaded doesn't come first for that.
 */
export function recommended(language: SpeechLanguage, status: SpeechStatus | null): SpeechModel {
  const all = modelsFor(language)
  const computer = status?.computer ?? null
  const possible = all.filter((m) => {
    const state = status?.models.find((x) => x.id === m.id)
    // Twice what is downloaded: an archive is on the disk together with what comes out of it.
    const fits = !state || state.installed || computer?.free == null || computer.free > state.download * 2.5
    return fits && fitsMemory(m, computer) && !(computer && computer.cores <= 2 && m.languages[language]!.size !== 'small')
  })
  const pool = possible.length > 0 ? possible : [all[0]]
  return pool.reduce((best, m) => (m.languages[language]!.errors < best.languages[language]!.errors ? m : best))
}

/** How many times longer (or shorter) than on the measured computer it has been taking on this one. */
const PACE_KEY = 'labiia.transcription.pace'

interface Pace { factor: number; runs: number }

function savedPace(): Pace | null {
  try {
    const p = JSON.parse(localStorage.getItem(PACE_KEY) ?? 'null') as Pace | null
    return p && p.factor > 0.05 && p.factor < 50 ? p : null
  } catch {
    return null
  }
}

function secondsOnMeasuredComputer(model: SpeechModel, recording: number, speakers: SpeakerChoice): number {
  return recording / model.speed + (speakers === 'none' ? 0 : recording / VOICES_SPEED) + 10
}

/**
 * How long a transcription should take, in seconds, as a range. Before the
 * first one there is only the number of cores to go by; afterwards, how long
 * the others took here.
 */
export function estimate(model: SpeechModel, recording: number, speakers: SpeakerChoice, computer: Computer | null): [low: number, high: number] {
  const base = secondsOnMeasuredComputer(model, recording, speakers)
  const pace = savedPace()
  if (pace) return [base * pace.factor * 0.85, base * pace.factor * 1.25]
  const cores = computer?.cores ?? 8
  const factor = cores >= 8 ? 1 : cores >= 4 ? 1.7 : 3
  return [base * factor * 0.8, base * factor * 2]
}

/** Learns from a transcription that finished; short ones say little, most of the time being the start. */
export function rememberPace(model: SpeechModel, recording: number, speakers: SpeakerChoice, seconds: number): void {
  if (recording < 60 || seconds <= 0) return
  const seen = seconds / secondsOnMeasuredComputer(model, recording, speakers)
  const before = savedPace()
  const weight = before ? Math.max(0.3, 1 / (before.runs + 1)) : 1
  const factor = before ? before.factor * (1 - weight) + seen * weight : seen
  try {
    localStorage.setItem(PACE_KEY, JSON.stringify({ factor, runs: (before?.runs ?? 0) + 1 }))
  } catch { /* the estimate stays as it was */ }
}
