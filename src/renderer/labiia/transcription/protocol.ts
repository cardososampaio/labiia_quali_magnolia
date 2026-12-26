/** What the window, the helper and the speech process say to each other. */

/** Languages with a speech model. */
export const SPEECH_LANGUAGES = ['pt', 'es', 'en'] as const
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number]

/** Every recording is read as 16-bit mono at this rate, which is what the models were trained on. */
export const SPEECH_RATE = 16_000

/** Whom to tell apart: nobody, as many people as are found, or a known number of them. */
export type SpeakerChoice = 'none' | 'auto' | number

export interface SpokenWord {
  text: string
  /** Seconds from the start of the recording. */
  start: number
  end: number
}

/** A stretch of speech read at once, between two pauses. */
export interface SpokenBlock {
  start: number
  end: number
  words: SpokenWord[]
}

/** Who speaks from one moment to another; people are numbered from 0 in the order they first speak. */
export interface SpeakerTurn {
  speaker: number
  start: number
  end: number
}

export interface TranscriptionRequest {
  jobId: string
  /** The model's `id` in models.ts. */
  model: string
  language: SpeechLanguage
  speakers: SpeakerChoice
}

export interface TranscriptionResult {
  blocks: SpokenBlock[]
  turns: SpeakerTurn[]
  /** Seconds of recording, of speech found in it, and that the reading took. */
  duration: number
  speech: number
  seconds: number
}

export type TranscriptionStage = 'listening' | 'voices' | 'reading'

export interface TranscriptionProgress {
  jobId: string
  stage: TranscriptionStage
  /** 0 to 1, over the whole job. */
  progress: number
  /** Seconds still needed, once there is enough to tell. */
  remaining?: number
  /** Text read since the last event. */
  text?: string
}
