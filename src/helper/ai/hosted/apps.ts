/**
 * The two apps the program starts in the background, Claude Code and
 * Antigravity: how a conversation is started, how its end is read and which
 * models it offers. Only the official program the person installed runs, as
 * it is, with the person's own sign-in there; the program never reads that
 * sign-in.
 *
 * What a conversation may do is as little as its app allows:
 * - Claude Code: no tool of its own (`--tools ""`), no other MCP server, no
 *   settings, memory or saved conversation;
 * - Antigravity: it has no switch for its own tools; the conversation works
 *   in an empty folder of its own and what needs a permission is refused,
 *   because nobody is there to give it. It keeps its conversations in its
 *   own history.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { callRust } from '../../protocol'
import type { StartedService } from '../providers/hosted'
import { AuthError, LimitError, ProviderError } from '../providers/errors'
import type { ModelInfo } from '../providers/models'
import type { ModelConfig } from '../providers/types'

/** The name of the connector inside the conversation. */
export const SERVER = 'labiia'

/** The program's file, or an `AuthError` that says it is not installed. */
export async function appPath(service: StartedService): Promise<string> {
  const found = await callRust<{ path?: unknown } | null>('ai.appPath', { service })
  if (typeof found?.path !== 'string' || !found.path) throw new AuthError(`${service}: app_not_found`, 'app_not_found')
  return found.path
}

/**
 * The environment of the conversation. The program may itself have been
 * started from one of these apps, whose variables would make the new
 * conversation behave as part of that one; and a key left in the environment
 * would be charged instead of the plan the person chose.
 */
export function cleanEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = new Set(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_GIT_BASH_PATH'])
  return Object.fromEntries(
    Object.entries(env).filter(([k]) => kept.has(k.toUpperCase()) || !/^(CLAUDE|ANTHROPIC_|GEMINI_|GOOGLE_API|ANTIGRAVITY_|AGY_|LABIIA_)/i.test(k))
  )
}

export interface Launch {
  args: string[]
  /** Given on stdin, so it is never in the list of processes. */
  stdin?: string
}

const EFFORT_ORDER: ModelConfig['effort'][] = ['low', 'medium', 'high', 'xhigh', 'max']

/** The effort nearest to the one asked among those the model has, lower first. */
export function nearestEffort(asked: ModelConfig['effort'], has: string[]): string | undefined {
  const at = EFFORT_ORDER.indexOf(asked)
  return [...EFFORT_ORDER.slice(0, at + 1).reverse(), ...EFFORT_ORDER.slice(at + 1)].find((e) => has.includes(e))
}

/** Writes what the conversation reads in its folder and says how to start it. */
export function launch(service: StartedService, cfg: ModelConfig, dir: string, prompt: string, connector: { node: string; script: string; port: number; token: string }, efforts: string[] = []): Launch {
  mkdirSync(dir, { recursive: true })
  const server = {
    command: connector.node,
    args: [connector.script],
    env: { LABIIA_STEPS_PORT: String(connector.port), LABIIA_STEPS_TOKEN: connector.token }
  }
  const config = JSON.stringify({ mcpServers: { [SERVER]: server } })
  if (service === 'claude-code') {
    const file = join(dir, 'mcp.json')
    writeFileSync(file, config, { mode: 0o600 })
    return {
      args: [
        '-p',
        ...(cfg.model && cfg.model !== DEFAULT_MODEL ? ['--model', cfg.model] : []),
        '--effort', cfg.effort,
        '--output-format', 'json',
        '--mcp-config', file,
        '--strict-mcp-config',
        '--tools', '',
        '--allowedTools', `mcp__${SERVER}__*`,
        '--setting-sources', '',
        '--no-session-persistence'
      ],
      stdin: prompt
    }
  }
  mkdirSync(join(dir, '.agents'), { recursive: true })
  writeFileSync(join(dir, '.agents', 'mcp_config.json'), config, { mode: 0o600 })
  const effort = nearestEffort(cfg.effort, efforts)
  return {
    args: [
      '-p', prompt,
      ...(cfg.model && cfg.model !== DEFAULT_MODEL ? ['--model', effort ? `${cfg.model}-${effort}` : cfg.model] : []),
      '--output-format', 'json',
      '--disable-slash-commands',
      '--no-server',
      '--settings', JSON.stringify({ permissions: { allow: [`mcp(${SERVER}/*)`] } })
    ]
  }
}

/** The app's own choice of model. */
export const DEFAULT_MODEL = 'default'

/** How a conversation ended, from its exit code and output. The output may
 *  quote the corpus: only a short code of ours leaves here. */
export function endedWith(service: StartedService, code: number | null, output: string): Error | null {
  let said = output
  let failed = code !== 0
  try {
    const r = JSON.parse(output.slice(output.indexOf('{'))) as Record<string, unknown>
    if (r.is_error === true || (typeof r.status === 'string' && r.status !== 'SUCCESS')) failed = true
    said = `${String(r.result ?? '')} ${String(r.error ?? '')} ${String(r.subtype ?? '')} ${String(r.api_error_status ?? '')}`
  } catch {
    // Not the report: the raw output is read, only to recognise the reason.
  }
  if (!failed) return null
  if (/usage limit|limit reached|hit your .{0,30}limit|quota|rate.?limit|too many requests|\b429\b|RESOURCE_EXHAUSTED/i.test(said)) return new LimitError(`${service}: usage_limit`)
  if (/not logged in|logged out|please (run )?.{0,20}log ?in|\/login|unauthori[sz]ed|invalid api key|authentication|oauth|\b401\b/i.test(said)) return new AuthError(`${service}: app_sign_in`, 'app_sign_in')
  if (/model/i.test(said) && /not (found|exist|available|supported)|invalid|unknown|issue with the selected/i.test(said)) return new ProviderError(`${service}: model_not_found`, { code: 'model_not_found' })
  return new ProviderError(`${service}: app_failed`, { code: 'app_failed' })
}

/** Runs the app once and gives its output; used for its lists and the test. */
export function runApp(path: string, args: string[], o: { timeoutMs: number; stdin?: string; cwd?: string }): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(path, args, { env: cleanEnv(process.env), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...(o.cwd ? { cwd: o.cwd } : {}) })
    let out = ''
    const add = (d: Buffer): void => void (out = (out + d.toString('utf8')).slice(-200_000))
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    child.stdin.on('error', () => undefined)
    child.stdin.end(o.stdin ?? '')
    const timer = setTimeout(() => child.kill(), o.timeoutMs)
    child.once('error', (e) => (clearTimeout(timer), reject(e)))
    child.once('close', (code) => (clearTimeout(timer), resolve({ code, out })))
  })
}

/** Claude Code answers to these names whatever the version of each model. */
const CLAUDE_MODELS: ModelInfo[] = [
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' }
]

/** `agy models` lists a model once per effort (`gemini-4-neon-high`): one
 *  line per model here, and the efforts each one has. */
export function antigravityModels(out: string): { models: ModelInfo[]; efforts: Record<string, string[]> } {
  const models: ModelInfo[] = []
  const efforts: Record<string, string[]> = {}
  for (const line of out.split(/\r?\n/)) {
    const [id, label] = line.split('\t').map((x) => x.trim())
    if (!id || !label || !/^[A-Za-z0-9._-]+$/.test(id)) continue
    const m = /^(.+)-(low|medium|high|xhigh|max)$/.exec(id)
    const base = m?.[1] ?? id
    if (!efforts[base]) {
      efforts[base] = []
      models.push({ id: base, label: m ? label.replace(/\s*\([^()]*\)$/, '') : label })
    }
    if (m) efforts[base].push(m[2]!)
  }
  return { models, efforts }
}

let knownEfforts: Record<string, string[]> | null = null

async function listAntigravity(): Promise<ModelInfo[]> {
  const { code, out } = await runApp(await appPath('antigravity'), ['models'], { timeoutMs: 30000 })
  const listed = antigravityModels(out)
  if (!listed.models.length) throw endedWith('antigravity', code || 1, out)
  knownEfforts = listed.efforts
  return listed.models
}

/** The context, in tokens, that Claude Code's report of a conversation gives
 *  the model that did it. A report may name a second, smaller model it used
 *  for its own needs: the one that read the most is the conversation's. */
export function reportedContext(output: string): number | null {
  try {
    const used = (JSON.parse(output.slice(output.indexOf('{'))) as { modelUsage?: Record<string, Record<string, unknown>> }).modelUsage
    const read = (m: Record<string, unknown>): number => ['inputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'].reduce((sum, k) => sum + (Number(m[k]) || 0), 0)
    const main = Object.values(used ?? {}).sort((a, b) => read(b) - read(a))[0]
    const tokens = Number(main?.contextWindow)
    return Number.isFinite(tokens) && tokens > 0 ? tokens : null
  } catch {
    return null
  }
}

/** What asks an app about itself; tests replace it. */
export const asking = { appPath, runApp }

/**
 * The context the person's Claude Code gives a model. It depends on the model
 * behind the name, on the version installed and on the plan, so it is asked
 * once per analysis, with a request that carries nothing of the project. Null
 * when it cannot be known: the usual size is assumed.
 */
export async function contextOf(service: StartedService, model: string): Promise<number | null> {
  if (service !== 'claude-code') return null
  try {
    const args = ['-p', ...(model && model !== DEFAULT_MODEL ? ['--model', model] : []), '--effort', 'low', '--output-format', 'json', '--strict-mcp-config', '--tools', '', '--setting-sources', '', '--no-session-persistence']
    const { code, out } = await asking.runApp(await asking.appPath(service), args, { timeoutMs: 60_000, stdin: 'Answer only OK.' })
    return code === 0 ? reportedContext(out) : null
  } catch {
    return null
  }
}

/** The efforts a model of Antigravity has; read once. */
export async function effortsOf(service: StartedService, model: string): Promise<string[]> {
  if (service !== 'antigravity') return []
  if (!knownEfforts) await listAntigravity().catch(() => undefined)
  return knownEfforts?.[model] ?? []
}

export async function appModels(service: StartedService): Promise<ModelInfo[]> {
  if (service === 'antigravity') return listAntigravity()
  await appPath(service)
  return CLAUDE_MODELS
}

/** Whether the app is signed in, without spending the person's plan. */
export async function checkSignIn(service: StartedService): Promise<void> {
  const path = await appPath(service)
  if (service === 'antigravity') return void (await listAntigravity())
  const { out } = await runApp(path, ['auth', 'status'], { timeoutMs: 30000 })
  if (!/"loggedIn"\s*:\s*true/.test(out)) throw new AuthError(`${service}: app_sign_in`, 'app_sign_in')
}
