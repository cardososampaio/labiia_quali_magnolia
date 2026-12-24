/**
 * The helper's AI requests: analysis runs (start, pause, resume, cancel),
 * the models of a service, a connection test, the OpenCode Go usage, one
 * answer to one message (`ai.complete`) and the development probe of the
 * ChatGPT tool format.
 * Errors reach the app as their short, key-free message.
 */
import { paths } from '../paths'
import { register } from '../protocol'
import { connectedStep } from './hosted'
import { completeText } from './complete-text'
import { listModels, testConnection } from './providers/models'
import { goUsage } from './providers/opencode-go'
import { probeChatgptTools } from './providers/probe'
import { cancelRun, pauseAll, pauseRun, resumeRun, startRun } from './run'
import { SERVICE_PRESETS } from './providers/presets'
import type { ServiceId } from './providers/types'

function serviceOf(params: unknown): ServiceId {
  const service = (params as { service?: unknown } | null)?.service
  if (typeof service !== 'string' || !Object.hasOwn(SERVICE_PRESETS, service)) throw new Error('unknown-service')
  return service as ServiceId
}

const text = (params: unknown, name: string): string | undefined => {
  const value = (params as Record<string, unknown> | null)?.[name]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function runId(params: unknown): string {
  const id = text(params, 'id')
  if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error('invalid-id')
  return id
}

export function registerAiMethods(): void {
  // Analysis runs: `ai.run` answers at once; progress comes as `ai:run-progress`.
  register('ai.run', (p) => startRun(p))
  register('ai.pause', (p) => pauseRun(runId(p)))
  register('ai.resume', (p) => resumeRun(runId(p)))
  register('ai.cancel', (p) => cancelRun(runId(p)))
  register('ai.pauseAll', () => pauseAll())
  register('ai.listModels', (p) => listModels(serviceOf(p)))
  register('ai.testConnection', (p) => testConnection(serviceOf(p), text(p, 'model')))
  register('ai.goUsage', () => goUsage())
  // A step of the analysis in progress, for an app connected to the program.
  register('ai.step', (p) => connectedStep(p))
  register('ai.complete', (p) => completeText(p))
  // Only a helper started by a development build (`--dev`) offers the probe.
  if (paths.dev) register('ai.probeChatgptTools', (p) => probeChatgptTools(text(p, 'model')))
}
