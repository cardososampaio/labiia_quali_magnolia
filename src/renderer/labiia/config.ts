/**
 * Settings that make this build the labiia_quali distribution of Magnolia.
 *
 * Kept in one file of our own so a new Magnolia release merges with as few
 * conflicts as possible: Magnolia's files only import these constants.
 */

/** Automatic updates stay off until labiia_quali publishes signed update
 *  manifests of its own; otherwise the program would look for Magnolia's
 *  releases and offer to replace itself with Magnolia. The Rust side has the
 *  same switch in `src-tauri/src/updater.rs`. */
export const UPDATES_ENABLED = false

/** Whether this is the Microsoft Store's version (src-tauri/src/windows.rs).
 *  The Store only accepts contributions made through a payment service it
 *  recognises (policy 10.8.2), and a Pix key is not one: that version does
 *  not ask for them. */
export const STORE_VERSION = (globalThis as { __LABIIA_STORE__?: boolean }).__LABIIA_STORE__ === true

/** Where content written by an AI is reported to labiia_quali. */
export const AI_REPORT_URL = 'https://github.com/cardososampaio/labiia_quali_magnolia/issues/new'

const MANUAL_ROOT = 'https://cardososampaio.github.io/labiia_quali/manual/'

/** The user manual in the interface's language; a language without its own
 *  manual reads the English one. */
export function manualUrl(language: string): string {
  const base = language.toLowerCase().split('-')[0]
  return MANUAL_ROOT + (base === 'pt' ? '' : base === 'es' ? 'es/' : 'en/') + 'index.html'
}

/** The Pix key that receives contributions to labiia_quali. */
export const PIX_KEY = 'cardososampaio@gmail.com'

/** Who receives them, named on the screen in place of the key. */
export const PIX_RECIPIENT = 'Rafael Cardoso Sampaio (UFPE)'

export const PRODUCT_NAME = 'labiia_quali'

/** The language of preferences saved without one: until 0.4 the program
 *  opened in Brazilian Portuguese unless another language was chosen. */
export const LANGUAGE_BEFORE_CHOICE = 'pt-BR'

/** Languages offered in Preferences: the ones labiia_quali's own screens
 *  (lexical analyses, codebook import, Start menu…) are written in. */
export const OFFERED_LANGUAGES = ['pt-BR', 'es', 'en'] as const
export type OfferedLanguage = (typeof OFFERED_LANGUAGES)[number]

/** The offered language for a computer's list of languages. Only the first
 *  counts, since it is the one the computer is set to: any Portuguese opens
 *  in Brazilian Portuguese, any Spanish in Spanish, everything else in
 *  English. */
export function offeredSystemLanguage(systemLanguages: readonly string[]): OfferedLanguage {
  const base = (systemLanguages[0] ?? '').toLowerCase().split(/[-_]/)[0]
  return base === 'pt' ? 'pt-BR' : base === 'es' ? 'es' : 'en'
}
