#!/usr/bin/env node
// Fills resources/ai/analise-tematica-reflexiva/ with the reflexive thematic
// analysis skill exactly as its repository holds it at one commit, and
// writes VERSAO.txt (commit, version, date of the copy).
//
// Use:
//   node scripts/ai/update-atr-skill.mjs <clone-local-da-skill> [--commit <sha>]
//
// The rule: the skill goes in unchanged. The files are read from the clone's
// git objects at the commit (the pinned one unless --commit is given), not
// from its working tree, so a checkout that rewrote line ends
// (core.autocrlf) or holds local edits cannot change a byte. Everything the
// commit holds is copied; .git is not part of a commit. The target folder is
// emptied first, so a file the skill dropped does not linger. The repository
// keeps these files byte for byte through .gitattributes (-text).

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The skill version the program ships. */
const PINNED_COMMIT = '3fb9a8984ad2d75e24e50fe1e076c0eb24a7fef9'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const target = join(repo, 'resources', 'ai', 'analise-tematica-reflexiva')

function fail(message) {
  console.error(message)
  process.exit(1)
}

const args = process.argv.slice(2)
let commit = PINNED_COMMIT
let clone
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--commit') commit = args[++i] ?? fail('--commit precisa de um valor')
  else if (!clone) clone = resolve(args[i])
  else fail(`argumento a mais: ${args[i]}`)
}
if (!clone) fail('uso: node scripts/ai/update-atr-skill.mjs <clone-local-da-skill> [--commit <sha>]')
if (!existsSync(join(clone, '.git'))) fail(`não é um clone git: ${clone}`)

const git = (...a) => execFileSync('git', ['-C', clone, ...a], { maxBuffer: 256 * 1024 * 1024 })

const full = git('rev-parse', '--verify', `${commit}^{commit}`).toString().trim()
const entries = git('ls-tree', '-r', '-z', full)
  .toString()
  .split('\0')
  .filter(Boolean)
  .map((line) => {
    const [meta, path] = line.split('\t')
    const [mode, type, object] = meta.split(' ')
    return { mode, type, object, path }
  })

for (const e of entries) {
  // Only plain files: a link or submodule could point outside the folder.
  if (e.type !== 'blob' || !['100644', '100755'].includes(e.mode)) fail(`entrada não suportada: ${e.path} (${e.mode})`)
  const parts = e.path.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.includes('\\') || p.includes(':'))) fail(`caminho recusado: ${e.path}`)
}
if (!entries.some((e) => e.path === 'SKILL.md')) fail('o commit não tem SKILL.md')

const cff = git('show', `${full}:CITATION.cff`).toString()
const version = cff.match(/^version:\s*"?([^"\r\n]+)"?\s*$/m)?.[1]
if (!version) fail('CITATION.cff não diz a versão')

rmSync(target, { recursive: true, force: true })
for (const e of entries) {
  const out = join(target, ...e.path.split('/'))
  if (!out.startsWith(target + sep)) fail(`caminho recusado: ${e.path}`)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, git('cat-file', 'blob', e.object))
}

const today = new Date().toISOString().slice(0, 10)
writeFileSync(
  join(target, 'VERSAO.txt'),
  [
    'Skill: analise-tematica-reflexiva (Análise Temática Reflexiva, labiia-lab)',
    `Versão: ${version}`,
    `Commit: ${full}`,
    `Data da cópia: ${today}`,
    'Licença: CC BY 4.0 (ver LICENSE)',
    'Cópia sem nenhuma alteração; gerada por scripts/ai/update-atr-skill.mjs.',
    ''
  ].join('\n')
)
console.log(`${entries.length} arquivos copiados (versão ${version}, commit ${full.slice(0, 12)})`)
