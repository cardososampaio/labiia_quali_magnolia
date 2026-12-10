#!/usr/bin/env node
/**
 * Takes the pictures of the user manual (manuais/imagens/) from the real
 * program, so the manual always shows the current screens in Portuguese.
 *
 *   node scripts/manual-shots/run.mjs [--skip-build]
 *
 * Opens a development build on a made-up project (fixture.mjs) with a data
 * folder of its own, so a researcher's projects and settings are untouched.
 * The pictures come from the window's web view through its debugging port,
 * so other windows on the screen never end up in the manual.
 */
import { spawn, execFileSync } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixture } from './fixture.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')
const OUT = path.join(ROOT, 'manuais', 'imagens')
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'labiia-manual-'))
const DATA = path.join(WORK, 'dados')
const PORT = 9334
const exe = process.platform === 'win32' ? '.exe' : ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const portOpen = (port) => new Promise((resolve) => {
  const s = net.connect(port, 'localhost')
  s.on('connect', () => { s.destroy(); resolve(true) })
  s.on('error', () => resolve(false))
})

async function capture(name) {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = pages.find((p) => p.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  const reply = new Promise((r) => (ws.onmessage = (e) => r(JSON.parse(e.data))))
  ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } }))
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from((await reply).result.data, 'base64'))
  ws.close()
  console.log('  ' + name + '.png')
}

const targetDir = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], { cwd: ROOT, maxBuffer: 64 << 20 }).toString()).target_directory
if (!process.argv.includes('--skip-build')) {
  execFileSync('cargo', ['build'], { cwd: path.join(ROOT, 'src-tauri'), stdio: 'inherit' })
  execFileSync('cargo', ['build', '--example', 'qdpx_tool', '-p', 'magnolia-core'], { cwd: ROOT, stdio: 'inherit' })
}
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(DATA, { recursive: true })
fs.writeFileSync(path.join(DATA, 'magnolia-preferences.json'), JSON.stringify({ userName: 'Pesquisadora', toolbarStyle: 'ribbon', language: 'pt-BR' }))
const json = path.join(WORK, 'fixture.json')
const project = path.join(WORK, 'Vida universitária.qdpx')
fs.writeFileSync(json, JSON.stringify(fixture()))
execFileSync(path.join(targetDir, 'debug', 'examples', `qdpx_tool${exe}`), ['write', json, project])

let vite = null
if (!(await portOpen(5173))) {
  vite = spawn('npx', ['vite'], { cwd: ROOT, stdio: 'ignore', detached: process.platform !== 'win32', shell: process.platform === 'win32' })
  for (let i = 0; i < 120 && !(await portOpen(5173)); i++) await sleep(500)
}

let issues = 0
try {
  await new Promise((resolve) => {
    const child = spawn(path.join(targetDir, 'debug', `magnolia${exe}`), [project], {
      env: {
        ...process.env,
        MAGNOLIA_AUTOMATION: path.join(import.meta.dirname, 'shots.js'),
        MAGNOLIA_AUTOMATION_DATA: DATA,
        LABIIA_DATA_DIR: DATA,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`
      },
      stdio: ['ignore', 'ignore', 'pipe']
    })
    const timer = setTimeout(() => child.kill(), 30 * 60 * 1000)
    let buf = ''
    child.stderr.on('data', async (d) => {
      buf += d
      const parts = buf.split('\n')
      buf = parts.pop()
      for (const line of parts) {
        const m = line.match(/\[automation\] (.*)/)
        if (!m) continue
        if (m[1].startsWith('SHOT ')) await capture(m[1].slice(5).trim()).catch((e) => { issues++; console.log('  ISSUE picture: ' + e) })
        else if (m[1].startsWith('ISSUE')) { issues++; console.log('  ' + m[1]) }
      }
    })
    child.on('exit', () => { clearTimeout(timer); resolve() })
  })
} finally {
  if (vite) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(vite.pid), '/T', '/F'], { stdio: 'ignore' })
      else process.kill(-vite.pid)
    } catch { /* already gone */ }
  }
  fs.rmSync(WORK, { recursive: true, force: true })
}
console.log(issues ? `${issues} problem(s); see the lines above.` : `Pictures written to ${OUT}`)
process.exit(issues ? 1 : 0)
