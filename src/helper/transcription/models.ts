/**
 * How each kind of model is opened. Paths are relative to the models' folder,
 * where the speech process runs: the library can't open a path with accents
 * on Windows, and a person's folder may have them.
 */
import type { SpeechLanguage } from '../../renderer/labiia/transcription/protocol'

export type ModelKind = 'transducer' | 'nemo-transducer' | 'nemo-ctc' | 'canary' | 'cohere'

export function recognizerConfig(folder: string, kind: ModelKind, language: SpeechLanguage, threads: number): unknown {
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
