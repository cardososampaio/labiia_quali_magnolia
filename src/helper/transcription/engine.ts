/**
 * Transcription: one recording at a time, in a process of its own (see
 * asr-worker.ts), with the models the program downloaded. Nothing here uses
 * the network, and no sound leaves the computer.
 */
import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { createInterface } from 'readline'
import { availableParallelism } from 'os'
import type { TranscriptionProgress, TranscriptionResult, TranscriptionStage } from '../../renderer/labiia/transcription/protocol'
import type { SpeechJob, SpeechMessage } from './job'

let running: { jobId: string; child: ChildProcess; cancelled: boolean } | null = null

/** Enough to be quick; more than this gains little and leaves the computer sluggish. */
export const speechThreads = (cores = availableParallelism()): number => Math.max(1, Math.min(4, Math.floor(cores / 2) || 1))

/** How much of the whole each stage takes: between what was measured with the small models and with the large ones. */
const STAGES: Record<TranscriptionStage, [from: number, to: number]> = { listening: [0, 0.05], voices: [0.05, 0.35], reading: [0.35, 1] }
const WITHOUT_VOICES: Record<TranscriptionStage, [from: number, to: number]> = { listening: [0, 0.08], voices: [0.08, 0.08], reading: [0.08, 1] }

/** What a failure of the speech process means, as the window explains it. */
export function failureCode(detail: string, code: number | null): string {
  if (/bad_alloc|out of memory|failed to allocate|memory/i.test(detail)) return 'speech-memory'
  if (/Cannot find module|ERR_DLOPEN|dlopen|specified module/i.test(detail)) return `speech-library: ${detail.slice(0, 300)}`
  return `speech-engine: ${detail.trim().slice(-300) || `exit ${code}`}`
}

export function transcribe(
  modelsDir: string,
  jobId: string,
  job: SpeechJob,
  onProgress: (progress: TranscriptionProgress) => void,
  script = join(__dirname, 'asr-worker.cjs'),
  /** The process that reads was started; the Rust side keeps the system from slowing it down. */
  onStart: (pid: number) => void = () => {}
): Promise<TranscriptionResult> {
  if (running) return Promise.reject(new Error('speech-busy'))
  if (!existsSync(join(modelsDir, job.folder, job.kind === 'tinyasr' ? 'model.tzf' : 'tokens.txt'))) return Promise.reject(new Error('speech-no-model'))
  const child = spawn(process.execPath, [script], { cwd: modelsDir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  const mine = { jobId, child, cancelled: false }
  running = mine
  if (child.pid) onStart(child.pid)
  const spans = job.speakers === 'none' ? WITHOUT_VOICES : STAGES
  return new Promise<TranscriptionResult>((resolve, reject) => {
    let result: TranscriptionResult | null = null
    let error = ''
    let noise = ''
    let readingSince = 0
    let said = 0
    let text: string[] = []
    createInterface({ input: child.stdout! }).on('line', (line) => {
      let message: SpeechMessage
      try { message = JSON.parse(line) as SpeechMessage } catch { return }
      if ('result' in message) { result = message.result; return }
      if ('error' in message) { error = message.error; return }
      const { stage, done } = message
      if (message.text) text.push(message.text)
      if (stage === 'reading' && !readingSince) readingSince = Date.now()
      const now = Date.now()
      if (now - said < 500 && done < 1) return
      said = now
      const [from, to] = spans[stage]
      const elapsed = (now - readingSince) / 1000
      onProgress({
        jobId, stage,
        progress: from + (to - from) * done,
        ...(stage === 'reading' && done > 0.01 && elapsed > 5 ? { remaining: (elapsed * (1 - done)) / done } : {}),
        ...(text.length > 0 ? { text: text.join(' ') } : {})
      })
      text = []
    })
    // The library writes its warnings here; only the end matters, to say why it stopped.
    child.stderr!.on('data', (data: Buffer) => { noise = (noise + data.toString('utf-8')).slice(-4000) })
    child.stdin!.on('error', () => {})
    child.on('error', (e) => { error = e.message })
    child.on('close', (code) => {
      if (running === mine) running = null
      if (mine.cancelled) reject(new Error('speech-cancelled'))
      else if (result) resolve(result)
      else reject(new Error(failureCode(error || noise, code)))
    })
    child.stdin!.write(JSON.stringify(job) + '\n')
  })
}

export function cancel(jobId: string): void {
  if (running?.jobId !== jobId) return
  running.cancelled = true
  running.child.kill('SIGKILL')
}

/** Nothing the helper started outlives it. */
export function stopTranscription(): void {
  running?.child.kill('SIGKILL')
}
