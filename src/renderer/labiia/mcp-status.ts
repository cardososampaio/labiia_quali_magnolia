/**
 * What the program knows about its connection with AI apps on this computer
 * (src-tauri/src/labiia/mcp_setup.rs, mcp_claude_code.rs, mcp_codex.rs, mcp_antigravity.rs), and how the AI
 * Assistance tab says it. Kept apart from the panel so the rules can be
 * tested without drawing it.
 */

export type Registration = 'notInstalled' | 'unreadable' | 'badSettings' | 'missing' | 'current' | 'otherProgram' | 'programMissing' | 'turnedOff'

export type AiApp = 'claude' | 'claudeCode' | 'codex' | 'antigravity'
export const AI_APPS: readonly AiApp[] = ['claude', 'claudeCode', 'codex', 'antigravity']

/** The commands that add and remove labiia_quali in each app's settings. */
export const COMMANDS: Record<AiApp, { add: string; remove: string }> = {
  claude: { add: 'mcp_add_to_claude_desktop', remove: 'mcp_remove_from_claude_desktop' },
  claudeCode: { add: 'mcp_add_to_claude_code', remove: 'mcp_remove_from_claude_code' },
  codex: { add: 'mcp_add_to_codex', remove: 'mcp_remove_from_codex' },
  antigravity: { add: 'mcp_add_to_antigravity', remove: 'mcp_remove_from_antigravity' }
}

export interface McpStatus {
  enabled: boolean
  listening: boolean
  listenError: 'bindFailed' | 'endpointWriteFailed' | null
  sameFolder: boolean
  endpointFound: boolean
  reachable: boolean
  claude: Registration
  claudeCode: Registration
  codex: Registration
  antigravity: Registration
  devBuild: boolean
  lastAppCall: string | null
}

export type Mark = 'ok' | 'problem' | 'pending'
export interface Step {
  key: string
  mark: Mark
  /** i18n key under labiia.mcp. */
  text: string
  values?: Record<string, string>
}

/** Each step between an app and this window, in the order a call goes
 *  through them. The last one is only known after a real call. */
export function steps(s: McpStatus, time: (iso: string) => string): Step[] {
  return [
    s.listening
      ? { key: 'service', mark: 'ok', text: 'step.serviceOn' }
      : { key: 'service', mark: 'problem', text: s.listenError === 'endpointWriteFailed' ? 'step.serviceNoAddress' : 'step.serviceOff' },
    !s.sameFolder
      ? { key: 'address', mark: 'problem', text: 'step.addressOtherFolder' }
      : s.endpointFound
        ? { key: 'address', mark: 'ok', text: 'step.addressFound' }
        : { key: 'address', mark: 'problem', text: 'step.addressMissing' },
    s.reachable ? { key: 'answers', mark: 'ok', text: 'step.answers' } : { key: 'answers', mark: 'problem', text: 'step.noAnswer' },
    s.lastAppCall
      ? { key: 'app', mark: 'ok', text: 'step.appReached', values: { time: time(s.lastAppCall) } }
      : { key: 'app', mark: 'pending', text: 'step.appPending' }
  ]
}

export interface AppRow {
  mark: Mark
  /** i18n key under labiia.mcp. */
  state: string
  /** The button that connects or repairs, if the app can be changed. */
  add: 'connect' | 'repair' | null
  remove: boolean
}

/** An app's line in the panel. An app that starts this program's connector
 *  still can't use it while AI apps are turned off here, so it only counts
 *  as connected when both are true. */
export function appRow(registration: Registration, enabled: boolean): AppRow {
  switch (registration) {
    case 'current':
      return enabled
        ? { mark: 'ok', state: 'state.current', add: null, remove: true }
        : { mark: 'pending', state: 'state.currentButOff', add: null, remove: true }
    case 'missing':
      return { mark: 'pending', state: 'state.missing', add: 'connect', remove: false }
    case 'turnedOff':
      return { mark: 'pending', state: 'state.turnedOff', add: 'connect', remove: true }
    case 'otherProgram':
    case 'programMissing':
      return { mark: 'problem', state: `state.${registration}`, add: 'repair', remove: true }
    case 'badSettings':
    case 'unreadable':
      return { mark: 'problem', state: `state.${registration}`, add: null, remove: false }
    case 'notInstalled':
      return { mark: 'pending', state: 'state.notInstalled', add: null, remove: false }
  }
}

/** The add and remove outcomes that have a message of their own. */
export const OUTCOMES: ReadonlySet<string> = new Set(['added', 'alreadyCurrent', 'removed', 'notPresent', 'notInstalled', 'settingsMissing', 'aliasMissing', 'badSettings', 'unreadableSettings', 'changedMeanwhile', 'verifyFailed', 'backupFailed', 'writeFailed', 'addedClaudeCode', 'removedNotAdded', 'notConfirmed'])

/** The message of an outcome. Claude Code changes its settings itself, so
 *  there is no copy of them to speak of. */
export const outcomeKey = (app: AiApp, code: string): string =>
  app === 'claudeCode' && code === 'added' ? 'addedClaudeCode' : OUTCOMES.has(code) ? code : 'failed'
