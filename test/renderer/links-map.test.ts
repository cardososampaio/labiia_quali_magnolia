// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Code } from '../../src/renderer/models/types'
import type { MapConnection, MapElement } from '../../src/renderer/components/Analysis/RelationshipMap/types'
import { SYSTEM_ROOT_GUID } from '../../src/renderer/labiia/system-codes'
import { loadLabiiaState, labiiaData } from '../../src/renderer/labiia/state/store'
import { READY_LINK_TYPES, createLink, createLinkType, deleteLinks, linksOf, updateLink } from '../../src/renderer/labiia/links/edit'
import {
  bringLinks, drawnConnections, endOfElement, linksToBring, relabelConnection, relateConnection, unlinkConnection
} from '../../src/renderer/labiia/links/map-links'
import { CodeRelationsDialog } from '../../src/renderer/labiia/links/CodeRelationsDialog'
import { MapCanvas } from '../../src/renderer/components/Analysis/RelationshipMap/MapCanvas'
import { buildExportSvg } from '../../src/renderer/components/Analysis/RelationshipMap/svg-export'
import { createRecord, createRecordType, deleteRecords } from '../../src/renderer/labiia/records/edit'
import { recordCard } from '../../src/renderer/labiia/links/map-record-card'
import { forgetAttribute } from '../../src/renderer/labiia/attributes/forget-attribute'
import { useRelationshipMapStore } from '../../src/renderer/stores/relationship-map-store'
import { useProjectStore } from '../../src/renderer/stores/project-store'
import { useCodeStore } from '../../src/renderer/stores/code-store'
import { useTagStore } from '../../src/renderer/stores/tag-store'
import { startUndoAfresh, useUndoStore } from '../../src/renderer/stores/undo-store'
import { i18n } from '../../src/renderer/i18n'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const code = (guid: string, name: string, children: Code[] = []): Code => ({ guid, name, isCodable: true, color: '#123456', children }) as Code
const CAUSES = READY_LINK_TYPES.find((t) => t.key === 'causes')!.guid
const CONTRADICTS = READY_LINK_TYPES.find((t) => t.key === 'contradicts')!.guid
const PART = READY_LINK_TYPES.find((t) => t.key === 'partOf')!.guid
const A = { kind: 'code' as const, guid: 'A' }
const B = { kind: 'code' as const, guid: 'B' }

const box = (id: string, entityGuid: string, kind: MapElement['kind'] = 'code', x = 0): MapElement =>
  ({ id, kind, entityGuid, label: entityGuid, x, y: 0, width: 160, height: 28 })
const wire = (id: string, fromId: string, toId: string, more: Partial<MapConnection> = {}): MapConnection =>
  ({ id, fromId, toId, arrowFrom: false, arrowTo: false, label: '', ...more })
const twoBoxes = [box('ea', 'A'), box('eb', 'B', 'code', 400)]

beforeEach(async () => {
  await i18n.changeLanguage('pt-BR')
  useProjectStore.getState().loadProject({ name: 'P', origin: '', users: [], filePath: 'C:/p.qdpx' })
  useRelationshipMapStore.getState().clearAll()
  useCodeStore.getState().setCodes([
    code('A', 'Renda'), code('B', 'Voto'),
    code(SYSTEM_ROOT_GUID.cases, 'Casos', [code('ANA', 'Ana')]),
    code(SYSTEM_ROOT_GUID.records, 'Fichas', [code('TIPO', 'Política')])
  ])
  useTagStore.setState({ categories: [{ guid: 'SEXO', name: 'Sexo', type: 'text' }], tags: [] })
  loadLabiiaState(undefined)
  startUndoAfresh()
})

/** Two maps of the same two codes, one open and one saved. */
function twoMaps(connections: MapConnection[]) {
  useRelationshipMapStore.getState().loadSavedMap('M1', 'um', { elements: twoBoxes, freeTexts: [], connections, pan: { x: 0, y: 0 } })
  useProjectStore.getState().setSavedAnalyses([{
    guid: 'M2', toolType: 'relationship-map', name: 'dois', createdDateTime: '', modifiedDateTime: '',
    config: { elements: twoBoxes, freeTexts: [], connections, pan: { x: 0, y: 0 } }
  } as never])
}
const open = () => useRelationshipMapStore.getState().maps.M1.connections[0]
const saved = () => (useProjectStore.getState().savedAnalyses![0].config as { connections: MapConnection[] }).connections[0]

describe('a relation and the maps that draw it', () => {
  it('is named by its type, with the arrow going its way', () => {
    const guid = createLink({ typeGuid: CAUSES, from: B, to: A })!
    const [drawn] = drawnConnections([wire('c', 'ea', 'eb', { linkGuid: guid })], twoBoxes)
    expect(drawn).toMatchObject({ label: 'é causa de', arrowFrom: true, arrowTo: false })
    updateLink(guid, { from: A, to: B })
    expect(drawnConnections([drawn], twoBoxes)[0]).toMatchObject({ arrowFrom: false, arrowTo: true })
    updateLink(guid, { typeGuid: CONTRADICTS })
    expect(drawnConnections([drawn], twoBoxes)[0]).toMatchObject({ label: 'contradiz', arrowFrom: false, arrowTo: false })
  })

  it('made on a map is a relation of the code, read the way the arrow pointed', () => {
    const conn = relateConnection(wire('c', 'ea', 'eb', { arrowFrom: true }), twoBoxes, CAUSES)!
    expect(linksOf(A)).toMatchObject([{ guid: conn.linkGuid, typeGuid: CAUSES, from: B, to: A }])
    expect(conn.label).toBe('é causa de')
  })

  it('made elsewhere can be brought to a map, with the boxes it lacks', () => {
    const guid = createLink({ typeGuid: CAUSES, from: A, to: { kind: 'category', guid: 'SEXO' } })!
    expect(linksToBring([twoBoxes[0]], [])).toEqual([])
    const map = bringLinks({ elements: [twoBoxes[0]], connections: [] }, labiiaData().links, { x: 0, y: 0 })
    expect(map.elements.map((e) => [e.kind, e.entityGuid])).toEqual([['code', 'A'], ['tag-category', 'SEXO']])
    expect(map.connections).toMatchObject([{ linkGuid: guid, label: 'é causa de', arrowTo: true }])
    // Once there, it is not drawn twice.
    expect(bringLinks(map, labiiaData().links, { x: 0, y: 0 }).connections).toHaveLength(1)
    expect(linksToBring(map.elements, map.connections)).toEqual([])
  })

  it('gives its name to an unlabelled wire already drawn between the two', () => {
    createLink({ typeGuid: CAUSES, from: A, to: B })
    const map = bringLinks({ elements: twoBoxes, connections: [wire('c', 'eb', 'ea')] }, labiiaData().links, { x: 0, y: 0 })
    expect(map.connections).toMatchObject([{ id: 'c', label: 'é causa de', arrowFrom: true }])
  })

  it('changes on every map when its type changes, and leaves its last name when deleted', () => {
    const guid = createLink({ typeGuid: CAUSES, from: A, to: B })!
    twoMaps([wire('c', 'ea', 'eb', { linkGuid: guid, label: 'é causa de', arrowTo: true })])
    updateLink(guid, { typeGuid: PART })
    expect([open().label, saved().label]).toEqual(['é parte de', 'é parte de'])
    deleteLinks([guid])
    for (const c of [open(), saved()]) {
      expect(drawnConnections([c], twoBoxes)[0]).toMatchObject({ label: 'é parte de', arrowTo: true })
    }
    // Keeping what a map remembers is not an edit of the map.
    expect(useRelationshipMapStore.getState().maps.M1.dirty).toBe(false)
  })

  it('comes back to the maps with Undo', () => {
    const guid = createLink({ typeGuid: CAUSES, from: A, to: B })!
    startUndoAfresh()
    twoMaps([wire('c', 'ea', 'eb', { linkGuid: guid, label: 'é causa de', arrowTo: true })])
    deleteLinks([guid])
    useUndoStore.getState().undo()
    expect(labiiaData().links).toHaveLength(1)
    updateLink(guid, { typeGuid: PART })
    expect(open().label).toBe('é parte de')
  })

  it('made on a map is taken back by one Undo, and the wire stays as a free label', () => {
    const conn = relateConnection(wire('c', 'ea', 'eb'), twoBoxes, CAUSES)!
    useUndoStore.getState().undo()
    expect(labiiaData().links).toEqual([])
    expect(drawnConnections([conn], twoBoxes)[0].label).toBe('é causa de')
  })

  it('has its type changed, not a second one added, when the wire already shows one', () => {
    const conn = relateConnection(wire('c', 'ea', 'eb'), twoBoxes, CAUSES)!
    const next = relateConnection(conn, twoBoxes, PART)!
    expect(next.linkGuid).toBe(conn.linkGuid)
    expect(labiiaData().links).toHaveLength(1)
  })

  it('stays in the project when its wire is unlinked or relabelled', () => {
    const conn = relateConnection(wire('c', 'ea', 'eb'), twoBoxes, CAUSES)!
    expect(unlinkConnection(conn, twoBoxes)).toEqual(wire('c', 'ea', 'eb', { label: 'é causa de', arrowTo: true }))
    expect(relabelConnection(conn, 'talvez').linkGuid).toBeUndefined()
    // Leaving the typed label as it was changes nothing.
    expect(relabelConnection(conn, conn.label)).toBe(conn)
    expect(labiiaData().links).toHaveLength(1)
  })

  it('joins codes, cases and attributes, not records or documents', () => {
    expect(endOfElement(box('x', 'ANA'))).toEqual({ kind: 'case', guid: 'ANA' })
    expect(endOfElement(box('x', 'SEXO', 'tag-category'))).toEqual({ kind: 'category', guid: 'SEXO' })
    expect(endOfElement(box('x', 'TIPO'))).toBeNull()
    expect(endOfElement(box('x', 'D', 'document'))).toBeNull()
    expect(relateConnection(wire('c', 'ea', 'd'), [...twoBoxes, box('d', 'D', 'document')], CAUSES)).toBeNull()
  })

  it('goes with the attribute that is deleted', () => {
    createLink({ typeGuid: CAUSES, from: A, to: { kind: 'category', guid: 'SEXO' } })
    forgetAttribute('SEXO')
    expect(labiiaData().links).toEqual([])
  })

  it('is exported with what it says now, and maps without relations are untouched', () => {
    const plain = [wire('c', 'ea', 'eb', { label: 'antigo' })]
    expect(drawnConnections(plain, twoBoxes)).toBe(plain)
    const type = createLinkType('influencia', 'directed')!
    const guid = createLink({ typeGuid: type, from: A, to: B })!
    const svg = buildExportSvg(twoBoxes, [wire('c', 'ea', 'eb', { linkGuid: guid, label: 'antigo' })], [])
    expect(svg).toContain('>influencia</text>')
    expect(svg).not.toContain('antigo')
    expect(svg).toContain('<polyline')
  })
})

describe('the box of a record', () => {
  it('says its type, whom it is about and its first fields, and is exported so', () => {
    const fields = [{ guid: 'F1', name: 'Ano', type: 'numeric' as const, cardinality: 'one' as const }, { guid: 'F2', name: 'Fonte', type: 'text' as const, cardinality: 'one' as const }]
    const typeGuid = createRecordType({ name: 'Programa social', fields })!
    const guid = createRecord({ typeGuid, about: { kind: 'case', codeGuid: 'ANA' }, values: { F1: { state: 'filled', values: ['2.5'] }, F2: { state: 'missing' } } })!
    expect(recordCard(guid)).toMatchObject({ type: 'Programa social', about: 'Sobre: Ana', lines: [{ name: 'Ano', value: '2,5' }, { name: 'Fonte', value: 'Não consta' }] })
    const element = { ...box('r', guid, 'record'), width: 220, height: 96 }
    const svg = buildExportSvg([element], [], [])
    for (const text of ['FICHA', 'Programa social', 'Sobre: Ana', 'Fonte: Não consta']) expect(svg).toContain(text)
    deleteRecords([guid])
    expect(recordCard(guid)).toBeNull()
  })
})

// ── On screen ─────────────────────────────────────────────────────────

let root: Root | null = null
function show(element: ReturnType<typeof createElement>): void {
  act(() => root?.unmount())
  document.body.innerHTML = '<div id="t"></div>'
  root = createRoot(document.getElementById('t')!)
  act(() => root!.render(element))
}
const button = (text: string): HTMLButtonElement => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
const click = (el: Element): void => { act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 })) }) }

const canvas = (props: Partial<Parameters<typeof MapCanvas>[0]>) => createElement(MapCanvas, {
  elements: twoBoxes, freeTexts: [], connections: [], pan: { x: 0, y: 0 }, zoom: 1,
  selectedElementIds: new Set<string>(), selectedConnectionIds: new Set<string>(), selectedFreeTextIds: new Set<string>(), addTextMode: false,
  onPanChange: () => {}, onZoomChange: () => {}, onElementMove: () => {}, onMultiElementMove: () => {}, onSelectElements: () => {},
  onSelectConnections: () => {}, onSelectFreeTexts: () => {}, onCreateConnection: () => {}, onToggleArrow: () => {},
  onUpdateConnectionLabel: () => {}, onReplaceConnection: () => {}, onBringLinks: () => {}, onDropElement: () => {},
  onCreateFreeText: () => {}, onUpdateFreeText: () => {}, onMoveFreeText: () => {}, onDeleteSelected: () => {}, onFocusFreeText: () => {},
  focusedFreeTextId: null, onElementDoubleClick: () => {}, onEditorReady: () => {}, onResizeFreeText: () => {},
  onElementRenderedHeight: () => {}, onAddMemoToElement: () => {}, onAddMemoOnCanvas: () => {}, onOpenAttachedMemo: () => {},
  ...props
})

describe('on screen', () => {
  beforeEach(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never
    SVGElement.prototype.getTotalLength ??= (() => 0) as never
  })

  it('the panel of a code adds a relation, lists it as a sentence and warns of a repeat', () => {
    show(createElement(CodeRelationsDialog, { codeGuid: 'A', onClose: () => {} }))
    click(button('Acrescentar relação'))
    const voto = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.startsWith('Voto'))!
    click(voto)
    click(button('Adicionar') ?? button('Acrescentar'))
    expect(linksOf(A)).toMatchObject([{ from: A, to: B }])
    expect(document.querySelector('.labiia-links-item')!.textContent).toContain('Renda está associado a Voto')
    click(button('Acrescentar relação'))
    click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.startsWith('Voto'))!)
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('Essa relação já existe.')
  })

  it('the label of a wire between two codes offers the types of relation', () => {
    const changed: MapConnection[] = []
    show(canvas({ connections: [wire('c', 'ea', 'eb', { label: 'talvez' })], onReplaceConnection: (c) => changed.push(c) }))
    click([...document.querySelectorAll('svg text')].find((x) => x.textContent === 'talvez')!.parentElement!)
    expect(document.querySelector<HTMLInputElement>('.labiia-links-menu input')!.value).toBe('talvez')
    click(button('é causa de'))
    expect(labiiaData().links).toMatchObject([{ typeGuid: CAUSES, from: A, to: B }])
    expect(changed).toMatchObject([{ linkGuid: labiiaData().links[0].guid, label: 'é causa de', arrowTo: true }])
  })

  it('takes a case dragged from the Cases panel', () => {
    const dropped: unknown[] = []
    show(canvas({ onDropElement: (kind, data) => dropped.push([kind, data.entityGuid, data.label]) }))
    const event = new Event('drop', { bubbles: true, cancelable: true })
    const payload: Record<string, string> = { 'application/x-labiia-cases': JSON.stringify([{ guid: 'ANA', name: 'Ana' }]) }
    Object.defineProperty(event, 'dataTransfer', { value: { getData: (type: string) => payload[type] ?? '' } })
    act(() => { document.querySelector('.map-canvas-bg')!.parentElement!.dispatchEvent(event) })
    expect(dropped).toEqual([['code', 'ANA', 'Ana']])
  })
})
