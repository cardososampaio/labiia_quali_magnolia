/**
 * How each kind of model is opened, and what it reads. Paths are relative to the models' folder,
 * where the speech process runs: the library can't open a path with accents
 * on Windows, and a person's folder may have them.
 */
import { SPEECH_RATE, type SpeechLanguage, type SpokenWord } from '../../renderer/labiia/transcription/protocol'
import { loadSmallModel, type Addon, type SmallModel } from './addon'
import type { Span } from './blocks'
import type { SpeechJob } from './job'
import { toWords, type ModelResult } from './words'

/** The kinds sherpa-onnx opens. */
type SherpaKind = 'transducer' | 'nemo-transducer' | 'nemo-ctc' | 'canary' | 'cohere'
export type ModelKind = SherpaKind | 'tinyasr'

export function recognizerConfig(folder: string, kind: SherpaKind, language: SpeechLanguage, threads: number): unknown {
  const modelConfig = { tokens: `${folder}/tokens.txt`, numThreads: threads, provider: 'cpu', debug: false }
  const parts = { encoder: `${folder}/encoder.onnx`, decoder: `${folder}/decoder.onnx` }
  switch (kind) {
    case 'transducer':
      return { modelConfig: { ...modelConfig, transducer: { ...parts, joiner: `${folder}/joiner.onnx` } } }
    case 'nemo-transducer':
      return { modelConfig: { ...modelConfig, modelType: 'nemo_transducer', transducer: { ...parts, joiner: `${folder}/joiner.onnx` } } }
    case 'nemo-ctc':
      return { modelConfig: { ...modelConfig, nemoCtc: { model: `${folder}/model.onnx` } } }
    case 'canary':
      return { modelConfig: { ...modelConfig, canary: { ...parts, srcLang: language, tgtLang: language, usePnc: 1 } } }
    case 'cohere':
      return { modelConfig: { ...modelConfig, cohereTranscribe: { ...parts, language, usePunct: 1, useItn: 1 } } }
  }
}

/** Reads the words of one block of speech, timed in the whole recording. */
export type Reader = (samples: Float32Array, span: Span) => SpokenWord[]

export function openReader(addon: Addon, job: SpeechJob, openSmall: (path: string, threads: number) => SmallModel = loadSmallModel): Reader {
  if (job.kind === 'tinyasr') {
    const model = openSmall(`${job.folder}/model.tzf`, job.threads)
    return (samples, span) => model.read(samples, job.language).map((w) => ({
      text: w.text,
      start: Math.min(span.end, span.start + w.start),
      end: Math.min(span.end, span.start + w.end)
    }))
  }
  const recognizer = addon.createOfflineRecognizer(recognizerConfig(job.folder, job.kind, job.language, job.threads))
  return (samples, span) => {
    const stream = addon.createOfflineStream(recognizer)
    addon.acceptWaveformOffline(stream, { samples, sampleRate: SPEECH_RATE })
    addon.decodeOfflineStream(recognizer, stream)
    return toWords(JSON.parse(addon.getOfflineStreamResultAsJson(stream)) as ModelResult, span.start, span.end)
  }
}
