/** Shows what of the records is open. Each screen is loaded the first time it
 *  is used, and closes with the project it was opened on. */
import { Suspense, lazy, useEffect } from 'react'
import { isOpenProjectPath, useProjectStore } from '../../stores/project-store'
import { useLabiiaState } from '../state/store'
import { closeRecordsTable, closeRecordWindows, useRecordsUi } from './records-store'

const RecordForm = lazy(() => import('./RecordForm').then((m) => ({ default: m.RecordForm })))
const RecordTypeDialog = lazy(() => import('./RecordTypeDialog').then((m) => ({ default: m.RecordTypeDialog })))
const RecordsTableDialog = lazy(() => import('./RecordsTableDialog').then((m) => ({ default: m.RecordsTableDialog })))

export function RecordsHost() {
  const form = useRecordsUi((s) => s.form)
  const types = useRecordsUi((s) => s.types)
  const table = useRecordsUi((s) => s.table)
  // The table of the type asked for; of the first one when none was, or it is gone.
  const tableType = useLabiiaState((s) =>
    table ? (s.data.recordTypes.find((t) => t.guid === table.typeGuid) ?? s.data.recordTypes[0])?.guid : undefined)

  useEffect(() => useProjectStore.subscribe((now, before) => {
    // A first save or Save As gives the same project another path.
    const another = now.filePath !== before.filePath && !isOpenProjectPath(before.filePath)
    if (another || now.creationDateTime !== before.creationDateTime) closeRecordWindows()
  }), [])

  return (
    <Suspense fallback={null}>
      {table && tableType && <RecordsTableDialog key={table.typeGuid ?? ''} typeGuid={tableType} onClose={closeRecordsTable} />}
      {form && <RecordForm key={form.key} form={form} />}
      {types && <RecordTypeDialog key={types.key} typeGuid={types.typeGuid} then={types.then} />}
    </Suspense>
  )
}
