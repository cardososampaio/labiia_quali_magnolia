/**
 * The services in which an AI app does the work, instead of the program
 * calling a model: Claude Code and Antigravity, started by the program in
 * the background, and an app the researcher already has open and connected
 * (Claude Desktop, Antigravity, ChatGPT). The app takes each step of the
 * analysis through the connector (MCP) and hands its answer back; the
 * program keeps the method, the checks and the results (`hosted/`).
 *
 * The sign-in is the app's own: the program never sees or asks for it.
 */
import type { ServiceId } from './types'

/** Started by the program, one conversation per part of the analysis. */
export const STARTED_SERVICES = ['claude-code', 'antigravity'] as const
export type StartedService = (typeof STARTED_SERVICES)[number]
/** The apps' own names, for the reports. */
export const APP_NAMES: Record<StartedService, string> = { 'claude-code': 'Claude Code', antigravity: 'Antigravity' }
/** An app the researcher works in; it asks for the steps itself. */
export const CONNECTED_APP = 'connected-app'

export const isStarted = (service: ServiceId): service is StartedService => (STARTED_SERVICES as readonly string[]).includes(service)
export const isHosted = (service: ServiceId): boolean => service === CONNECTED_APP || isStarted(service)
