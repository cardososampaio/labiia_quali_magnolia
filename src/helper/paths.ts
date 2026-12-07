/**
 * Folders the helper works in, given on its command line by the Rust side:
 *
 *   --resources <folder that contains lexical/>
 *   --data      <user-data folder, e.g. %APPDATA%\labiia_quali>
 *   --app-version <version of the app that started the helper>
 *   --dev       (flag) the app is a development build
 *
 * The lexical engine was written for Electron, which supplied these folders
 * through `app.getPath`; `electron-shim.ts` answers from here instead.
 */
import { tmpdir } from 'os'
import { join } from 'path'

export const paths = {
  /** Folder holding `lexical/` (R scripts, dictionaries, stopword lists). */
  resourcesDir: join(process.cwd(), 'resources'),
  /** The user's data folder: corpus cache and the Rscript path chosen in Preferences. */
  dataDir: join(tmpdir(), 'labiia_quali'),
  tempDir: tmpdir(),
  /** Version of the app, for the User-Agent of services that ask for it. */
  appVersion: 'dev',
  /** True when the app is a development build. */
  dev: false
}

export function configurePaths(argv: string[]): void {
  paths.dev = argv.includes('--dev')
  for (let i = 0; i < argv.length - 1; i++) {
    if (argv[i] === '--resources') paths.resourcesDir = argv[i + 1]
    if (argv[i] === '--data') paths.dataDir = argv[i + 1]
    if (argv[i] === '--app-version' && /^[0-9A-Za-z.+-]{1,40}$/.test(argv[i + 1])) paths.appVersion = argv[i + 1]
  }
  // The engine looks for `<resourcesPath>/lexical` when packaged.
  ;(process as { resourcesPath?: string }).resourcesPath = paths.resourcesDir
}
