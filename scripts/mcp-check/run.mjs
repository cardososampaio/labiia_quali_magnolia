#!/usr/bin/env node
/**
 * Checks the connection between an AI app and labiia_quali with real
 * processes: the connector started as an AI app starts it (`--mcp`, over
 * standard input and output) from a folder with a space and an accent in
 * its name, and the program's window on a made-up project. Each step is
 * timed and reported by its kind, so a failure says where the connection
 * stopped:
 *
 *   1. program closed: the connector starts and lists its tools, and says
 *      the program cannot be reached;
 *   2. program open, project not allowed: the window answers, and asks;
 *   3. allowed: a read-only request is answered, with no service key saved,
 *      and the sensitive passages and terms of the project do not come out;
 *      and a content analysis is done from start to end through the
 *      connector, with made-up answers in place of an AI;
 *   4. allowance taken back: refused at once;
 *   5. AI apps turned off: the address is gone, refused as "not open";
 *   6. program ended without tidying up: the address left behind is told
 *      apart as out of date.
 *
 *   node scripts/mcp-check/run.mjs [--skip-build] [--exe <labiia_quali.exe>]
 *
 * `--exe` checks another build, such as an installer extracted with 7-Zip
 * (AGENTS.md); without it, the development build is used, with Vite. The
 * data folder is a temporary one (LABIIA_DATA_DIR), so a researcher's
 * projects, preferences and keys are untouched, and nothing is written to
 * Claude Desktop's settings or to the researcher's ChatGPT and Codex ones. Only the processes this script starts are
 * ended. The report holds step names, kinds and times, never paths or
 * project text beyond the made-up project's references.
 */
import { spawn, execFileSync } from 'node:child_process'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fixture } from '../manual-shots/fixture.mjs'

const ROOT = path.resolve(import.meta.dirname, '../..')
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'labiia mcp é teste '))
const DATA = path.join(WORK, 'dados')
// ChatGPT and Codex settings of this check only, never the researcher's.
const CODEX = path.join(WORK, 'codex')
fs.mkdirSync(CODEX)
const PORT = 9335
const ext = process.platform === 'win32' ? '.exe' : ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const portOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, 'localhost')
    s.on('connect', () => { s.destroy(); resolve(true) })
    s.on('error', () => resolve(false))
  })
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined }

const targetDir = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--no-deps'], { cwd: ROOT, maxBuffer: 64 << 20 }).toString()).target_directory
if (!process.argv.includes('--skip-build')) {
  if (!arg('--exe')) execFileSync('cargo', ['build', '-j', '4'], { cwd: path.join(ROOT, 'src-tauri'), stdio: 'inherit' })
  execFileSync('cargo', ['build', '-j', '4', '--example', 'qdpx_tool', '-p', 'magnolia-core'], { cwd: ROOT, stdio: 'inherit' })
}
const program = arg('--exe') ?? path.join(targetDir, 'debug', `magnolia${ext}`)
const devBuild = !arg('--exe')

// The connector, from a folder with a space and an accent in its name.
const connectorDir = path.join(WORK, 'Programas com espaço é acento')
fs.mkdirSync(connectorDir, { recursive: true })
const connector = path.join(connectorDir, path.basename(program))
fs.copyFileSync(program, connector)

fs.mkdirSync(DATA, { recursive: true })
fs.writeFileSync(path.join(DATA, 'magnolia-preferences.json'), JSON.stringify({ userName: 'Pesquisadora', language: 'pt-BR', aiAppsEnabled: true }))
const fixtureJson = path.join(WORK, 'fixture.json')
const project = path.join(WORK, 'Vida universitária.qdpx')
// The project marks one code as sensitive and one word to be covered.
const material = fixture().data
const flat = (list) => list.flatMap((c) => [c, ...flat(c.children ?? [])])
const sensitive = flat(material.project.codes).find((c) => c.name === 'Carga de leitura')
const COVERED = 'biblioteca'
material.project.labiiaState = { format: 1, redaction: { sensitiveCodeGuids: [sensitive.guid], terms: [{ text: COVERED, replacement: '[lugar]' }] } }
/** The words of every passage of the sensitive code, none of which may leave. */
const hiddenPassages = material.project.sources.flatMap((s) => (s.selections ?? [])
  .filter((x) => x.codings.some((c) => c.codeGuid === sensitive.guid))
  .map((x) => Array.from(material.sourceContents[s.guid]).slice(x.startPosition, x.endPosition).join('')))
const hadCovered = Object.values(material.sourceContents).some((t) => t.toLowerCase().includes(COVERED))
fs.writeFileSync(fixtureJson, JSON.stringify(material))
execFileSync(path.join(targetDir, 'debug', 'examples', `qdpx_tool${ext}`), ['write', fixtureJson, project])

const results = []
function record(step, ok, detail) {
  results.push({ step, ok, ...detail })
  console.log(`${ok ? 'PASSOU' : 'FALHOU'}  ${step}  ${JSON.stringify(detail)}`)
}

/** Does a content analysis as an AI app would, answering each step with the
 *  same category or a made-up codebook. */
async function doAnalysis() {
  const t0 = Date.now()
  let steps = 0
  let material = ''
  let end = ''
  await connectorSession({
    then: async (tool) => {
      let r = await tool('start_analysis', { kind: 'content', question: 'O que os estudantes contam?', anonymize: false })
      end = r.text
      if (r.isError) return
      r = await tool('next_step', {})
      while (Date.now() - t0 < 120000) {
        const ref = /\[(E\d+)/.exec(r.text)?.[1]
        if (!ref) {
          end = r.text
          if (/finished|paused|cancelled|stopped|No analysis/i.test(r.text)) return
          r = await tool('next_step', {})
          continue
        }
        let text = r.text
        const parts = Number(/part 1 of (\d+)/.exec(text)?.[1] ?? 1)
        for (let n = 2; n <= parts; n++) text += '\n' + (await tool('read_step', { step: ref, part: n })).text
        material += text
        steps++
        const units = [...text.matchAll(/^Texto (U\d+):$/gm)].map((m) => m[1])
        const answer = units.length
          ? units.map((unidade) => ({ unidade, categorias: ['K1'], raciocinio: 'r' }))
          : ['Estudo', 'Rotina'].map((name) => ({ name, definition: 'Definição inventada.', examplesPos: [], examplesNeg: [] }))
        r = await tool('submit_step', { step: ref, answer: JSON.stringify(answer) })
      }
    }
  })
  return { steps, material, end: end.slice(0, 160), finished: /finished/i.test(end), ms: Date.now() - t0 }
}

/** One connector session: initialize, list the tools, one read-only call, and
 *  any others asked for. */
async function connectorSession({ protocol = '2025-11-25', more = [], then } = {}) {
  const started = Date.now()
  const env = { ...process.env, LABIIA_DATA_DIR: DATA }
  delete env.MAGNOLIA_MCP_DIR
  const p = spawn(connector, ['--mcp'], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  let out = ''
  let log = ''
  const waiting = new Map()
  p.stderr.on('data', (d) => (log += d))
  p.stdout.on('data', (d) => {
    out += d
    let i
    while ((i = out.indexOf('\n')) >= 0) {
      const line = out.slice(0, i)
      out = out.slice(i + 1)
      try {
        const m = JSON.parse(line)
        waiting.get(m.id)?.(m)
      } catch { /* not a message */ }
    }
  })
  let id = 0
  const call = (method, params) =>
    new Promise((resolve, reject) => {
      const n = ++id
      const timer = setTimeout(() => reject(new Error(`timeout ${method}`)), 150000)
      waiting.set(n, (m) => { clearTimeout(timer); resolve(m) })
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n')
    })
  try {
    const init = await call('initialize', { protocolVersion: protocol, capabilities: {}, clientInfo: { name: 'mcp-check', version: '1' } })
    const initMs = Date.now() - started
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    const list = await call('tools/list', {})
    const t0 = Date.now()
    const res = await call('tools/call', { name: 'list_documents', arguments: {} })
    const callMs = Date.now() - t0
    const others = []
    for (const [name, args] of more) {
      const reply = await call('tools/call', { name, arguments: args })
      others.push({ name, isError: reply.result?.isError, text: String(reply.result?.content?.[0]?.text ?? '') })
    }
    await then?.(async (name, args) => {
      const reply = await call('tools/call', { name, arguments: args })
      return { isError: reply.result?.isError, text: String(reply.result?.content?.[0]?.text ?? '') }
    })
    return {
      others,
      server: init.result?.serverInfo?.name,
      version: init.result?.serverInfo?.version,
      protocol: init.result?.protocolVersion,
      initMs,
      tools: list.result?.tools?.length ?? 0,
      callMs,
      isError: res.result?.isError,
      text: String(res.result?.content?.[0]?.text ?? ''),
      log
    }
  } finally {
    p.stdin.end()
    setTimeout(() => p.kill(), 300)
  }
}

/** Runs `expression` in the window through its debugging port. */
async function inWindow(expression) {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = pages.find((p) => p.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  const reply = new Promise((r) => (ws.onmessage = (e) => r(JSON.parse(e.data))))
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  const value = (await reply).result?.result?.value
  ws.close()
  return value
}
const clickButton = (label) =>
  inWindow(`(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b })()`)
const status = () => inWindow(`window.__TAURI_INTERNALS__.invoke('mcp_status')`)
const kind = (text) =>
  /isn't open/.test(text) ? 'programa fechado ou IA desligada' :
  /isn't running/.test(text) ? 'endereço desatualizado' :
  /hasn't yet let AI apps/.test(text) ? 'aguardando permissão' :
  /^D\d+ \|/.test(text) ? 'resposta do projeto' : 'outro'

let app = null
let vite = null
try {
  // 1. Program closed.
  let r = await connectorSession({ protocol: '2099-01-01' })
  record('1. programa fechado: conector inicia e lista ferramentas', r.server === 'labiia_quali' && r.tools === 18 && r.protocol === '2025-11-25', { initMs: r.initMs, tools: r.tools, protocolo: r.protocol })
  record('1. programa fechado: o pedido diz que o programa está inacessível', r.isError === true && kind(r.text) === 'programa fechado ou IA desligada', { tipo: kind(r.text), callMs: r.callMs })
  const logLines = r.log.split('\n').filter(Boolean)
  record('1. registro do conector: etapas sem caminhos nem conteúdo', logLines.length >= 3 && !r.log.includes(WORK) && !r.log.includes(os.homedir()), { linhas: logLines.map((l) => l.replace(/^labiia_quali \S+ connector: /, '')) })

  // 2. Program open on the made-up project.
  if (devBuild && !(await portOpen(5173))) {
    vite = spawn('npx', ['vite'], { cwd: ROOT, stdio: 'ignore', shell: process.platform === 'win32' })
    for (let i = 0; i < 120 && !(await portOpen(5173)); i++) await sleep(500)
  }
  app = spawn(program, [project], {
    env: { ...process.env, LABIIA_DATA_DIR: DATA, CODEX_HOME: CODEX, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    stdio: 'ignore'
  })
  const opened = Date.now()
  for (let i = 0; i < 240 && !fs.existsSync(path.join(DATA, 'mcp.json')); i++) await sleep(500)
  record('2. programa aberto: serviço local publica o endereço', fs.existsSync(path.join(DATA, 'mcp.json')), { ms: Date.now() - opened })
  for (let i = 0; i < 240 && !(await portOpen(PORT)); i++) await sleep(500)
  for (let i = 0; i < 120; i++) {
    const ready = await inWindow(`document.title.includes('Vida universit')`).catch(() => false)
    if (ready) break
    await sleep(500)
  }
  await sleep(1500)
  r = await connectorSession()
  record('2. projeto não autorizado: a janela responde e pede permissão', r.isError === true && kind(r.text) === 'aguardando permissão', { tipo: kind(r.text), callMs: r.callMs })

  // 3. Allowed in the window.
  record('3. permissão dada na janela', await clickButton('Permitir'), {})
  await sleep(300)
  r = await connectorSession()
  record('3. consulta somente de leitura respondida, sem chave de serviço salva', r.isError === false && kind(r.text) === 'resposta do projeto', { tipo: kind(r.text), callMs: r.callMs, documentos: r.text.split('\n').filter((l) => /^D\d+/.test(l)).length })
  // What goes out of the program has the sensitive parts covered.
  const documents = r.text.split('\n').flatMap((l) => (/^D\d+/.test(l) ? [l.match(/^D\d+/)[0]] : []))
  const codes = await connectorSession({ more: [['list_codes', {}]] })
  const ref = codes.others[0].text.split('\n').find((l) => l.includes(sensitive.name))?.match(/C\d+/)?.[0]
  const read = await connectorSession({ more: [...documents.map((d) => ['read_document', { document: d }]), ['coded_passages', { code: ref }], ['search_text', { text: COVERED }]] })
  // The search's answer repeats the word it was asked for: it must find nothing.
  const searched = read.others.find((o) => o.name === 'search_text').text
  const out = read.others.filter((o) => o.name !== 'search_text').map((o) => o.text).join('\n')
  const came = hiddenPassages.filter((p) => out.includes(p)).length
  record('3. o que sai vai mascarado: trechos sensíveis e termos não saem', !!ref && hadCovered && hiddenPassages.length > 0 && came === 0 && !out.toLowerCase().includes(COVERED) && /^No matches/.test(searched) && out.includes('█'), { documentos: documents.length, trechos: hiddenPassages.length, vazaram: came, termoSaiu: out.toLowerCase().includes(COVERED), buscaPeloTermo: /^No matches/.test(searched) ? 'nada' : 'achou', consultas: read.others.length })
  const s = await status()
  record('3. estado na tela Assistência de IA: cada etapa verificada', s?.listening && s?.sameFolder && s?.endpointFound && s?.reachable && !!s?.lastAppCall, { listening: s?.listening, sameFolder: s?.sameFolder, endpointFound: s?.endpointFound, reachable: s?.reachable, lastAppCall: !!s?.lastAppCall, claude: s?.claude, codex: s?.codex })
  await inWindow(`window.__TAURI_INTERNALS__.invoke('mcp_add_to_codex')`)
  const connected = (await status())?.codex
  record('3. ChatGPT e Codex: a conexão é gravada', connected === 'current', { codex: connected })
  const saved = await inWindow(`window.__TAURI_INTERNALS__.invoke('ai_key_status')`).catch(() => null)
  record('3. nenhuma chave de serviço na pasta de teste', Array.isArray(saved) && saved.every((k) => k.saved === false), { estado: saved })

  // A whole analysis: this script does the steps an AI app would do.
  const analysis = await doAnalysis()
  record('3. análise de conteúdo feita pelo conector, do início ao fim', analysis.finished && analysis.steps >= 4, { etapas: analysis.steps, fim: analysis.end, ms: analysis.ms })
  record('3. as etapas da análise também saem mascaradas', analysis.material.includes('█') && !hiddenPassages.some((p) => analysis.material.includes(p)) && !analysis.material.toLowerCase().includes(COVERED), {})
  const saved3 = fs.readdirSync(DATA, { recursive: true }).find((f) => String(f).endsWith('relatorio.md'))
  const report = saved3 ? fs.readFileSync(path.join(DATA, String(saved3)), 'utf8') : ''
  record('3. o relatório diz quem fez e que as rodadas não foram independentes', /Feita por aplicativo de IA conectado: mcp-check/.test(report) && /não garantida/.test(report), { relatorio: report.length })

  // 4. Allowance taken back.
  record('4. permissão revogada na janela', await clickButton('Revogar acesso da IA'), {})
  await sleep(300)
  r = await connectorSession()
  record('4. depois de revogar, o pedido é recusado', r.isError === true && kind(r.text) === 'aguardando permissão', { tipo: kind(r.text) })

  // 5. AI apps turned off.
  await inWindow(`window.__TAURI_INTERNALS__.invoke('mcp_set_enabled', { enabled: false })`)
  await sleep(300)
  r = await connectorSession()
  record('5. aplicativos de IA desligados: recusado como inacessível', r.isError === true && kind(r.text) === 'programa fechado ou IA desligada' && !fs.existsSync(path.join(DATA, 'mcp.json')), { tipo: kind(r.text) })

  // 6. On again, then the program ends without tidying up.
  await inWindow(`window.__TAURI_INTERNALS__.invoke('mcp_set_enabled', { enabled: true })`)
  for (let i = 0; i < 20 && !fs.existsSync(path.join(DATA, 'mcp.json')); i++) await sleep(250)
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' })
  else app.kill('SIGKILL')
  app = null
  await sleep(1000)
  r = await connectorSession()
  record('6. programa encerrado sem arrumar: endereço desatualizado', r.isError === true && kind(r.text) === 'endereço desatualizado' && fs.existsSync(path.join(DATA, 'mcp.json')), { tipo: kind(r.text) })
} catch (err) {
  record('execução', false, { erro: String(err?.message ?? err) })
} finally {
  const end = (child) => {
    if (!child) return
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      else child.kill()
    } catch { /* already gone */ }
  }
  end(app)
  end(vite)
  await sleep(500)
  fs.rmSync(WORK, { recursive: true, force: true })
}
const failed = results.filter((r) => !r.ok).length
console.log(failed ? `${failed} etapa(s) falharam.` : `Todas as ${results.length} etapas passaram.`)
process.exit(failed ? 1 : 0)
