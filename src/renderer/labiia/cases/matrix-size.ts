/**
 * A matrix by case can have hundreds of rows, and each cell is a text box.
 * Past a size the groups start folded, so the matrix opens at once and the
 * reader opens the ones they want.
 */
import { buildDisplayRows, type FrameworkMatrixConfig, type SummaryData } from '../../components/Analysis/framework-matrix-model'

/** Cells drawn without a wait on an ordinary computer. */
const COMFORTABLE_CELLS = 1000

/** The groups to fold: those folded already, and, in a large matrix, all. */
export function foldedWhenLarge(data: SummaryData, config: FrameworkMatrixConfig): string[] {
  const rows = buildDisplayRows(data, config)
  if (rows.length * Math.max(1, config.codeGuids.length) <= COMFORTABLE_CELLS) return config.collapsed
  return [...new Set([...config.collapsed, ...rows.filter((r) => r.isGroup).map((r) => r.path)])]
}
