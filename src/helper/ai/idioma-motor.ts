/**
 * The language each running analysis is in. Two analyses may run at the same
 * time in different languages, so it goes with the work, not with the helper.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { definirIdioma, type Idioma } from './idioma'
import { EN } from './textos/en'
import { ES } from './textos/es'

const atual = new AsyncLocalStorage<Idioma>()
definirIdioma(() => atual.getStore() ?? 'pt', { es: ES, en: EN })

/** Runs `f`, and everything it waits for, in one language. */
export const noIdioma = <T>(i: Idioma, f: () => T): T => atual.run(i, f)
