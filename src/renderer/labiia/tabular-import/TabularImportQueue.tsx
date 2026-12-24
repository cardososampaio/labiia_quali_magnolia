/**
 * Spreadsheets and corpora waiting for the import assistant. Every way of
 * importing (the Start menu, a drop on the window or on a folder) queues them
 * here; several files go through the assistant one at a time.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import type { ImportedFile } from '../../models/types'
import { useDocumentStore } from '../../stores/document-store'
import { isOpenProjectPath, useProjectStore } from '../../stores/project-store'
import { canEditProject } from './attributes'
import { releaseTable } from './reader'
import { TabularImportWizard } from './TabularImportWizard'

interface Waiting {
  id: number
  name: string
  extension: string
  content: string
  sheetToken: string
  folderGuid?: string
  /** The project that was open when the file was chosen. */
  project: { created: string | undefined; path: string | null }
}

export const useTabularImports = create<{ waiting: Waiting[] }>(() => ({ waiting: [] }))

let sequence = 0

/** Takes a file read for import if it is a spreadsheet or a corpus. */
export function queueTabularImport(file: ImportedFile, folderGuid?: string): boolean {
  if (file.error !== undefined || !file.sheetToken) return false
  const { name, extension, content, sheetToken } = file
  const { creationDateTime: created, filePath: path } = useProjectStore.getState()
  useTabularImports.setState((s) => ({
    waiting: [...s.waiting, { id: ++sequence, name, extension, content, sheetToken, folderGuid, project: { created, path } }]
  }))
  return true
}

export function TabularImportQueue({ onImported }: { onImported: () => void }) {
  const head = useTabularImports((s) => s.waiting[0])
  const created = useProjectStore((s) => s.creationDateTime)
  const path = useProjectStore((s) => s.filePath)
  // Files chosen for a project that was since closed are dropped: they would
  // go into whatever is open now.
  useEffect(() => {
    const { waiting } = useTabularImports.getState()
    const gone = waiting.filter((w) => w.project.created !== created || !isOpenProjectPath(w.project.path))
    if (gone.length === 0) return
    for (const w of gone) void releaseTable(w.sheetToken)
    useTabularImports.setState({ waiting: waiting.filter((w) => !gone.includes(w)) })
  }, [created, path])
  if (!head) return null
  const close = (imported: boolean): void => {
    useTabularImports.setState((s) => ({ waiting: s.waiting.filter((w) => w.id !== head.id) }))
    void releaseTable(head.sheetToken)
    if (imported) onImported()
  }
  const asDocument = (): void => {
    if (!canEditProject()) return
    const guid = useDocumentStore.getState().addSource(head.name, head.content)
    if (head.folderGuid) useDocumentStore.getState().moveSourceToFolder(guid, head.folderGuid)
    close(true)
  }
  return (
    <TabularImportWizard
      key={head.id}
      file={head}
      folderGuid={head.folderGuid}
      onClose={close}
      onImportAsDocument={head.extension === 'txt' ? asDocument : undefined}
    />
  )
}
