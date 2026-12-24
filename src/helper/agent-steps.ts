/**
 * The connector of a conversation the program started: an MCP server over
 * stdin and stdout that offers only the tools of the analysis steps and
 * passes each call to the helper (`ai/hosted/door.ts`). It holds no project
 * and no text: the port and the key of its conversation come in its
 * environment.
 */
import { connect } from 'node:net'
import { createInterface } from 'node:readline'
import specs from '../renderer/utils/ai/tool-specs.json'
import { STEP_TOOLS } from './ai/hosted/step-tools'

const PORT = Number(process.env.LABIIA_STEPS_PORT)
const TOKEN = process.env.LABIIA_STEPS_TOKEN ?? ''
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

// The name of the conversation is for apps with several; here each has its own.
const tools = (specs as { name: string; description: string; schema: { properties: Record<string, unknown> } }[])
  .filter((t) => STEP_TOOLS.includes(t.name))
  .map((t) => {
    const { conversation: _none, ...properties } = t.schema.properties
    return { name: t.name, description: t.description, inputSchema: { ...t.schema, properties } }
  })

function forward(name: string, input: unknown): Promise<{ content: string; isError: boolean }> {
  return new Promise((resolve) => {
    const gone = (): void => resolve({ content: 'labiia_quali is no longer waiting for this conversation. End it now.', isError: true })
    const socket = connect(PORT, '127.0.0.1', () => socket.write(JSON.stringify({ token: TOKEN, name, input }) + '\n'))
    let text = ''
    socket.setEncoding('utf8')
    socket.on('data', (d: string) => (text += d))
    socket.on('error', gone)
    socket.on('end', () => {
      try {
        resolve(JSON.parse(text) as { content: string; isError: boolean })
      } catch {
        gone()
      }
    })
  })
}

async function answer(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case 'initialize': {
      const asked = String(params.protocolVersion ?? '')
      return {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'labiia_quali', version: '1' }
      }
    }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools }
    case 'tools/call': {
      const r = await forward(String(params.name ?? ''), params.arguments ?? {})
      return { content: [{ type: 'text', text: r.content }], isError: r.isError }
    }
    default:
      return undefined
  }
}

createInterface({ input: process.stdin, crlfDelay: Infinity })
  .on('line', (line) => {
    let msg: { id?: unknown; method?: unknown; params?: unknown }
    try {
      msg = JSON.parse(line) as typeof msg
    } catch {
      return
    }
    if (msg.id === undefined || msg.id === null) return
    void answer(String(msg.method), (msg.params ?? {}) as Record<string, unknown>).then((result) => {
      const body = result === undefined ? { error: { code: -32601, message: 'Method not found' } } : { result }
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...body }) + '\n')
    })
  })
  .on('close', () => process.exit(0))
