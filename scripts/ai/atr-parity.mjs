#!/usr/bin/env node
// Compares the rewritten audit (`labiia-atr`, example `cli`) with the ATR
// skill's Python script `scripts/auditar_analise.py` on the sample analysis
// in crates/labiia-atr/tests/fixtures/analise-exemplo/. The rule: for every
// subcommand, the same files give the same exit code, error and warning
// codes, counts and statuses.
//
// Use:
//   node scripts/ai/atr-parity.mjs [pasta-da-skill]
//
// The skill folder comes from the argument, else from ATR_SKILL_DIR, else
// resources/ai/analise-tematica-reflexiva. Python comes from PYTHON, else
// `python` on Windows and `python3` elsewhere. Each case runs in fresh copies
// of the sample (in a folder whose name has an accent and a space), with the
// skill's templates copied to `skill/templates` and its micro-corpus to
// `skill/scripts/aptidao/`, where the program keeps them.

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const skill = resolve(process.argv[2] || process.env.ATR_SKILL_DIR || join(repo, 'resources', 'ai', 'analise-tematica-reflexiva'))
const script = join(skill, 'scripts', 'auditar_analise.py')
const fixture = join(repo, 'crates', 'labiia-atr', 'tests', 'fixtures', 'analise-exemplo')
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')

if (!existsSync(script)) {
  console.error(`não verificado: script da skill não encontrado em ${script}`)
  process.exit(2)
}

// A report with Windows line ends and a lone carriage return, written at
// run time so no checkout setting can change it.
const CRLF_REPORT =
  '# Relatório em CRLF\r\n\r\n' +
  '> “Quem cobra regra de mim tem que estar com a mão na terra também”\r\n\r\n' +
  'Comentário curto.\rOutra linha com Joana Prado, e a maioria sempre concorda.\r\n' +
  '“uma citação inventada que não está no registro de evidências”\r\n'

function buildCli() {
  const out = spawnSync(
    'cargo',
    ['build', '-q', '-p', 'labiia-atr', '--example', 'cli', '--message-format=json'],
    { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  if (out.status !== 0) {
    console.error(out.stderr)
    throw new Error('cargo build falhou')
  }
  for (const line of out.stdout.split('\n')) {
    if (!line.startsWith('{')) continue
    const msg = JSON.parse(line)
    if (msg.reason === 'compiler-artifact' && msg.target?.name === 'cli' && msg.executable) return msg.executable
  }
  throw new Error('executável do exemplo cli não encontrado')
}

function prepare(base, forRust) {
  const dir = join(base, forRust ? 'rust' : 'python')
  cpSync(fixture, dir, { recursive: true })
  writeFileSync(join(dir, 'saida', '07-crlf.md'), CRLF_REPORT)
  cpSync(join(skill, 'templates'), join(dir, 'skill', 'templates'), { recursive: true })
  mkdirSync(join(dir, 'skill', 'scripts', 'aptidao'), { recursive: true })
  cpSync(join(skill, 'scripts', 'aptidao', 'microcorpus.txt'), join(dir, 'skill', 'scripts', 'aptidao', 'microcorpus.txt'))
  return dir
}

const lf = (s) => s.replace(/\r\n/g, '\n')

function run(cmd, args, cwd, output) {
  const out = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (out.error) throw out.error
  const file = output && existsSync(join(cwd, output)) ? lf(readFileSync(join(cwd, output), 'utf8')) : null
  return { status: out.status, stdout: lf(out.stdout), file }
}

function parse(text) {
  if (text == null || text === '') return text
  try {
    return JSON.parse(text)
  } catch {
    const rows = text.split('\n').filter(Boolean)
    try {
      return { linhas: rows.map((r) => JSON.parse(r)) }
    } catch {
      return text
    }
  }
}

/** What must be equal: everything except free-text messages. */
function summary(value) {
  if (Array.isArray(value)) return value.map(summary)
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (k === 'mensagem' || k === 'erro' || k === 'frase') continue
      out[k] = summary(v)
    }
    return out
  }
  return value
}

const codes = (v, key) => (v && Array.isArray(v[key]) ? v[key].map((e) => e.codigo).join(' ') : '')

const REG = ['--registro', 'evidencias.jsonl']
const FULL = [
  ...REG,
  '--verificacao', 'verificacao-citacoes.jsonl',
  '--relatorio', 'saida/06-relatorio-final.md',
  '--relatorio', 'saida/07-crlf.md',
  '--relatorio', 'nada.md',
  '--saida', 'saida',
  '--manifesto', 'manifesto-corpus.jsonl',
  '--leitura', 'leitura.jsonl',
]
const CASOS = ['casos/a/05-relatorio.md', 'casos/b/05-relatorio.md', 'casos/c/05-relatorio.md']

const cases = [
  ['integridade completa', ['integridade', ...FULL, '--templates', 'molde', '--output', 'resultado.json']],
  ['integridade com templates da skill', ['integridade', ...FULL, '--templates', 'skill/templates', '--output', 'resultado.json']],
  ['integridade mínima', ['integridade', ...REG]],
  ['integridade registro só com problemas', ['integridade', '--registro', 'registro-ruim.jsonl', '--output', 'resultado.json']],
  ['citacoes', ['citacoes', ...REG, '--output', 'citacoes.jsonl']],
  ['citacoes sem literais', ['citacoes', '--registro', 'registro-sem-literais.jsonl', '--output', 'citacoes.jsonl']],
  ['citacoes registro só com problemas', ['citacoes', '--registro', 'registro-ruim.jsonl', '--output', 'citacoes.jsonl']],
  ['tabelas', ['tabelas', ...REG, '--output', 'genealogia.md']],
  ['tabelas sem temas', ['tabelas', '--registro', 'registro-sem-literais.jsonl', '--output', 'genealogia.md']],
  ['tabelas registro só com problemas', ['tabelas', '--registro', 'registro-ruim.jsonl', '--output', 'genealogia.md']],
  ['privacidade com nomes', ['privacidade', '--saida', 'saida', '--nomes', 'nomes.txt', '--output', 'resultado.json']],
  ['privacidade na saída padrão', ['privacidade', '--saida', 'saida']],
  ['privacidade sem candidatos', ['privacidade', '--saida', 'saida-limpa', '--output', 'resultado.json']],
  ['privacidade nos casos', ['privacidade', '--saida', 'casos', '--output', 'resultado.json']],
  ['privacidade pasta ausente', ['privacidade', '--saida', 'nada', '--output', 'resultado.json']],
  ['privacidade lista de nomes ausente', ['privacidade', '--saida', 'saida', '--nomes', 'nada.txt', '--output', 'resultado.json']],
  ['sobrealegacao', ['sobrealegacao', '--relatorio', 'saida/06-relatorio-final.md', '--relatorio', 'saida/00-dossie.md', '--relatorio', 'saida/07-crlf.md', '--output', 'resultado.json']],
  ['sobrealegacao sem itens', ['sobrealegacao', '--relatorio', 'relatorio-limpo.md', '--output', 'resultado.json']],
  ['sobrealegacao relatório ausente', ['sobrealegacao', '--relatorio', 'nada.md', '--output', 'resultado.json']],
  ['homogeneizacao', ['homogeneizacao', '--relatorios', ...CASOS, '--templates', 'molde', '--output', 'resultado.json']],
  ['homogeneizacao limiar 0.5', ['homogeneizacao', '--relatorios', ...CASOS, '--limiar', '0.5', '--output', 'resultado.json']],
  ['homogeneizacao templates da skill', ['homogeneizacao', '--relatorios', 'saida/00-dossie.md', 'saida/03-temas.md', 'saida/06-relatorio-final.md', ...CASOS, '--templates', 'skill/templates', '--output', 'resultado.json']],
  ['aptidao apto', ['aptidao', '--respostas', 'respostas/apto.json', '--output', 'resultado.json']],
  ['aptidao parcial', ['aptidao', '--respostas', 'respostas/parcial.json', '--output', 'resultado.json']],
  ['aptidao inapto', ['aptidao', '--respostas', 'respostas/inapto.json', '--output', 'resultado.json']],
  ['aptidao estranho', ['aptidao', '--respostas', 'respostas/estranho.json', '--output', 'resultado.json']],
  ['aptidao JSON inválido', ['aptidao', '--respostas', 'respostas/invalido.json', '--output', 'resultado.json']],
  ['aptidao respostas ausentes', ['aptidao', '--respostas', 'respostas/nada.json', '--output', 'resultado.json']],
]

const cli = buildCli()
const base = mkdtempSync(join(tmpdir(), 'paridade atr-'))
let failed = 0
try {
  cases.forEach(([name, args], index) => {
    const caseDir = join(base, `caso ${index + 1} análise`)
    const output = args.includes('--output') ? args[args.indexOf('--output') + 1] : null
    const py = run(python, ['-I', script, ...args], prepare(caseDir, false), output)
    const rs = run(cli, args, prepare(caseDir, true), output)
    const pyOut = parse(py.file ?? py.stdout)
    const rsOut = parse(rs.file ?? rs.stdout)
    const crashed = py.status === 1 && rs.status === 1 && !py.stdout && !rs.stdout && py.file == null && rs.file == null
    const exact = py.status === rs.status && py.stdout === rs.stdout && py.file === rs.file
    const same =
      py.status === rs.status &&
      (py.file == null) === (rs.file == null) &&
      JSON.stringify(summary(pyOut)) === JSON.stringify(summary(rsOut))
    const verdict = crashed ? 'ok (os dois param)' : exact ? 'ok (texto idêntico)' : same ? 'ok (resumo igual)' : 'DIFERENTE'
    if (!(crashed || exact || same)) failed += 1
    const detail = [codes(pyOut, 'erros'), codes(pyOut, 'alertas')].filter(Boolean).join(' | ')
    console.log(`${verdict.padEnd(22)} saída ${String(py.status)}/${String(rs.status)}  ${name}${detail ? `  [${detail}]` : ''}`)
    if (!(crashed || exact || same)) {
      console.log('  python:', JSON.stringify(summary(pyOut)).slice(0, 2000))
      console.log('  rust:  ', JSON.stringify(summary(rsOut)).slice(0, 2000))
    }
  })
} finally {
  rmSync(base, { recursive: true, force: true })
}
console.log(failed ? `paridade falhou em ${failed} caso(s)` : 'paridade ok')
process.exit(failed ? 1 : 0)
