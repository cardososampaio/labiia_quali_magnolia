// The records the program keeps in `programa/` of a thematic analysis while
// it runs. The model reads them and cannot write them, so they show what
// happened (blocks closed, quotations per block, when each map was read),
// not what the model says happened. Rust accepts only the names below.

import { callRust } from '../protocol'

export type ProgramRecord = 'blocos-estado.jsonl' | 'cobertura.md' | 'trilha-independencia.md' | 'dados-do-dossie.md'

/** Replaces `programa/<name>` of analysis `runId` with `text`. */
export async function writeProgramFile(runId: string, name: ProgramRecord, text: string): Promise<void> {
  await callRust('ai.program.write', { id: runId, path: `programa/${name}`, text })
}

/** Writes to one record wait for the one before: two conversations (the main
 *  analyst and the rival) add to the same record, and a line must not be lost
 *  between one's read and the other's write. */
const queues = new Map<string, Promise<unknown>>()

/** Adds `line` to the end of `programa/<name>` of analysis `runId`. */
export function appendProgramLine(runId: string, name: ProgramRecord, line: string): Promise<void> {
  const key = `${runId}/${name}`
  const run = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const current = (await readWhole(runId, `programa/${name}`)) ?? ''
    await writeProgramFile(runId, name, current + line + '\n')
  })
  queues.set(key, run)
  return run
}

/** The whole text of a file of the analysis as the program sees it, or
 *  `null` when it does not exist or cannot be read. */
export async function readWhole(runId: string, path: string): Promise<string | null> {
  try {
    const reply = await callRust<{ text: string } | null>('ai.workspace.readAll', { id: runId, path })
    return typeof reply?.text === 'string' ? reply.text : null
  } catch {
    return null
  }
}
