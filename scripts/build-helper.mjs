#!/usr/bin/env node
// Bundles labiia_quali's Node helper (src/helper) into CommonJS files:
//
//   helper/dist/labiia-helper.cjs   the program the app starts
//   helper/dist/lexical-worker.cjs  the lexical engine's background thread
//   helper/dist/ocr-worker.cjs      the text recognition thread
//   helper/dist/asr-worker.cjs      the speech process
//   helper/dist/asr/                the speech libraries for this system (scripts/fetch-asr-runtime.mjs,
//                                  scripts/build-speech-addon.mjs)
//   helper/dist/agent-steps.cjs     the connector of the AI apps the program starts
//   helper/dist/ocr-core/           Tesseract compiled to WebAssembly, with its licences
//
// The engine was written for Electron: `electron` is replaced by
// src/helper/electron-shim.ts, and electron-vite's `?modulePath` import of
// the worker becomes the path of lexical-worker.cjs next to the bundle.
import { build } from 'esbuild'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { copyFileSync, mkdirSync } from 'fs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'helper', 'dist')
mkdirSync(out, { recursive: true })

const modulePath = {
  name: 'module-path',
  setup(b) {
    b.onResolve({ filter: /\?modulePath$/ }, (args) => ({
      path: args.path.replace(/\?modulePath$/, ''),
      namespace: 'module-path'
    }))
    b.onLoad({ filter: /.*/, namespace: 'module-path' }, (args) => {
      const name = args.path.split('/').pop()
      return {
        contents: `module.exports = require('path').join(__dirname, ${JSON.stringify(name + '.cjs')})`,
        loader: 'js'
      }
    })
  }
}

// Tesseract's WebAssembly is loaded from files beside the bundle, not bundled.
// Tesseract.js downloads language data and images with `node-fetch` when it
// is given an address; the program never gives it one, and ships without it.
const textRecognition = {
  name: 'text-recognition',
  setup(b) {
    // Tesseract.js 7.0.0 asks for the build with the old engine too, even for
    // LSTM models alone: it gets the LSTM one, which is all the program uses.
    b.onResolve({ filter: /^tesseract\.js-core\// }, (args) => ({
      path: `./ocr-core/${args.path.split('/').pop().replace(/(-lstm)?$/, '-lstm')}.js`,
      external: true
    }))
    b.onResolve({ filter: /^node-fetch$/ }, () => ({ path: 'node-fetch', namespace: 'no-network' }))
    b.onLoad({ filter: /.*/, namespace: 'no-network' }, () => ({
      contents: "module.exports = () => Promise.reject(new Error('no network'))",
      loader: 'js'
    }))
  }
}

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  logLevel: 'warning',
  alias: { electron: join(root, 'src', 'helper', 'electron-shim.ts') },
  plugins: [modulePath, textRecognition]
}

await build({ ...common, entryPoints: [join(root, 'src', 'helper', 'main.ts')], outfile: join(out, 'labiia-helper.cjs') })
await build({
  ...common,
  entryPoints: [join(root, 'src', 'helper', 'lexical', 'lexical-worker.ts')],
  outfile: join(out, 'lexical-worker.cjs')
})
await build({ ...common, entryPoints: [join(root, 'src', 'helper', 'ocr', 'ocr-worker.ts')], outfile: join(out, 'ocr-worker.cjs') })
await build({ ...common, entryPoints: [join(root, 'src', 'helper', 'transcription', 'asr-worker.ts')], outfile: join(out, 'asr-worker.cjs') })
await build({ ...common, entryPoints: [join(root, 'src', 'helper', 'agent-steps.ts')], outfile: join(out, 'agent-steps.cjs') })

// Only the two builds for the LSTM models, with SIMD: every computer the
// program runs on has it.
const core = join(out, 'ocr-core')
mkdirSync(core, { recursive: true })
for (const name of ['tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm']) {
  for (const file of [`${name}.js`, `${name}.wasm`]) {
    copyFileSync(join(root, 'node_modules', 'tesseract.js-core', file), join(core, file))
  }
}
copyFileSync(join(root, 'src', 'helper', 'ocr', 'LICENSES.txt'), join(core, 'LICENSES.txt'))
console.log('helper built in helper/dist')
