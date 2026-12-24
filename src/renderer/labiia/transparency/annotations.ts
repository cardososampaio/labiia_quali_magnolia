/**
 * The coded passages of a report in the W3C Web Annotation Data Model
 * (https://www.w3.org/TR/annotation-model/), one JSON-LD file: a collection
 * with one page. It is written from the same model as the page, so it says
 * nothing the page doesn't: positions count code points of the published
 * text (of the document, or of the answer or excerpt named by the fragment),
 * and where something is hidden they are positions in the text with its mark.
 */
import type { ReportBlock, ReportCode, ReportDocument, ReportModel, ReportPassage } from './model'
import { urn } from './model'

/** How much text around a passage identifies it. */
const AROUND = 32

const FRAGMENTS = { page: 'http://tools.ietf.org/rfc/rfc3778', time: 'http://www.w3.org/TR/media-frags/' }

function target(doc: ReportDocument, passage: ReportPassage, block: ReportBlock | undefined, points: string[] | undefined) {
  const source = { id: block?.source ?? urn(doc.guid), 'dc:title': doc.name }
  if (block && points) {
    const start = passage.start!
    const end = passage.end!
    return {
      source,
      selector: [
        {
          type: 'TextQuoteSelector',
          exact: points.slice(start, end).join(''),
          prefix: points.slice(Math.max(0, start - AROUND), start).join(''),
          suffix: points.slice(end, end + AROUND).join('')
        },
        { type: 'TextPositionSelector', start, end }
      ]
    }
  }
  const { fragment } = passage
  return { source, ...(fragment ? { selector: { type: 'FragmentSelector', conformsTo: FRAGMENTS[fragment.kind], value: fragment.value } } : {}) }
}

export function toAnnotations(model: ReportModel): string {
  const codes = new Map<string, ReportCode>()
  const walk = (list: ReportCode[]): void => list.forEach((c) => { codes.set(c.key, c); walk(c.children) })
  walk(model.codes)

  const items = model.documents.flatMap((doc) => {
    const blocks = new Map(doc.blocks.map((b) => [b.id, { block: b, points: Array.from(b.text) }]))
    return doc.passages.map((passage) => {
      const found = passage.block ? blocks.get(passage.block) : undefined
      const people = passage.authors.map((name) => ({ type: 'Person', name }))
      return {
        id: urn(passage.guid),
        type: 'Annotation',
        motivation: 'tagging',
        ...(people.length ? { creator: people.length === 1 ? people[0] : people } : {}),
        ...(passage.date ? { created: passage.date } : {}),
        body: [
          ...passage.codes.map((k) => ({ type: 'TextualBody', purpose: 'tagging', value: codes.get(k)!.name })),
          ...passage.memos.map((m) => ({ type: 'TextualBody', purpose: 'commenting', value: [m.title, m.content].filter(Boolean).join('\n') }))
        ],
        target: target(doc, passage, found?.block, found?.points)
      }
    })
  })

  const page = `urn:uuid:${crypto.randomUUID()}`
  return JSON.stringify({
    '@context': 'http://www.w3.org/ns/anno.jsonld',
    id: `urn:uuid:${crypto.randomUUID()}`,
    type: 'AnnotationCollection',
    label: model.title,
    generator: { type: 'Software', name: 'labiia_quali' },
    generated: model.generatedAt,
    total: items.length,
    // A page holds at least one annotation: with none, there is no page.
    ...(items.length ? { first: { id: page, type: 'AnnotationPage', startIndex: 0, items }, last: page } : {})
  }, null, 2)
}
