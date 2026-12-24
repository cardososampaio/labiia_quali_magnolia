// Every operation the program records in the project's history is said in
// words, in each language: a new action without a text would show as a key in
// the History window and in transparency reports.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { i18n, t } from '../../src/renderer/i18n'
import { EVENT_ACTIONS, describeEvent, eventTitle } from '../../src/renderer/labiia/history/describe'
import type { EventScope, ProjectEvent } from '../../src/renderer/labiia/state/model'

const RENDERER = 'src/renderer'
// Line ends as git writes them: a Windows checkout has CRLF.
const read = (path: string): string => readFileSync(join(RENDERER, path), 'utf-8').replace(/\r\n/g, '\n')
const files = (dir: string): string[] => readdirSync(join(RENDERER, dir)).flatMap((name) => {
  const path = dir ? `${dir}/${name}` : name
  return statSync(join(RENDERER, path)).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []
})
const literals = (source: string, re: RegExp): string[] => [...source.matchAll(re)].map((m) => m[1] ?? m[2])

/** The actions of the places that don't write them out where they record. */
const DYNAMIC: Record<string, () => string[]> = {
  'labiia/attributes/attribute-grid-actions.ts': () =>
    literals(/type EditAction = ([^\n]+)/.exec(read('labiia/attributes/attribute-grid-actions.ts'))![1], /'([\w-]+)'/g),
  'labiia/agreement/apply.ts': () =>
    literals(/export type Choice =([\s\S]*?)\n\n/.exec(read('labiia/agreement/reconcile.ts'))![1], /kind: '([\w-]+)'/g)
      // Choosing one coder's version is recorded as keeping it.
      .map((k) => (k === 'coder' ? 'keep' : k)),
  // Coding in one go is recorded with where its passages came from.
  'labiia/text-match/code-results.ts': () =>
    literals(/action: ((?:'[\w-]+' ?\|? ?)+)\): number/.exec(read('labiia/text-match/code-results.ts'))![1], /'([\w-]+)'/g),
  // Exports of every window pass through the platform bridge.
  'labiia/history/record.ts': () => {
    const bridge = read('platform/tauri-api.ts')
    const lines = bridge.split('\n')
    const calls = lines.filter((line, i) => line.includes('exported(') || lines[i - 1]?.includes('exported(')).join('\n')
      .replace(/gated\(\w+, '[\w-]+'/g, '') // the kind of file being masked, not an action
    const byExtension = /function kindOfFile[\s\S]*?\n}/.exec(bridge)?.[0] ?? ''
    // The kind is the second argument, or a choice between kinds.
    const chosen = /(?:\?|:)\s*'([a-z][a-z-]+)'/g
    return [...literals(calls, /, '([a-z][a-z-]+)'(?=[,)])/g), ...literals(calls, chosen), ...literals(byExtension, chosen)]
  }
}

/** Every [scope, action] written in a file that records events. */
function recorded(): { file: string; scope: string; action: string }[] {
  return files('').filter((f) => f !== 'labiia/state/edit.ts').flatMap((file) => {
    const source = read(file)
    if (!/\brecordEvents?\(/.test(source)) return []
    return [...source.matchAll(/\bscope: '([\w-]+)'/g)].flatMap((m) => {
      const scope = m[1]
      if (!(scope in EVENT_ACTIONS)) return []
      const rest = source.slice(m.index + m[0].length, m.index + m[0].length + 300)
      const action = /\baction\b(?:\s*:\s*([^\n]*?))?(?=,|\s*\n|\s*\})/.exec(rest)
      expect(action, `${file}: scope '${scope}' without an action`).not.toBeNull()
      const written = action![1]
      const own = written ? literals(written.replace(/[!=]==?\s*'[\w-]+'/g, ''), /'([\w-]+)'/g) : []
      // What is left of the expression after its texts and conditions is a value from elsewhere.
      const dynamic = !written || /(\?|:)\s*[a-z][\w.]*\s*$/i.test(written) || /^[a-z][\w.]*$/i.test(written)
      if (dynamic) expect(Object.keys(DYNAMIC), `${file}: an action that is not written out`).toContain(file)
      return [...own, ...(dynamic ? DYNAMIC[file]?.() ?? [] : [])].map((a) => ({ file, scope, action: a }))
    })
  })
}

type Tree = { [key: string]: string | Tree }
const catalogue = (language: string): Tree => JSON.parse(read(`locales/${language}.json`)) as Tree
const at = (tree: Tree, key: string): unknown => key.split('.').reduce<unknown>((o, part) => (o as Tree | undefined)?.[part], tree)

describe('the history in words', () => {
  it('lists every action the program records', () => {
    const found = recorded()
    expect(found.length).toBeGreaterThan(40)
    for (const { file, scope, action } of found) {
      expect(EVENT_ACTIONS[scope as EventScope], `${file}: ${scope}.${action}`).toContain(action)
    }
  })

  it.each(['en', 'pt-BR', 'es'])('has a text for every scope and action (%s)', (language) => {
    const texts = catalogue(language)
    const missing = Object.entries(EVENT_ACTIONS).flatMap(([scope, actions]) => [
      `labiia.history.scope.${scope}`,
      ...actions.map((action) => `labiia.history.event.${scope}.${action}`)
    ]).filter((key) => typeof at(texts, key) !== 'string')
    expect(missing).toEqual([])
  })

  it('says what was done, on what and how many, in the interface language', async () => {
    const event = (e: Partial<ProjectEvent>): ProjectEvent => ({ id: '1', at: '2026-03-01T10:00:00Z', user: 'u', origin: 'edit', scope: 'case', action: 'create', ...e })
    await i18n.changeLanguage('pt-BR')
    expect(describeEvent(event({ target: { name: 'Ana' } }), t)).toBe('Caso criado: Ana')
    expect(describeEvent(event({ action: 'rename', target: { name: 'Bia' }, before: 'Ana', after: 'Bia' }), t)).toBe('Caso renomeado: Ana → Bia')
    expect(describeEvent(event({ action: 'role', after: 'moderator', counts: { cases: 1 } }), t)).toBe('Papel alterado: Moderador(a) · 1 caso')
    expect(describeEvent(event({ scope: 'export', action: 'transparency', after: 'masked', counts: { documents: 2, passages: 5, codes: 0 } }), t))
      .toBe('Relatório de transparência exportado: com conteúdo sensível ocultado · 2 documentos, 5 trechos')
    await i18n.changeLanguage('es')
    expect(describeEvent(event({ scope: 'redaction', action: 'terms', counts: { terms: 3 } }), t)).toBe('Lista de términos sensibles modificada: 3 términos')
    await i18n.changeLanguage('en')
  })

  it('keeps an action of a later version readable', () => {
    expect(eventTitle({ id: '1', at: '', user: '', origin: 'edit', scope: 'case', action: 'from-the-future' }, t)).toBe('Cases: from-the-future')
  })
})
