/** Cases being dragged: a JSON list of `{ guid, name }`. */
export const CASES_DRAG_TYPE = 'application/x-labiia-cases'

export function draggedCaseGuids(data: DataTransfer): string[] {
  try {
    const parsed: unknown = JSON.parse(data.getData(CASES_DRAG_TYPE))
    return Array.isArray(parsed) ? parsed.flatMap((c) => (typeof c?.guid === 'string' ? [c.guid] : [])) : []
  } catch {
    return []
  }
}
