/**
 * The speech library (sherpa-onnx, compiled for this system), loaded from
 * `asr/` beside the helper. Only the calls the program makes are described.
 */
import { join } from 'path'

type Handle = object

export interface Samples {
  samples: Float32Array
  sampleRate: number
}

export interface Addon {
  createOfflineRecognizer(config: unknown): Handle
  createOfflineStream(recognizer: Handle): Handle
  acceptWaveformOffline(stream: Handle, wave: Samples): void
  decodeOfflineStream(recognizer: Handle, stream: Handle): void
  getOfflineStreamResultAsJson(stream: Handle): string
  createVoiceActivityDetector(config: unknown, bufferSeconds: number): Handle
  voiceActivityDetectorAcceptWaveform(vad: Handle, samples: Float32Array): void
  voiceActivityDetectorIsEmpty(vad: Handle): boolean
  voiceActivityDetectorFront(vad: Handle, external: boolean): { start: number; samples: Float32Array }
  voiceActivityDetectorPop(vad: Handle): void
  voiceActivityDetectorFlush(vad: Handle): void
  createSpeakerEmbeddingExtractor(config: unknown): Handle
  speakerEmbeddingExtractorCreateStream(extractor: Handle): Handle
  speakerEmbeddingExtractorComputeEmbedding(extractor: Handle, stream: Handle, external: boolean): Float32Array
  acceptWaveformOnline(stream: Handle, wave: Samples): void
  inputFinished(stream: Handle): void
}

export function loadAddon(): Addon {
  const path = process.env.LABIIA_ASR_ADDON ?? join(__dirname, 'asr', 'sherpa-onnx.node')
  return require(path) as Addon
}
