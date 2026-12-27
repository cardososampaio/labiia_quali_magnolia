#!/usr/bin/env node
/**
 * Takes the pictures of the user manual from the real program, so the
 * manual always shows the current screens, in its own language:
 * manuais/imagens (Portuguese), manuais/es/imagens and manuais/en/imagens.
 *
 *   node scripts/manual-shots/run.mjs [--skip-build] [pt] [es] [en]     default: the three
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
import { sheet } from './sheet.mjs'
import { recording } from './recording.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')
const LANGUAGES = { pt: { locale: 'pt-BR', folder: '' }, es: { locale: 'es', folder: 'es' }, en: { locale: 'en', folder: 'en' } }
const chosen = process.argv.slice(2).filter((a) => LANGUAGES[a])
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',')
// Pictures that need the program just opened, without the tabs and panels of the others.
const FRESH = [['code frequencies', 'coding clusters'], ['dictionary'], ['captions']]
const walks = only ? [only] : [null, ...FRESH]
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'labiia-manual-'))
const PORT = 9334
const exe = process.platform === 'win32' ? '.exe' : ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const portOpen = (port) => new Promise((resolve) => {
  const s = net.connect(port, 'localhost')
  s.on('connect', () => { s.destroy(); resolve(true) })
  s.on('error', () => resolve(false))
})

/** The words of the screen the walk looks for, as the program shows them. */
function screenWords(language) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'src/renderer/locales', f), 'utf8'))
  const { locale } = LANGUAGES[language]
  const base = read(`${locale}.json`)
  const over = read(`labiia/${locale}.json`)
  const word = (key) => {
    const at = (o) => key.split('.').reduce((v, k) => v?.[k], o)
    const v = at(over) ?? at(base)
    if (typeof v !== 'string') throw new Error(`no text for ${key} in ${locale}`)
    return v
  }
  return {
    lexical: word('labiia.ribbon.tabLexical'), analyses: word('labiia.ribbon.tabAnalyses'), ai: word('labiia.ai.tab'),
    query: word('queryBuilder.canvas'), codeFrequencies: word('tools.codeFrequencies.label'), chooseCodes: word('labiia.clustering.chooseCodes'),
    selectManually: word('labiia.itemPicker.selectManually').replace('…', ''), selectAll: word('labiia.itemPicker.selectAll'), ok: word('labiia.itemPicker.ok'),
    diagnostics: word('labiia.diagnostics.title'), close: word('common.close'),
    table: word('labiia.tables.viewTable'), concordance: word('labiia.tables.concordance'), exportTable: word('common.export'),
    next: word('labiia.tabular.next'), importSheet: word('labiia.tabular.import'), respondents: word('labiia.attributes.respondents'),
    find: word('find.title')
  }
}

async function capture(name, out) {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = pages.find((p) => p.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const send = (method, params) => new Promise((resolve) => {
    const mine = ++id
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id === mine) resolve(m.result) })
    ws.send(JSON.stringify({ id: mine, method, params }))
  })
  // The same number of pixels on every screen, so the manual's pictures
  // keep one size and stay sharp when enlarged.
  const { result } = await send('Runtime.evaluate', { expression: 'JSON.stringify([innerWidth, innerHeight, devicePixelRatio])', returnByValue: true })
  const [width, height, ratio] = JSON.parse(result.value)
  // Wherever the mouse is on this computer, no button looks pointed at.
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width / 2, y: height - 4 })
  await sleep(300)
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1.5 / ratio } })
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64'))
  ws.close()
  console.log('  ' + name + '.png')
}

// MAGNOLIA_BIN: a build kept elsewhere, with the qdpx_tool example beside it.
// MANUAL_VERSION: the version the manual is for, when the program still has the previous number.
const BIN = process.env.MAGNOLIA_BIN
const targetDir = BIN ? null : JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], { cwd: ROOT, maxBuffer: 64 << 20 }).toString()).target_directory
if (!BIN && !process.argv.includes('--skip-build')) {
  // The lexical figures come from the helper, which cargo only copies.
  execFileSync('node', ['scripts/build-helper.mjs'], { cwd: ROOT, stdio: 'inherit' })
  execFileSync('cargo', ['build'], { cwd: path.join(ROOT, 'src-tauri'), stdio: 'inherit' })
  execFileSync('cargo', ['build', '--example', 'qdpx_tool', '-p', 'magnolia-core'], { cwd: ROOT, stdio: 'inherit' })
}
/** A data folder, a project and a walk of the language's own. */
function prepare(language, only) {
  const { locale, folder } = LANGUAGES[language]
  const work = path.join(WORK, language)
  fs.rmSync(work, { recursive: true, force: true })
  const data = path.join(work, 'dados')
  const out = path.join(ROOT, 'manuais', folder, 'imagens')
  fs.mkdirSync(data, { recursive: true })
  fs.mkdirSync(out, { recursive: true })
  const { data: contents, names } = fixture(language)
  fs.writeFileSync(path.join(data, 'magnolia-preferences.json'), JSON.stringify({ userName: names.user, toolbarStyle: 'ribbon', language: locale }))
  const json = path.join(work, 'fixture.json')
  const project = path.join(work, `${names.project}.qdpx`)
  fs.writeFileSync(json, JSON.stringify(contents))
  execFileSync(BIN ? path.join(path.dirname(BIN), `qdpx_tool${exe}`) : path.join(targetDir, 'debug', 'examples', `qdpx_tool${exe}`), ['write', json, project])
  const { file, text } = sheet(language)
  const sheetPath = path.join(work, file)
  fs.writeFileSync(sheetPath, text)
  const { file: soundFile, video, sound, speech } = recording(language)
  const recordingPath = path.join(work, soundFile)
  fs.writeFileSync(recordingPath, sound)
  const videoPath = path.join(work, video)
  fs.copyFileSync(path.join(import.meta.dirname, 'interview.mp4'), videoPath)
  const script = path.join(work, 'shots.js')
  const words = { ...screenWords(language), firstInterview: names.firstInterview, firstCode: names.firstCode, folder: names.user.toLowerCase(), search: names.search, group: names.group, tools: names.tools, sheetPath, recordingPath, videoPath, speech, only, alone: FRESH.flat(), appFolder: BIN ? path.dirname(path.resolve(BIN)) : null, version: process.env.MANUAL_VERSION ?? null }
  fs.writeFileSync(script, `window.__manualWords = ${JSON.stringify(words)}\n${fs.readFileSync(path.join(import.meta.dirname, 'shots.js'), 'utf8')}`)
  return { data, out, project, script }
}

let vite = null
if (!(await portOpen(5173))) {
  vite = spawn('npx', ['vite'], { cwd: ROOT, stdio: 'ignore', detached: process.platform !== 'win32', shell: process.platform === 'win32' })
  for (let i = 0; i < 120 && !(await portOpen(5173)); i++) await sleep(500)
}

let issues = 0
try {
 for (const language of chosen.length ? chosen : Object.keys(LANGUAGES)) {
  console.log(language)
  for (const walk of walks) {
  const { data, out, project, script } = prepare(language, walk)
  await new Promise((resolve) => {
    const child = spawn(BIN ?? path.join(targetDir, 'debug', `magnolia${exe}`), [project], {
      env: {
        ...process.env,
        MAGNOLIA_AUTOMATION: script,
        MAGNOLIA_AUTOMATION_DATA: data,
        LABIIA_DATA_DIR: data,
        // What the window remembers (table choices, times learnt) starts empty, and the program someone has open keeps its own.
        WEBVIEW2_USER_DATA_FOLDER: path.join(data, 'webview'),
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
        if (m[1].startsWith('SHOT ')) await capture(m[1].slice(5).trim(), out).catch((e) => { issues++; console.log('  ISSUE picture: ' + e) })
        else if (m[1].startsWith('ISSUE')) { issues++; console.log('  ' + m[1]) }
      }
    })
    child.on('exit', () => { clearTimeout(timer); resolve() })
  })
  await sleep(2000)
  }
 }
} finally {
  if (vite) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(vite.pid), '/T', '/F'], { stdio: 'ignore' })
      else process.kill(-vite.pid)
    } catch { /* already gone */ }
  }
  fs.rmSync(WORK, { recursive: true, force: true })
}
console.log(issues ? `${issues} problem(s); see the lines above.` : 'Pictures written to manuais')
process.exit(issues ? 1 : 0)
