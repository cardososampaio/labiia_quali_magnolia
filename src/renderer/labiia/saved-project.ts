/**
 * The project of a save request, with its file path. What the project keeps
 * beside the window's stores (the codes' history, the corpus preparation) is
 * found by who created it and when; a file from another program may say
 * neither, and is then found by its path. The window builds the saved project
 * without one and sends the path beside it: `filePath` for a save,
 * `currentFilePath` for Save As and a copy.
 */
export type SaveLike = { project?: any; filePath?: string; currentFilePath?: string }

export function savedProject(data: SaveLike): { creatingUserGUID?: string; creationDateTime?: string; filePath: string | null } {
  return { ...data.project, filePath: data.project?.filePath ?? data.filePath ?? data.currentFilePath ?? null }
}
