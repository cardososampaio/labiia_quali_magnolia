/** The example project commands (src-tauri/src/labiia/example_project.rs). */
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'

export interface ExampleStatus {
  /** Whether this program came with the example. */
  packaged: boolean
  /** Where the copies go. */
  folder: string
  /** The copy worked on last, if there is one. */
  copy: string | null
  /** The edition with videos and audio. */
  media: { published: boolean; size: number; copy: string | null }
}

export type ExampleEdition = 'base' | 'media'

export const exampleApi = {
  status: () => invoke<ExampleStatus>('labiia_example_status'),
  /** The path of the copy to open, made if there is none (or if a `fresh` one is asked for). */
  prepare: (edition: ExampleEdition, fresh = false) => invoke<string>('labiia_example_prepare', { edition, fresh }),
  download: () => invoke<void>('labiia_example_download'),
  cancelDownload: () => invoke<void>('labiia_example_cancel_download'),
  onProgress: (callback: (p: { received: number; total: number }) => void): (() => void) => {
    const listening = getCurrentWebviewWindow().listen<{ received: number; total: number }>('labiia-example-progress', (e) => callback(e.payload))
    return () => void listening.then((stop) => stop())
  }
}
