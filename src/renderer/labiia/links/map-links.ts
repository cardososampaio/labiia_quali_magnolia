/**
 * Relations on relationship maps. A connection of a map may point at a
 * relation of the project (`linkGuid`): its name and arrows are then worked
 * out from the relation whenever it is drawn, so every map follows it.
 *
 * The connection also keeps the name and arrows it had last. That is what
 * remains when the relation is deleted: a free label. `linkGuid` stays, so
 * that Undo brings the relation back to the maps too.
 */
import type { MapConnection, MapElement } from '../../components/Analysis/RelationshipMap/types'
import { ELEMENT_DIMS } from '../../components/Analysis/RelationshipMap/types'
import { useCodeStore } from '../../stores/code-store'
import { useProjectStore } from '../../stores/project-store'
import { useRelationshipMapStore, type MapInstance } from '../../stores/relationship-map-store'
import { generateGuid } from '../../utils/guid'
import type { LabiiaData, Link, LinkEnd } from '../state/model'
import { labiiaData, useLabiiaState } from '../state/store'
import { familyOf } from '../system-codes'
import { createLink, endName, existingLink, linkTypeName, linkTypeOf, updateLink } from './edit'

type Point = { x: number; y: number }

/** What a box of a map stands for in a relation: a code, a case or an attribute. */
export function endOfElement(el: MapElement | undefined): LinkEnd | null {
  if (!el?.entityGuid) return null
  if (el.kind === 'tag-category') return { kind: 'category', guid: el.entityGuid }
  if (el.kind !== 'code') return null
  const family = familyOf(el.entityGuid, useCodeStore.getState().codes)
  if (family === 'records') return null
  return { kind: family === 'cases' ? 'case' : 'code', guid: el.entityGuid }
}

const stands = (el: MapElement | undefined, end: LinkEnd): boolean =>
  !!el && el.entityGuid === end.guid && el.kind === (end.kind === 'category' ? 'tag-category' : 'code')

const indexes = new WeakMap<Link[], Map<string, Link>>()

function linkByGuid(data: LabiiaData, guid: string): Link | undefined {
  let index = indexes.get(data.links)
  if (!index) indexes.set(data.links, (index = new Map(data.links.map((l) => [l.guid, l]))))
  return index.get(guid)
}

/** The relation a connection shows. Null for a free connection, and for one
 *  whose relation is gone or no longer joins these two boxes. `forward`: the
 *  relation reads from the connection's start to its end. */
export function linkShown(
  conn: MapConnection, byId: ReadonlyMap<string, MapElement>, data: LabiiaData = labiiaData()
): { link: Link; forward: boolean } | null {
  if (!conn.linkGuid) return null
  const link = linkByGuid(data, conn.linkGuid)
  if (!link || !linkTypeOf(link.typeGuid, data)) return null
  const a = byId.get(conn.fromId)
  const b = byId.get(conn.toId)
  if (stands(a, link.from) && stands(b, link.to)) return { link, forward: true }
  if (stands(a, link.to) && stands(b, link.from)) return { link, forward: false }
  return null
}

export const elementsById = (elements: readonly MapElement[]): Map<string, MapElement> => new Map(elements.map((e) => [e.id, e]))

/** The connections as they are to be drawn. The very same array when no
 *  relation changes what any of them already says. */
export function drawnConnections(connections: MapConnection[], elements: MapElement[], data: LabiiaData = labiiaData()): MapConnection[] {
  if (!connections.some((c) => c.linkGuid)) return connections
  const byId = elementsById(elements)
  let changed = false
  const out = connections.map((conn) => {
    const shown = linkShown(conn, byId, data)
    if (!shown) return conn
    const type = linkTypeOf(shown.link.typeGuid, data)!
    const label = linkTypeName(type)
    const directed = type.direction === 'directed'
    const arrowTo = directed && shown.forward
    const arrowFrom = directed && !shown.forward
    if (conn.label === label && conn.arrowFrom === arrowFrom && conn.arrowTo === arrowTo) return conn
    changed = true
    return { ...conn, label, arrowFrom, arrowTo }
  })
  return changed ? out : connections
}

/**
 * Keeps what every map remembers of its relations up to date, so that a
 * relation deleted later leaves its latest name. Maps only worked out their
 * drawing from it, so this marks nothing as edited.
 */
function rememberLinks(data: LabiiaData): void {
  let changedMaps = false
  const maps: Record<string, MapInstance> = {}
  for (const [guid, map] of Object.entries(useRelationshipMapStore.getState().maps)) {
    const connections = drawnConnections(map.connections, map.elements, data)
    const saved = map.lastSavedSnapshot
    const savedConnections = drawnConnections(saved.connections, saved.elements, data)
    const same = connections === map.connections && savedConnections === saved.connections
    changedMaps ||= !same
    maps[guid] = same ? map : { ...map, connections, lastSavedSnapshot: { ...saved, connections: savedConnections } }
  }
  if (changedMaps) useRelationshipMapStore.setState({ maps })

  let changedAnalyses = false
  const analyses = (useProjectStore.getState().savedAnalyses ?? []).map((a) => {
    const config = a.config as { elements?: MapElement[]; connections?: MapConnection[] }
    if (a.toolType !== 'relationship-map' || !config?.connections) return a
    const connections = drawnConnections(config.connections, config.elements ?? [], data)
    if (connections === config.connections) return a
    changedAnalyses = true
    return { ...a, config: { ...config, connections } }
  })
  if (changedAnalyses) useProjectStore.setState({ savedAnalyses: analyses })
}

useLabiiaState.subscribe((now, before) => {
  if (now.data.links !== before.data.links || now.data.linkTypes !== before.data.linkTypes) rememberLinks(now.data)
})

/** The relations already recorded between the two, whichever way round. */
export function linksBetween(a: LinkEnd, b: LinkEnd, data: LabiiaData = labiiaData()): Link[] {
  const is = (x: LinkEnd, y: LinkEnd): boolean => x.kind === y.kind && x.guid === y.guid
  return data.links.filter((l) => (is(l.from, a) && is(l.to, b)) || (is(l.from, b) && is(l.to, a)))
}

/** The connection, showing this relation. */
export function showLink(conn: MapConnection, elements: MapElement[], linkGuid: string): MapConnection {
  return drawnConnections([{ ...conn, linkGuid }], elements)[0]
}

/**
 * Says what one box is to the other. A connection that already shows a
 * relation has that relation's type changed (on every map that shows it);
 * otherwise the relation that says so is used, or made. A directed one reads
 * the way the arrow already drawn points, if there is one. Null when it
 * can't be done.
 */
export function relateConnection(conn: MapConnection, elements: MapElement[], typeGuid: string): MapConnection | null {
  const byId = elementsById(elements)
  const a = endOfElement(byId.get(conn.fromId))
  const b = endOfElement(byId.get(conn.toId))
  if (!a || !b) return null
  const shown = linkShown(conn, byId)
  let guid: string | null
  if (shown) {
    const { link } = shown
    guid = updateLink(link.guid, { typeGuid }) ? link.guid : existingLink(typeGuid, link.from, link.to)?.guid ?? null
  } else {
    const [from, to] = conn.arrowFrom && !conn.arrowTo ? [b, a] : [a, b]
    guid = createLink({ typeGuid, from, to })
  }
  return guid ? showLink(conn, elements, guid) : null
}

/** A free label again, with what it said and pointed at. The relation stays in the project. */
export function unlinkConnection(conn: MapConnection, elements: MapElement[]): MapConnection {
  const { linkGuid: _gone, ...free } = drawnConnections([conn], elements)[0]
  return free
}

/** A label typed by hand. One that is changed is no longer a relation's. */
export function relabelConnection(conn: MapConnection, label: string): MapConnection {
  if (conn.label === label) return conn
  const { linkGuid: _gone, ...free } = conn
  return { ...free, label }
}

/** A place near `at` where the box covers no other. */
function freeSpot(elements: readonly MapElement[], at: Point, width: number, height: number): Point {
  const covers = (y: number): boolean =>
    elements.some((e) => e.x < at.x + width && at.x < e.x + e.width && e.y < y + height && y < e.y + e.height)
  let y = at.y
  while (covers(y)) y += height + 16
  return { x: at.x, y }
}

function elementFor(end: LinkEnd, at: Point, elements: readonly MapElement[]): MapElement {
  const kind = end.kind === 'category' ? 'tag-category' : 'code'
  const { w, h } = ELEMENT_DIMS[kind]
  const color = end.kind === 'category' ? undefined : useCodeStore.getState().findCode(end.guid)?.color
  return {
    id: generateGuid(), kind, label: endName(end), entityGuid: end.guid, ...(color ? { codeColor: color } : {}),
    ...freeSpot(elements, at, w, h), width: w, height: h
  }
}

/** The relations that join two things already on the map and are not drawn there. */
export function linksToBring(elements: readonly MapElement[], connections: readonly MapConnection[], data: LabiiaData = labiiaData()): Link[] {
  const on = new Set(elements.filter((e) => e.entityGuid && (e.kind === 'code' || e.kind === 'tag-category')).map((e) => `${e.kind === 'code' ? '' : 'c'}${e.entityGuid}`))
  const key = (end: LinkEnd): string => `${end.kind === 'category' ? 'c' : ''}${end.guid}`
  const drawn = new Set(connections.map((c) => c.linkGuid))
  return data.links.filter((l) => !drawn.has(l.guid) && on.has(key(l.from)) && on.has(key(l.to)))
}

/**
 * Draws these relations on a map, adding the boxes that are missing around
 * `at`. One already drawn is left as it is; an unlabelled connection between
 * the two becomes the relation's.
 */
export function bringLinks(
  map: { elements: MapElement[]; connections: MapConnection[] }, links: readonly Link[], at: Point
): { elements: MapElement[]; connections: MapConnection[] } {
  const elements = [...map.elements]
  const connections = [...map.connections]
  const drawn = new Set(connections.map((c) => c.linkGuid))
  const boxes = new Map<string, MapElement>()
  const key = (end: LinkEnd): string => `${end.kind === 'category' ? 'c' : ''}${end.guid}`
  for (const e of elements) {
    if (!e.entityGuid || (e.kind !== 'code' && e.kind !== 'tag-category')) continue
    const k = `${e.kind === 'code' ? '' : 'c'}${e.entityGuid}`
    if (!boxes.has(k)) boxes.set(k, e)
  }
  for (const link of links) {
    if (drawn.has(link.guid) || !endName(link.from) || !endName(link.to)) continue
    let from = boxes.get(key(link.from))
    let to = boxes.get(key(link.to))
    if (!from) {
      from = elementFor(link.from, to ? { x: to.x - 260, y: to.y } : at, elements)
      elements.push(from)
      boxes.set(key(link.from), from)
    }
    if (!to) {
      to = elementFor(link.to, { x: from.x + from.width + 100, y: from.y }, elements)
      elements.push(to)
      boxes.set(key(link.to), to)
    }
    const a = from.id
    const b = to.id
    const i = connections.findIndex((c) => !c.linkGuid && !c.label && ((c.fromId === a && c.toId === b) || (c.fromId === b && c.toId === a)))
    if (i >= 0) connections[i] = { ...connections[i], linkGuid: link.guid }
    else connections.push({ id: generateGuid(), fromId: a, toId: b, arrowFrom: false, arrowTo: false, label: '', linkGuid: link.guid })
    drawn.add(link.guid)
  }
  return { elements, connections: drawnConnections(connections, elements) }
}
