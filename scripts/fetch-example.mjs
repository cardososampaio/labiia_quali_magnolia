#!/usr/bin/env node
// Puts the example project, and the files of its two other coders, where the
// installer packs them: resources/example/.
//
// The project is too large for the source repository, so it is published apart
// and pinned by its SHA-256 in resources/example/manifest.json. A file already
// in place that matches the pin is kept; anything else is downloaded and must
// match, so no installer leaves without the example or with another one in it.
import { createHash } from 'crypto'
import { createReadStream, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const folder = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'example')
const { base, coders } = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf-8'))

const stop = (message) => { console.error(message); process.exit(1) }
const sha256 = async (file) => {
  const hash = createHash('sha256')
  for await (const part of createReadStream(file)) hash.update(part)
  return hash.digest('hex')
}

for (const pinned of [base, ...coders]) {
  const target = join(folder, pinned.file)
  if (!pinned.sha256) stop(`resources/example/manifest.json has no SHA-256 for ${pinned.file}: make it with scripts/example-project first.`)
  if (existsSync(target) && (await sha256(target)) === pinned.sha256) {
    console.log(`${pinned.file} already in place`)
    continue
  }
  if (!pinned.url) stop(`${target} is not the pinned file, and resources/example/manifest.json says nowhere to download it from.`)
  console.log(`downloading ${pinned.file}…`)
  const res = await fetch(pinned.url)
  if (!res.ok) stop(`download failed: HTTP ${res.status} ${pinned.url}`)
  const part = target + '.part'
  writeFileSync(part, Buffer.from(await res.arrayBuffer()))
  const got = await sha256(part)
  if (got !== pinned.sha256) {
    rmSync(part)
    stop(`SHA-256 mismatch for ${pinned.url}\n  expected ${pinned.sha256}\n  got      ${got}`)
  }
  renameSync(part, target)
  console.log(`saved to ${target}`)
}
