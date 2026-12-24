/** The coders' names, numbered where two share one, so each can be told apart. */
export function coderNames(coders: readonly { label: string }[]): string[] {
  const count = new Map<string, number>()
  for (const c of coders) count.set(c.label, (count.get(c.label) ?? 0) + 1)
  return coders.map((c, i) => (count.get(c.label)! > 1 ? `${c.label} (${i + 1})` : c.label))
}
