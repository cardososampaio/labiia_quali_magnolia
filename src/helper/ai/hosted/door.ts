/**
 * Where the conversations the program starts reach it: a port on this
 * computer only, open while an analysis needs it. Each conversation has its
 * own random token, which opens nothing but the steps of its part.
 *
 * One line of JSON asks (`{token, name, input}`) and one answers
 * (`{content, isError}`), like the connector of the other apps.
 */
import { createServer, type Server, type Socket } from 'node:net'
import { randomBytes, timingSafeEqual } from 'node:crypto'

/** Longest request: an answer to a step. */
const MAX_REQUEST = 4 * 1024 * 1024

export type DoorCall = (name: string, input: Record<string, unknown>) => Promise<{ content: string; isError: boolean }>

export class Door {
  private server: Server | null = null
  private port = 0
  private readonly keys = new Map<string, DoorCall>()

  /** Opens the port (once) and gives a new conversation its key. */
  async let(call: DoorCall): Promise<{ port: number; token: string }> {
    if (!this.server) await this.listen()
    const token = randomBytes(32).toString('hex')
    this.keys.set(token, call)
    return { port: this.port, token }
  }

  /** The conversation ended: its key no longer opens anything. */
  end(token: string): void {
    this.keys.delete(token)
    if (this.keys.size === 0) {
      this.server?.close()
      this.server = null
    }
  }

  private listen(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = createServer((socket) => this.serve(socket))
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const at = server.address()
        this.port = typeof at === 'object' && at ? at.port : 0
        this.server = server
        // The port alone never keeps the helper running.
        server.unref()
        resolve()
      })
    })
  }

  private callFor(token: unknown): DoorCall | undefined {
    if (typeof token !== 'string') return undefined
    const given = Buffer.from(token)
    for (const [key, call] of this.keys) {
      const k = Buffer.from(key)
      if (k.length === given.length && timingSafeEqual(k, given)) return call
    }
    return undefined
  }

  private serve(socket: Socket): void {
    let text = ''
    socket.setEncoding('utf8')
    socket.on('error', () => socket.destroy())
    socket.on('data', (chunk: string) => {
      text += chunk
      if (text.length > MAX_REQUEST) return void socket.destroy()
      const end = text.indexOf('\n')
      if (end < 0) return
      socket.removeAllListeners('data')
      void this.answer(text.slice(0, end)).then((reply) => socket.end(JSON.stringify(reply) + '\n'))
    })
  }

  private async answer(line: string): Promise<{ content: string; isError: boolean }> {
    let ask: { token?: unknown; name?: unknown; input?: unknown }
    try {
      ask = JSON.parse(line) as typeof ask
    } catch {
      return { content: 'Refused.', isError: true }
    }
    const call = this.callFor(ask.token)
    if (!call || typeof ask.name !== 'string') return { content: 'Refused.', isError: true }
    try {
      return await call(ask.name, (ask.input && typeof ask.input === 'object' ? ask.input : {}) as Record<string, unknown>)
    } catch {
      return { content: 'labiia_quali could not do that.', isError: true }
    }
  }
}
