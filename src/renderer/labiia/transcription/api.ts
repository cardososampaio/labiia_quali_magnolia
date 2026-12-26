/** The transcription commands (src-tauri/src/labiia/speech.rs). */
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import type { TranscriptionProgress, TranscriptionRequest, TranscriptionResult } from './protocol'

export interface ModelState {
  id: string
  /** Bytes of the model, and what is left to download for it, with what every model needs. */
  size: number
  download: number
  installed: boolean
}

export interface Computer {
  /** Bytes. */
  memory: number
  cores: number
  /** Bytes free where the models are kept; null when it can't be told. */
  free: number | null
}

export interface SpeechStatus {
  models: ModelState[]
  /** Null when the helper couldn't say. */
  computer: Computer | null
}

function listen<T>(event: string, callback: (payload: T) => void): () => void {
  let unlisten: (() => void) | null = null
  let disposed = false
  void getCurrentWebviewWindow()
    .listen<T>(event, (e) => callback(e.payload))
    .then((u) => {
      if (disposed) u()
      else unlisten = u
    })
  return () => {
    disposed = true
    unlisten?.()
  }
}

export const speechApi = {
  status: () => invoke<SpeechStatus>('labiia_speech_status'),
  download: (model: string) => invoke<void>('labiia_speech_download', { model }),
  cancelDownload: () => invoke<void>('labiia_speech_cancel_download'),
  remove: (model: string) => invoke<void>('labiia_speech_remove', { model }),
  /** The next stretch of the recording. The samples go as they are: as JSON, an hour would take minutes. */
  sendAudio: (jobId: string, samples: Int16Array, first: boolean) =>
    invoke<void>('labiia_speech_audio', new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), {
      headers: { 'x-job': jobId, 'x-start': first ? '1' : '0' }
    }),
  run: (job: TranscriptionRequest) => invoke<TranscriptionResult>('labiia_speech_run', { job }),
  cancel: (jobId: string) => invoke<void>('labiia_speech_cancel', { jobId }),
  onDownloadProgress: (callback: (p: { model: string; received: number; total: number }) => void) =>
    listen('labiia-speech-download-progress', callback),
  onProgress: (callback: (p: TranscriptionProgress) => void) => listen('labiia-transcription-progress', callback)
}
