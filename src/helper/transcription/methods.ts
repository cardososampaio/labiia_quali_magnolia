/** The transcription requests (see engine.ts). The Rust side checks the request and fills in the folders. */
import { statfs } from 'fs/promises'
import { availableParallelism, totalmem } from 'os'
import { emit, register } from '../protocol'
import { cancel, speechThreads, stopTranscription, transcribe } from './engine'
import type { SpeechJob } from './job'

interface Request extends Omit<SpeechJob, 'threads'> {
  jobId: string
  modelsDir: string
}

export function registerTranscriptionMethods(): void {
  /** What says which model suits this computer, and whether it fits on the disk. */
  register('transcription.computer', async (params) => {
    const free = await statfs(String((params as { folder?: unknown } | null)?.folder ?? '')).then((s) => s.bavail * s.bsize, () => null)
    return { memory: totalmem(), cores: availableParallelism(), free }
  })
  register('transcription.run', async (params) => {
    const { jobId, modelsDir, ...job } = params as Request
    return transcribe(
      modelsDir, jobId, { ...job, threads: speechThreads() },
      (progress) => emit('labiia:transcription-progress', progress),
      undefined,
      (pid) => emit('labiia:transcription-started', { pid })
    )
  })
  register('transcription.cancel', (params) => cancel(String((params as { jobId?: unknown } | null)?.jobId ?? '')))
  process.on('exit', stopTranscription)
}
