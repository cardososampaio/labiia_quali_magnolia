/**
 * The credential of a service, asked of the app for each call: Rust keeps it
 * in the system vault and refreshes the ChatGPT token. Never log it.
 */
import { callRust } from '../../protocol'
import type { ServiceId } from './types'
import { AuthError, ProviderError, safeCode } from './errors'

export async function credential(service: ServiceId): Promise<string> {
  let token: string | null | undefined
  try {
    token = (await callRust<{ token: string | null }>('ai.token', { service }))?.token
  } catch (err) {
    const code = safeCode(err instanceof Error ? err.message.replace(/\s+/g, '_') : undefined) ?? 'token_unavailable'
    if (code === 'app-exited' || code.startsWith('timeout')) throw new ProviderError(`${service}: ${code}`, { code })
    throw new AuthError(`${service}: ${code}`, code)
  }
  if (!token) throw new AuthError(`${service}: missing_credential`, 'missing_credential')
  return token
}
