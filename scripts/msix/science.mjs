// Exercita a cópia distribuída com entrevistas inventadas, sem rede nem credenciais.
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { corpus } from '../mac-check/corpus.mjs'

const root = resolve(process.argv[2])
const data = process.env.LABIIA_DATA_DIR
assert(data)
function send(exe, args, request) {
  const child = spawnSync(join(root, exe), args, {
    cwd: data, input: JSON.stringify(request) + '\n', encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024, timeout: 120000
  })
  assert.equal(child.status, 0, child.error?.message || child.stderr)
  return child.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line))
}
const [hello] = send('labiia_quali.exe', ['--mcp'], {
  jsonrpc: '2.0', method: 'initialize', id: 1,
  params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
})
assert(hello.result?.serverInfo)
console.log('MCP initialize OK')
const units = corpus().map(({ name, text }, i) => ({ id: String(i), name, text, variables: [] }))
for (const testId of ['bigrams', 'trigrams']) {
  const lines = send('labiia-node.exe', [join(root, 'helper/labiia-helper.cjs'), '--resources', root, '--data', data], {
    id: 2, method: 'lexical.run', params: { runId: testId, testId, language: 'pt', params: {}, units }
  })
  const reply = lines.find(row => row.id === 2)
  assert(reply?.ok && reply.result?.ok, reply?.error || reply?.result?.detail || reply?.result?.error)
  assert(reply.result.files.some(f => f.name.endsWith('.csv') && f.data.length > 100))
  console.log(testId, reply.result.summary)
}
