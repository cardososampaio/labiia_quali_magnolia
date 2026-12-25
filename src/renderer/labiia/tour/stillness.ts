/** Whether the computer is set to show less movement: the tour then shows each picture at its end. */
export const stillness = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
