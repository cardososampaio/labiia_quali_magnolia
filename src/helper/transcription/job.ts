/** What the helper hands to the speech process, and what comes back. */
import type { SpeakerChoice, SpeechLanguage, TranscriptionResult, TranscriptionStage } from '../../renderer/labiia/transcription/protocol'
import type { ModelKind } from './models'

export interface SpeechJob {
  /** The recording as 16-bit mono samples, without a header. */
  audio: string
  /** The model's folder, inside the models' folder. */
  folder: string
  kind: ModelKind
  language: SpeechLanguage
  speakers: SpeakerChoice
  threads: number
}

export type SpeechMessage =
  | { stage: TranscriptionStage; done: number; text?: string }
  | { result: TranscriptionResult }
  | { error: string }
