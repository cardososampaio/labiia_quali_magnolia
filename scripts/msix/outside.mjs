// O pacote instalado visto de fora, como o veem o Claude Desktop, o Claude Code
// e o Antigravity: eles não abrem a pasta do pacote nem enxergam o que ele cria
// em AppData. Só no Windows descartável do GitHub, porque grava em
// %APPDATA%\Claude, onde ficariam as configurações verdadeiras de alguém.
//   node scripts/msix/outside.mjs <pasta instalada> <projeto.qdpx>
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { corpus } from '../mac-check/corpus.mjs'

assert(process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted', 'Exige runner hospedado do GitHub')
const [installed, project] = process.argv.slice(2)
// A porta de inspeção da janela, aberta pela regra que install-test.ps1 cria.
const PORT = 9341
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Os dados ficam onde ficariam para uma pessoa: sem LABIIA_DATA_DIR.
const env = { ...process.env }
delete env.LABIIA_DATA_DIR

const alias = join(process.env.LOCALAPPDATA, 'Microsoft/WindowsApps/labiia_quali.exe')
assert(lstatSync(alias), 'O Windows não criou o nome fixo do programa')
const direct = spawnSync(join(installed, 'labiia-node.exe'), ['--version'], { encoding: 'utf8' })
console.log('Node do pacote chamado direto por fora:', direct.error?.code ?? direct.stdout.trim())

/** Uma conversa MCP com o programa: devolve as respostas pelo id. */
function talk(command, args, calls, extra = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, { env: { ...env, ...extra }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const replies = new Map()
    let out = '', err = ''
    const timer = setTimeout(() => (p.kill(), reject(new Error(`${args}: sem resposta. ${out} ${err}`))), 60_000)
    p.on('error', reject)
    p.stderr.on('data', (d) => (err += d))
    p.stdout.on('data', (d) => {
      out += d
      for (let i; (i = out.indexOf('\n')) >= 0; out = out.slice(i + 1)) {
        const m = JSON.parse(out.slice(0, i))
        replies.set(m.id, m.result)
        if (replies.size === calls.length) p.stdin.end()
      }
    })
    p.on('close', () => (clearTimeout(timer), replies.size === calls.length ? resolve(replies) : reject(new Error(`${args}: fechou antes. ${err}`))))
    calls.forEach(([method, params], id) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'))
  })
}
const hello = ['initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' } }]

// 1. As etapas de uma análise: a senha da conversa chega ao programa e volta a resposta.
const received = []
const door = createServer((s) => s.on('error', () => {}).once('data', (d) => (received.push(JSON.parse(d)), s.end(JSON.stringify({ content: 'etapa', isError: false })))))
await new Promise((r) => door.listen(0, '127.0.0.1', r))
let r = await talk(alias, ['--agent-steps'], [hello, ['tools/list', {}], ['tools/call', { name: 'next_step', arguments: {} }]], { LABIIA_STEPS_PORT: String(door.address().port), LABIIA_STEPS_TOKEN: 'senha' })
door.close()
assert.equal(r.get(1).tools.length, 3)
assert.equal(r.get(2).content[0].text, 'etapa')
assert.equal(received[0].token, 'senha')
console.log('Etapas de análise pelo nome fixo OK')

// 2. O programa aberto pelo nome fixo, com os dados na área privada do pacote.
const app = spawn(alias, [project], { env, stdio: 'ignore' })
try {
  let page
  for (let i = 0; i < 90 && !page; i++) {
    await sleep(1000)
    page = await fetch(`http://127.0.0.1:${PORT}/json`).then((x) => x.json()).then((l) => l.find((p) => p.type === 'page' && !p.url.startsWith('about:'))).catch(() => null)
  }
  if (!page) {
    const show = (command) => console.log(spawnSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).stdout.slice(0, 12_000))
    console.log('Porta:', await fetch(`http://127.0.0.1:${PORT}/json`).then((x) => x.text(), (e) => String(e.cause ?? e)))
    show("Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'labiia|msedgewebview2' } | Format-List Name, ProcessId, ParentProcessId, CommandLine | Out-String -Width 900")
    show("Get-Process labiia_quali -ErrorAction SilentlyContinue | Format-List Id, MainWindowTitle, MainWindowHandle, StartTime")
    show("Get-ChildItem \"$env:LOCALAPPDATA\\Packages\\Labiia*\" -Recurse -Filter *.log -ErrorAction SilentlyContinue | Where-Object Length | ForEach-Object { $_.FullName; Get-Content $_.FullName -Tail 25 -ErrorAction SilentlyContinue }")
  }
  assert(page, 'A janela não abriu')
  await sleep(5000)
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)))
  let n = 0
  const evaluate = async (expression) => {
    const id = ++n
    const reply = new Promise((ok) => ws.addEventListener('message', (e) => JSON.parse(e.data).id === id && ok(JSON.parse(e.data))))
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
    return (await reply).result?.result?.value
  }
  const invoke = async (command, args = {}) => {
    const value = await evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)}).then(v => ({ v }), e => ({ e: String(e) }))`)
    assert(value, `${command}: sem resposta da janela`)
    return value
  }
  // A loja não aceita contribuições por Pix: a janela precisa saber de onde veio o programa.
  assert.equal(await evaluate('window.__LABIIA_STORE__'), true)
  console.log('Ajudante:', JSON.stringify(await invoke('labiia_helper_ping')))

  // 3. As análises que usam o R: ele fica fora do pacote, e os pacotes dele
  // são instalados pelo programa na área privada, onde o R precisa achá-los.
  const { v: status } = await invoke('lexical_r_status', { refresh: true })
  assert(status.found, `R não encontrado: ${JSON.stringify(status)}`)
  console.log('R:', status.installation.version, status.installation.libDir)
  const catalogue = readFileSync('src/renderer/models/lexical-api.ts', 'utf8')
  const units = corpus().map(({ name, text }, i) => ({ id: String(i), name, text, variables: [] }))
  for (const testId of ['wordcloud', 'chd']) {
    const packages = [...catalogue.match(new RegExp(`^  ${testId}: \\[(.*)\\]`, 'm'))[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    assert(packages.length)
    const { v: installed, e: failure } = await invoke('lexical_r_install_packages', { packages })
    assert(installed?.ok, `${testId}: ${failure ?? installed.error ?? installed.failed + installed.log.slice(-3000)}`)
    const { v: result, e: broken } = await invoke('lexical_run', { req: { runId: testId, testId, language: 'pt', params: {}, units } })
    assert(result?.ok, `${testId}: ${broken ?? result.error} ${result?.detail ?? ''}`)
    assert(result.files.some((f) => /\.(png|svg)$/.test(f.name) && f.data.length > 1000), `${testId}: sem figura`)
    console.log('Análise com R no pacote instalado:', testId, JSON.stringify(result.summary))
  }

  // Sem arquivo de configurações, o que o programa criasse ficaria escondido do Claude.
  const config = join(process.env.APPDATA, 'Claude/claude_desktop_config.json')
  assert(!existsSync(config))
  mkdirSync(join(process.env.APPDATA, 'Claude'), { recursive: true })
  assert.deepEqual(await invoke('mcp_add_to_claude_desktop'), { e: 'settingsMissing' })
  assert(!existsSync(config))
  // Com ele, a conexão entra no próprio arquivo, sem tocar no resto.
  const other = { mcpServers: { outro: { command: 'outro.exe', args: [] } }, tema: 'escuro' }
  writeFileSync(config, JSON.stringify(other))
  assert.deepEqual(await invoke('mcp_add_to_claude_desktop'), { v: 'added' })
  const saved = JSON.parse(readFileSync(config, 'utf8'))
  const mine = saved.mcpServers.labiia_quali
  assert.deepEqual({ ...saved, mcpServers: { outro: saved.mcpServers.outro } }, other)
  assert.match(mine.command, /WindowsApps.*labiia_quali\.exe$/i)
  console.log('Conexão gravada onde o Claude Desktop lê:', JSON.stringify(mine))

  await invoke('mcp_set_enabled', { enabled: true })
  await sleep(2000)
  const { v: state } = await invoke('mcp_status')
  console.log('Estado:', JSON.stringify(state))
  assert.equal(state.claude, 'current')
  assert(state.sameFolder && state.reachable)
  // O conector iniciado de fora lê a mesma pasta e fala com a janela.
  r = await talk(mine.command, mine.args, [hello, ['tools/list', {}], ['tools/call', { name: 'list_documents', arguments: {} }]])
  assert(r.get(1).tools.length > 5)
  const text = r.get(2).content[0].text
  console.log('Resposta da janela:', text.slice(0, 160))
  assert.doesNotMatch(text, /isn't open|isn't running/)

  assert.deepEqual(await invoke('mcp_remove_from_claude_desktop'), { v: 'removed' })
  assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), other)
  console.log('Conexão removida sem alterar o resto')
  ws.close()
} finally {
  spawnSync('taskkill', ['/IM', 'labiia_quali.exe', '/T', '/F'])
  app.kill()
}
