/**
 * The text recognition thread: Tesseract.js's worker script, bundled.
 *
 * A thread's standard output is the helper's, which carries only the
 * protocol's messages, and Tesseract prints warnings there: they go to the
 * log instead, before it is loaded.
 */
const toLog = (...args: unknown[]): void => {
  process.stderr.write(args.map(String).join(' ') + '\n')
}
console.log = toLog
console.info = toLog
console.debug = toLog

require('tesseract.js/src/worker-script/node/index.js')
