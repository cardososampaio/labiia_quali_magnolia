#!/usr/bin/env node
// Puts the speech library (sherpa-onnx, with ONNX Runtime) beside the helper,
// in helper/dist/asr/, for the system Tauri is building for: the same choice
// of target as scripts/fetch-helper-node.mjs. Each download is pinned in
// scripts/asr-runtime.json and must match its SHA-256.
import { createHash } from 'crypto'
import { execFileSync } from 'child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pins = JSON.parse(readFileSync(join(root, 'scripts', 'asr-runtime.json'), 'utf-8'))
const HOSTS = {
  'win32-x64': 'x86_64-pc-windows-msvc',
  'darwin-arm64': 'aarch64-apple-darwin',
  'darwin-x64': 'x86_64-apple-darwin',
  'linux-x64': 'x86_64-unknown-linux-gnu'
}

const argTarget = process.argv.indexOf('--target')
const triple = (argTarget > 0 && process.argv[argTarget + 1]) || process.env.TAURI_ENV_TARGET_TRIPLE || HOSTS[`${process.platform}-${process.arch}`]
const pin = pins.targets[triple]
if (!pin) {
  console.error(`No speech library is pinned for ${triple}. labiia_quali is built for: ${Object.keys(pins.targets).join(', ')}.`)
  process.exit(1)
}

const out = join(root, 'helper', 'dist', 'asr')
const stamp = join(out, 'version.txt')
const mark = `${pins.version} ${triple} ${pin.sha256}\n`
if (existsSync(stamp) && readFileSync(stamp, 'utf-8') === mark && pin.files.every((f) => existsSync(join(out, f)))) {
  console.log(`speech library ${pins.version} for ${triple} already in place`)
  process.exit(0)
}

console.log(`downloading the speech library ${pins.version} (${triple})…`)
const res = await fetch(pin.url)
if (!res.ok) {
  console.error(`download failed: HTTP ${res.status} ${pin.url}`)
  process.exit(1)
}
const archive = Buffer.from(await res.arrayBuffer())
const got = createHash('sha256').update(archive).digest('hex')
if (got !== pin.sha256) {
  console.error(`SHA-256 mismatch for ${pin.url}\n  expected ${pin.sha256}\n  got      ${got}`)
  process.exit(1)
}

// Another system's files must not be shipped along.
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'labiia-asr-'))
try {
  writeFileSync(join(work, 'asr.tgz'), archive)
  // Relative names: some tar builds read `C:\…` as a remote host.
  execFileSync('tar', ['-xzf', 'asr.tgz'], { cwd: work })
  for (const file of pin.files) copyFileSync(join(work, 'package', file), join(out, file))
} finally {
  rmSync(work, { recursive: true, force: true })
}
copyFileSync(join(root, 'src', 'helper', 'transcription', 'LICENSES.txt'), join(out, 'LICENSES.txt'))
writeFileSync(stamp, mark)
console.log(`speech library ${pins.version} saved to ${out}`)
