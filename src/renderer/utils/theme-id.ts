/** The themes Magnolia offers. Magnolia is the new-install default
 *  (Magnolia Dark when the OS reports prefers-color-scheme: dark, per
 *  apply-theme.ts). */
// labiia_quali adds its Windows look (labiia/labiia-shell.css) and makes it the default.
export const THEME_IDS = ['windows', 'windows-dark', 'magnolia', 'magnolia-dark', 'high-contrast'] as const

export type ThemeId = (typeof THEME_IDS)[number]

export const DEFAULT_THEME: ThemeId = 'windows'

/** A saved theme id, or the closest theme Magnolia still offers: a theme
 *  since removed opens in the Magnolia theme of the same lightness, dark
 *  for one whose id ends in "dark" (as every removed dark theme's did). */
export function normaliseThemeId(value: unknown): ThemeId {
  if ((THEME_IDS as readonly unknown[]).includes(value)) return value as ThemeId
  // labiia_quali: a removed dark theme opens in the Windows dark look.
  return typeof value === 'string' && /(^|-)dark$/.test(value) ? 'windows-dark' : DEFAULT_THEME
}
