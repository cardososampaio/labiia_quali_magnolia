/**
 * Exports made in a window that doesn't hold the project (codebook, memos,
 * logbook, query results) hide what the main window says is marked. The
 * marks travel between the windows in memory and are stored nowhere.
 */
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useCodeStore } from '../../stores/code-store'
import { useLabiiaState } from '../state/store'
import { localSnapshot, setMarksProbe, setSnapshotProvider } from './ask'
import { hasMarks, type MaskSnapshot } from './snapshot'

const REQUEST = 'labiia-mask-request'
const REPLY = 'labiia-mask-reply'
const MAIN = 'main'

interface Reply { id: string; snapshot?: MaskSnapshot | null; error?: string }

/** Long enough to read the pages of marked PDFs; without an answer nothing is exported. */
const WAIT = 30_000

async function askMain(from: string): Promise<MaskSnapshot | null> {
  const id = crypto.randomUUID()
  let settle: (reply: Reply) => void = () => {}
  const answered = new Promise<Reply>((resolve) => { settle = resolve })
  const stop = await listen<Reply>(REPLY, (e) => { if (e.payload.id === id) settle(e.payload) }, { target: from })
  const timer = setTimeout(() => settle({ id, error: 'timeout' }), WAIT)
  try {
    await emitTo(MAIN, REQUEST, { from, id })
    const reply = await answered
    if (reply.error !== undefined || reply.snapshot === undefined) throw new Error(reply.error)
    return reply.snapshot
  } finally {
    clearTimeout(timer)
    stop()
  }
}

/** Called once by every window as it starts. */
export function installMaskWindows(): void {
  const label = getCurrentWindow().label
  if (label !== MAIN) {
    setSnapshotProvider(() => askMain(label))
    return
  }
  setMarksProbe(() => hasMarks(useCodeStore.getState().codes, useLabiiaState.getState().data.redaction))
  void listen<{ from: string; id: string }>(REQUEST, (e) => {
    const { from, id } = e.payload
    void localSnapshot().then(
      (snapshot) => emitTo(from, REPLY, { id, snapshot }),
      (error) => emitTo(from, REPLY, { id, error: String(error) })
    )
  }, { target: MAIN })
}
