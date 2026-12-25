// Monta o projeto de exemplo com o próprio programa, em modo de desenvolvimento:
// cada passo roda dentro da janela e usa as mesmas funções que a pessoa usaria.
//
//   node scripts/example-project/montar.mjs novo 1-base 2-analises …
//
// "novo" começa de um projeto vazio. Os passos trabalham na mesma cópia, em
// exemplo-trabalho/montagem, com dados e preferências separados dos da pessoa.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const WORK = process.env.EXEMPLO_DIR || join(ROOT, 'exemplo-trabalho')
const DIR = join(WORK, 'montagem')
const PROJECT = join(DIR, process.env.EXEMPLO_NOME || 'Viver e governar o risco.qdpx')
const DATA = join(DIR, process.env.EXEMPLO_DADOS || 'dados')
const BIN = process.env.MAGNOLIA_BIN || join(homedir(), 'AppData/Local/labiia-quali-build/target/debug/magnolia.exe')
const PORT = 5173
const LIMIT_S = Number(process.env.LIMITE_S || 900)

const up = () => fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false)
async function vite() {
  if (process.env.EXEMPLO_SERVIDOR === 'pronto' && (await up())) return () => {}
  if (await up()) throw new Error(`já há um servidor na porta ${PORT}: feche o programa em modo de desenvolvimento`)
  const p = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), '--config', join(HERE, 'vite.config.mjs'), '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' })
  for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500))
  if (!(await up())) throw new Error('o Vite não iniciou')
  return () => p.kill()
}

const preferencias = () => writeFileSync(join(DATA, 'magnolia-preferences.json'), JSON.stringify({ userName: process.env.EXEMPLO_USUARIO || 'Claude (IA)', language: 'pt-BR' }))

function novo() {
  rmSync(PROJECT, { force: true })
  mkdirSync(DATA, { recursive: true })
  preferencias()
  const vazio = join(DIR, 'vazio.qdpx')
  if (existsSync(vazio)) return copyFileSync(vazio, PROJECT)
  const seed = join(DIR, 'vazio.json')
  writeFileSync(seed, JSON.stringify({ project: { name: 'Viver e governar o risco', origin: 'labiia_quali', sources: [], codes: [], sets: [] }, sourceContents: {} }))
  const r = spawnSync('cargo', ['run', '-q', '-p', 'magnolia-core', '--example', 'qdpx_tool', '--', 'write', seed, PROJECT], { cwd: ROOT, stdio: 'inherit' })
  if (r.status !== 0) throw new Error('não criei o projeto vazio')
}

const url = (p) => '/@fs/' + p.replace(/\\/g, '/')
const kit = `
window.__SO_ESTIMAR = ${JSON.stringify(process.env.SO_ESTIMAR || '')}
window.__ABRIR = ${JSON.stringify(process.env.ABRIR || '')}
window.__CODIFICADORA = ${JSON.stringify(process.env.CODIFICADORA || '')}
const WORK = ${JSON.stringify(WORK.replace(/\\/g, '/'))}
const lerJson = (rel) => fetch(${JSON.stringify(url(WORK) + '/')} + encodeURI(rel) + '?t=' + Date.now()).then((r) => { if (!r.ok) throw new Error(rel + ' ' + r.status); return r.json() })
// Espera o projeto terminar de abrir: o que se muda antes disso é descartado.
const aberto = async (t) => {
  const d = (await t.module('stores/document-store')).useDocumentStore
  let n = -1, iguais = 0
  await t.until(() => { const agora = d.getState().sources.length; iguais = agora === n && t.visible(document.querySelector('.ribbon-tab')) ? iguais + 1 : 0; n = agora; return iguais >= 8 }, 60000, 500)
}
const salvar = async (t) => {
  const p = (await t.module('stores/project-store')).useProjectStore
  p.getState().markDirty()
  await t.sleep(300)
  const ok = await t.until(() => !p.getState().isDirty, 180000, 500)
  t.check('projeto salvo', !!ok)
}
`
const comum = readFileSync(join(HERE, 'passos', 'comum.js'), 'utf8')
const harness = readFileSync(join(ROOT, 'e2e/harness.js'), 'utf8')

function passo(nome) {
  return new Promise((ok) => {
    mkdirSync(DATA, { recursive: true })
    if (!existsSync(join(DATA, 'magnolia-preferences.json'))) preferencias()
    const script = join(DATA, `${nome}.js`)
    writeFileSync(script, `${kit}\n${comum}\n${readFileSync(join(HERE, 'passos', `${nome}.js`), 'utf8').replace(/^async function spec\(t\) \{/m, 'async function spec(t) {\n  await aberto(t)')}\n${harness}`)
    copyFileSync(PROJECT, PROJECT.replace(/\.qdpx$/, ` - antes de ${nome}.qdpx`))
    mkdirSync(join(DIR, 'saidas'), { recursive: true })
    const child = spawn(BIN, [PROJECT], {
      env: { ...process.env, LABIIA_DATA_DIR: DATA, MAGNOLIA_AUTOMATION: script, MAGNOLIA_AUTOMATION_DATA: DATA, MAGNOLIA_AUTOMATION_EXPORTS: join(DIR, 'saidas') },
      stdio: ['ignore', 'ignore', 'pipe']
    })
    const inicio = Date.now()
    const lines = []; let buf = ''
    child.stderr.on('data', (d) => {
      buf += d; const parts = buf.split('\n'); buf = parts.pop()
      for (const l of parts) {
        const m = l.match(/\[automation\] (.*)/)
        if (m) { lines.push(m[1]); console.log(m[1]) } else if (/panicked/i.test(l)) console.log('ERROR ' + l)
      }
    })
    const timer = setTimeout(() => { console.log('ERROR passou do limite'); child.kill() }, LIMIT_S * 1000)
    child.on('exit', () => {
      clearTimeout(timer)
      // A abertura do projeto, ao terminar, dá por salvo o que está na tela: só a data do arquivo prova a gravação.
      const gravou = !lines.some((l) => l.includes('projeto salvo')) || lines.some((l) => l.includes('GRAVA EM OUTRO ARQUIVO')) || statSync(PROJECT).mtimeMs > inicio
      if (!gravou) console.log('CHECK FAIL o arquivo não foi gravado')
      const bom = gravou && lines.includes('DONE') && !lines.some((l) => l.startsWith('CHECK FAIL') || l.startsWith('ERROR spec'))
      console.log(`${bom ? 'BOM' : 'FALHOU'} ${nome}`)
      ok(bom)
    })
  })
}

const passos = process.argv.slice(2)
if (passos[0] === 'novo') { novo(); passos.shift() }
if (!existsSync(BIN)) throw new Error(`falta compilar: ${BIN}`)
const parar = await vite()
let bom = true
for (const p of passos) if (!(bom = await passo(p))) break
parar()
process.exit(bom ? 0 : 1)
