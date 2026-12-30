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

const MANUAL_ROOT = 'https://cardososampaio.github.io/labiia_quali/manual/'

export const SITE_URL = 'https://cardososampaio.github.io/labiia_quali/'
export const VIDEO_URL = 'https://www.youtube.com/watch?v=QVVkoND5OUU'

/** A page of the user manual, with its section, in the interface's language;
 *  a language without its own manual reads the English one. Pages and the
 *  sections linked from the program have the same names in all of them. */
export function manualUrl(language: string, page = 'index.html'): string {
  const base = language.toLowerCase().split('-')[0]
  return MANUAL_ROOT + (base === 'pt' ? '' : base === 'es' ? 'es/' : 'en/') + page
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
