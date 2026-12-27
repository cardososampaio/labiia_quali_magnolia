/**
 * How much text a model takes, as every engine and the window's estimate
 * size it. Pure, so the window imports it too and its numbers match the
 * engines'.
 */

/** Analyses in progress at the same time, at most: the window says so before
 *  the engine refuses one more. */
export const MAX_RUNS = 2

/** A model's context when the service does not say it. */
export const DEFAULT_CONTEXT_TOKENS = 200_000
/**
 * An Ollama model's context when its listing does not say it. Ollama itself
 * would use its own small default and drop the start of a long request
 * without a word, so this number is always sent as `num_ctx`.
 */
export const OLLAMA_DEFAULT_CONTEXT_TOKENS = 32_768
/** An app the researcher works in: its conversation already has some of its
 *  context used, and the program does not know how much. */
export const CONNECTED_APP_CONTEXT_TOKENS = 100_000
/** Characters per token, to estimate a request when the service gives no usage. */
export const CHARS_PER_TOKEN = 3.5
/** Share of the model's context one anonymisation chunk may fill. */
export const ANON_CONTEXT_SHARE = 0.25

/** The context, in tokens, a request to this model is sized for. */
export function contextTokensOf(model: { service: string; contextTokens?: number }): number {
  if (typeof model.contextTokens === 'number' && Number.isFinite(model.contextTokens) && model.contextTokens > 0) return model.contextTokens
  if (model.service === 'connected-app') return CONNECTED_APP_CONTEXT_TOKENS
  return model.service === 'ollama' ? OLLAMA_DEFAULT_CONTEXT_TOKENS : DEFAULT_CONTEXT_TOKENS
}

/** Characters of corpus one anonymisation call carries at most. */
export function anonymizeBudget(model: { service: string; contextTokens?: number }): number {
  return Math.floor(contextTokensOf(model) * ANON_CONTEXT_SHARE * CHARS_PER_TOKEN)
}
