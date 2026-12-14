/**
 * Requests that carry a service key, a sign-in token or research text never
 * follow a redirect. When Node's fetch follows one to another address it
 * keeps custom headers such as Anthropic's `x-api-key`, and on 307 or 308
 * it sends the body again, so the key or the corpus could reach a
 * destination the researcher never chose. None of the services needs a
 * redirect for these calls; one ends the call with `redirect_refused`,
 * before anything is sent to the new address.
 */
import { ProviderError } from './errors'

/** The request options with redirects left unfollowed. */
export function noRedirect(init: RequestInit = {}): RequestInit {
  return { ...init, redirect: 'manual' }
}

/** Whether the answer asks to go elsewhere. */
export function isRedirect(res: Response): boolean {
  return res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)
}

/** Ends the call when the answer is a redirect. */
export function refuseRedirect(service: string, res: Response): void {
  if (isRedirect(res)) {
    throw new ProviderError(`${service}: HTTP ${res.status} redirect_refused`, { status: res.status, code: 'redirect_refused' })
  }
}
