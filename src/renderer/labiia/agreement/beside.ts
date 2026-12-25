/**
 * Where to read a coder's project from. The example project names the other
 * coders' files without a folder, because each person's Documents folder is
 * different: a bare name is looked for beside the open project.
 */
export function coderFilePath(path: string, openProject: string | null | undefined): string {
  if (!openProject || /[/\\]/.test(path)) return path
  const folder = openProject.match(/^.*[/\\]/)?.[0]
  return folder ? folder + path : path
}
