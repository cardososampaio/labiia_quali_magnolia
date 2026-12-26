/**
 * What labiia_quali keeps in a project beyond what Magnolia does: cases,
 * extraction records, relations between codes, what each attribute means,
 * sensitive passages, and the project's history.
 *
 * It is one field of the project (`labiiaState`), saved in entries of its
 * own in the file (crates/magnolia-core/src/qdpx/labiia_state.rs). Cases and
 * the evidence of records are ordinary codes and codings, so other programs
 * show them; this holds only what codes and codings have no place for.
 *
 * Everything here points at codes, documents and passages by guid. A guid
 * read from the file is put in capitals, as the program writes them, so a
 * file edited elsewhere still matches.
 */

export const STATE_FIELD = 'labiiaState'
export const STATE_FORMAT = 1

/** What an attribute can be given to. */
export type SubjectRef =
  | { kind: 'document'; sourceGuid: string }
  /** A row of a spreadsheet or survey. */
  | { kind: 'respondent'; sourceGuid: string; id: string }
  | { kind: 'question'; sourceGuid: string; id: string }
  | { kind: 'case'; codeGuid: string }

export type CaseRole = 'participant' | 'moderator'

export interface CaseInfo {
  /** The code that holds the case's passages; its name and colour are the case's. */
  codeGuid: string
  role: CaseRole
  /** Labels this person was given in the texts ("Ana", "ANA", "P1"), to recognise them in the next one. */
  aliases: string[]
  /** Documents that are this case's from beginning to end (an individual interview). */
  wholeSourceGuids: string[]
  /** Cases that became part of this one: what was written about them elsewhere is found by it. */
  mergedFrom?: string[]
}

/** Why a subject has no value of an attribute, when somebody said why.
 *  Stored as these keys and translated only on screen and in exports. */
export type AbsentState = 'missing' | 'notApplicable'

export interface AttributeMeta {
  /** Whether a subject may have more than one value. Attributes from before this existed accept many. */
  cardinality: 'one' | 'many'
  /** How to fill it in: shown to people and sent to the AI. */
  description?: string
  /** Which subjects it is offered for; none listed means all. */
  appliesTo?: SubjectRef['kind'][]
  /** A list of two options shown as a checkbox. */
  display?: 'boolean'
  /** Which of the two options is "yes". */
  trueOption?: string
  /** An attribute the program itself uses: the one that marks what was read. */
  role?: 'reading'
  /** Subject key (attributes/subjects.ts) → the reason it has no value. */
  absent?: Record<string, AbsentState>
}

export type FieldType = 'text' | 'longtext' | 'date' | 'numeric' | 'list'

export interface FieldDef {
  guid: string
  name: string
  type: FieldType
  listOptions?: string[]
  cardinality: 'one' | 'many'
  description?: string
}

export interface RecordType {
  guid: string
  name: string
  description?: string
  /** The code that marks this type's evidence in the documents. */
  codeGuid: string
  fields: FieldDef[]
}

export type FieldValue = { state: 'filled'; values: string[] } | { state: 'missing' } | { state: 'notApplicable' }

/** A passage that supports a record or a relation. The place and the words
 *  are kept as well as the selection, which stops existing when it loses its
 *  last coding, and gets another guid when copies of a project are merged. */
export interface EvidenceRef {
  sourceGuid: string
  selectionGuid: string
  start?: number
  end?: number
  text?: string
  surveyCell?: { respondentId: string; questionId: string }
}

export interface ExtractionRecord {
  guid: string
  typeGuid: string
  /** Who or what the record is about. */
  about?: SubjectRef
  values: Record<string, FieldValue>
  evidence: EvidenceRef[]
  note?: string
  createdBy?: string
  createdAt: string
  modifiedAt?: string
  origin: 'manual' | 'ai'
}

export interface LinkType {
  guid: string
  /** One of the ready-made types, named in the interface's language. */
  key?: 'associated' | 'partOf' | 'causes' | 'contradicts' | 'isA' | 'propertyOf'
  /** The name of a type the researcher made, as written. */
  name?: string
  direction: 'directed' | 'symmetric' | 'none'
}

export type LinkEnd = { kind: 'code' | 'case' | 'category'; guid: string }

export interface Link {
  guid: string
  typeGuid: string
  from: LinkEnd
  to: LinkEnd
  comment?: string
  evidence?: EvidenceRef
  createdBy?: string
  createdAt: string
}

/** What a cited passage does to the summary it is cited in. */
export type CitationRole = 'supports' | 'qualifies' | 'contradicts'

/** A passage cited in the summary of a cell of a Framework Matrix. The text
 *  of the summary is the matrix's own; this only says what it rests on. */
export interface CellCitation {
  guid: string
  matrixGuid: string
  /** The cell, as the matrix keys its text (summaryKey). */
  cell: string
  evidence: EvidenceRef
  role: CitationRole
  note?: string
  createdBy?: string
  createdAt: string
}

/** Two relations with the same key say the same thing. */
export const linkKey = (l: Link): string => `${l.typeGuid}|${l.from.kind}|${l.from.guid}|${l.to.kind}|${l.to.guid}`

export interface RedactionState {
  sensitiveCodeGuids: string[]
  terms: { text: string; replacement: string }[]
}

export type EventScope =
  | 'document' | 'attribute' | 'case' | 'record' | 'recordType' | 'link' | 'citation'
  | 'coding-batch' | 'text-edit' | 'import' | 'export' | 'reconcile' | 'snapshot' | 'ai' | 'redaction'

/** One operation in the project's history. Names and counts, never the text
 *  of the documents: the history can be shared with people who may not read them. */
export interface ProjectEvent {
  id: string
  at: string
  user: string
  scope: EventScope
  action: string
  origin: 'edit' | 'undo' | 'redo' | 'import' | 'merge' | 'ai' | 'batch'
  target?: { guid?: string; name?: string }
  counts?: Record<string, number>
  before?: string
  after?: string
  justification?: string
}

/** What a spreadsheet's rows are to the lexical analyses: a text each, or one text together. */
export type LexicalUnitOfTable = 'row' | 'whole'

/** All of it but the history: what Undo brings back. */
export interface LabiiaData {
  cases: Record<string, CaseInfo>
  attributeMeta: Record<string, AttributeMeta>
  recordTypes: RecordType[]
  records: ExtractionRecord[]
  linkTypes: LinkType[]
  links: Link[]
  citations: CellCitation[]
  redaction: RedactionState
  defaults: { corpusLanguage?: 'pt' | 'es' | 'en' }
  tables: Record<string, { lexicalUnit: LexicalUnitOfTable }>
}

export interface LabiiaState extends LabiiaData {
  format: number
  events: ProjectEvent[]
}

export const EMPTY_DATA: LabiiaData = Object.freeze({
  cases: {}, attributeMeta: {}, recordTypes: [], records: [], linkTypes: [], links: [], citations: [],
  redaction: { sensitiveCodeGuids: [], terms: [] }, defaults: {}, tables: {}
}) as LabiiaData

// ── Reading ───────────────────────────────────────────────────────────

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x): x is Raw => !!x && typeof x === 'object') : [])
const str = (v: unknown): v is string => typeof v === 'string'
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter(str) : [])
const guid = (v: unknown): string => (str(v) ? v.toUpperCase() : '')
const guids = (v: unknown): string[] => strings(v).map(guid)
/** A subject key ("kind\0guid", "kind\0guid\0id": attributes/subjects.ts)
 *  with its guid in capitals, so the marks of a file edited elsewhere still
 *  find their subjects. */
const subjectKeyRead = (key: string): string => {
  const [kind, id, ...rest] = key.split('\u0000')
  return [kind, guid(id), ...rest].join('\u0000')
}
function readMeta(m: Raw): AttributeMeta {
  const absent = Object.entries(obj(m.absent)).flatMap(([key, state]) =>
    state === 'missing' || state === 'notApplicable' ? [[subjectKeyRead(key), state] as const] : [])
  const { absent: _read, ...rest } = m
  return {
    ...(rest as unknown as AttributeMeta),
    cardinality: oneOf(m.cardinality, ['one', 'many'], 'many'),
    ...(absent.length ? { absent: Object.fromEntries(absent) } : {})
  }
}
const oneOf = <T extends string>(v: unknown, all: readonly T[], otherwise: T): T => (all.includes(v as T) ? (v as T) : otherwise)

function byGuid<T>(v: unknown, read: (x: Raw, key: string) => T): Record<string, T> {
  return Object.fromEntries(Object.entries(obj(v)).map(([k, x]) => [guid(k), read(obj(x), guid(k))]))
}

function readSubject(v: unknown): SubjectRef | undefined {
  const s = obj(v)
  if (s.kind === 'case' && str(s.codeGuid)) return { kind: 'case', codeGuid: guid(s.codeGuid) }
  if (!str(s.sourceGuid)) return undefined
  if (s.kind === 'document') return { kind: 'document', sourceGuid: guid(s.sourceGuid) }
  if ((s.kind === 'respondent' || s.kind === 'question') && str(s.id)) return { kind: s.kind, sourceGuid: guid(s.sourceGuid), id: s.id }
  return undefined
}

function readEvidence(v: Raw): EvidenceRef {
  return { ...(v as unknown as EvidenceRef), sourceGuid: guid(v.sourceGuid), selectionGuid: guid(v.selectionGuid) }
}

function readValues(v: unknown): Record<string, FieldValue> {
  return byGuid(v, (x): FieldValue =>
    x.state === 'filled' ? { state: 'filled', values: strings(x.values) } : { state: oneOf(x.state, ['missing', 'notApplicable'], 'missing') })
}

function readEnd(v: unknown): LinkEnd {
  const e = obj(v)
  return { kind: oneOf(e.kind, ['code', 'case', 'category'], 'code'), guid: guid(e.guid) }
}

/** The state read from a project file. Anything missing or malformed falls
 *  back to nothing, so a damaged part never keeps a project from opening. */
export function normalizeState(v: unknown): { data: LabiiaData; events: ProjectEvent[] } {
  const raw = obj(v)
  if (Object.keys(raw).length === 0) return { data: EMPTY_DATA, events: [] }
  const redaction = obj(raw.redaction)
  const language = obj(raw.defaults).corpusLanguage
  return {
    data: {
      cases: byGuid(raw.cases, (c, key): CaseInfo => ({
        codeGuid: key,
        role: oneOf(c.role, ['participant', 'moderator'], 'participant'),
        aliases: strings(c.aliases),
        wholeSourceGuids: guids(c.wholeSourceGuids),
        ...(guids(c.mergedFrom).length > 0 ? { mergedFrom: guids(c.mergedFrom) } : {})
      })),
      attributeMeta: byGuid(raw.attributeMeta, readMeta),
      recordTypes: list(raw.recordTypes).filter((t) => str(t.guid)).map((t): RecordType => ({
        ...(t as unknown as RecordType),
        guid: guid(t.guid), name: str(t.name) ? t.name : '', codeGuid: guid(t.codeGuid),
        fields: list(t.fields).filter((f) => str(f.guid)).map((f): FieldDef => ({
          ...(f as unknown as FieldDef),
          guid: guid(f.guid), name: str(f.name) ? f.name : '',
          type: oneOf(f.type, ['text', 'longtext', 'date', 'numeric', 'list'], 'text'),
          cardinality: oneOf(f.cardinality, ['one', 'many'], 'one')
        }))
      })),
      records: list(raw.records).filter((r) => str(r.guid)).map((r): ExtractionRecord => {
        const { about: _about, ...rest } = r
        const about = readSubject(r.about)
        return {
          ...(rest as unknown as ExtractionRecord),
          guid: guid(r.guid), typeGuid: guid(r.typeGuid), ...(about ? { about } : {}),
          values: readValues(r.values), evidence: list(r.evidence).map(readEvidence),
          createdAt: str(r.createdAt) ? r.createdAt : '', origin: oneOf(r.origin, ['manual', 'ai'], 'manual')
        }
      }),
      linkTypes: list(raw.linkTypes).filter((t) => str(t.guid)).map((t): LinkType => ({
        ...(t as unknown as LinkType), guid: guid(t.guid), direction: oneOf(t.direction, ['directed', 'symmetric', 'none'], 'none')
      })),
      links: list(raw.links).filter((l) => str(l.guid)).map((l): Link => ({
        ...(l as unknown as Link),
        guid: guid(l.guid), typeGuid: guid(l.typeGuid), from: readEnd(l.from), to: readEnd(l.to),
        ...(l.evidence ? { evidence: readEvidence(obj(l.evidence)) } : {}), createdAt: str(l.createdAt) ? l.createdAt : ''
      })),
      citations: list(raw.citations).filter((c) => str(c.guid) && str(c.matrixGuid) && str(c.cell)).map((c): CellCitation => ({
        ...(c as unknown as CellCitation),
        guid: guid(c.guid), evidence: readEvidence(obj(c.evidence)),
        role: oneOf(c.role, ['supports', 'qualifies', 'contradicts'], 'supports'), createdAt: str(c.createdAt) ? c.createdAt : ''
      })),
      redaction: {
        sensitiveCodeGuids: guids(redaction.sensitiveCodeGuids),
        terms: list(redaction.terms).filter((t) => str(t.text)).map((t) => ({ text: t.text as string, replacement: str(t.replacement) ? t.replacement : '' }))
      },
      defaults: language === 'pt' || language === 'es' || language === 'en' ? { corpusLanguage: language } : {},
      tables: byGuid(raw.tables, (t) => ({ lexicalUnit: oneOf(t.lexicalUnit, ['row', 'whole'], 'whole') }))
    },
    // An action a later version records is kept: a history never loses entries.
    events: list(raw.events).filter((e) => str(e.id) && str(e.at) && str(e.scope) && str(e.action)).map((e): ProjectEvent => ({
      ...(e as unknown as ProjectEvent), user: str(e.user) ? e.user : '', origin: (str(e.origin) ? e.origin : 'edit') as ProjectEvent['origin']
    }))
  }
}
