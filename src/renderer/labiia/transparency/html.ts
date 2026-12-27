/**
 * The transparency report as one page that opens with no connection: no
 * address outside the file, no font or image to fetch, and a policy in the
 * page itself that forbids the network and any script but its own.
 *
 * Every word from the project goes through `esc`. The interface's language
 * is the language of the page's own labels.
 */
import { formatDate, formatDateTime, t } from '../../i18n'
import { withDocumentLanguage } from '../../utils/document-language'
import { serviceAndModel } from '../ai/ai-connections-store'
import { PAGE_CSS, PAGE_SCRIPT } from './page-assets'
import type { DocumentKind, ReportBlock, ReportCode, ReportDocument, ReportMemo, ReportModel, ReportPassage } from './model'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' }
/** A carriage return is written as a reference: the page would otherwise drop
 *  it, and every position after it would be off by one. */
export const esc = (s: string): string => s.replace(/[&<>"'\r]/g, (c) => ENTITIES[c])

const L = (key: string, values?: Record<string, unknown>): string => esc(t(`labiia.transparency.page.${key}`, values ?? {}))

/** A large report repeats a few phrases and dates thousands of times, and
 *  translating or formatting each anew is what would make it slow. These are
 *  kept for one report only, which is written in one language. */
function phrases() {
  const words = new Map<string, string>()
  const days = new Map<string, string>()
  const once = (map: Map<string, string>, key: string, make: () => string): string =>
    map.get(key) ?? map.set(key, make()).get(key)!
  return {
    word: (key: string): string => once(words, key, () => L(key)),
    by: (who: string, date: string): string => once(words, `by\n${who}\n${date}`, () => L('codedByOn', { who, date })),
    day: (iso: string): string => once(days, iso.slice(0, 16), () => day(iso))
  }
}

/** How much of a passage its entry in a list repeats; the text itself is above. */
const EXCERPT = 200
const short = (text: string, max = EXCERPT): string => {
  const points = Array.from(text.slice(0, max * 2 + 2))
  return points.length <= max && text.length <= max * 2 + 2 ? text : `${points.slice(0, max).join('')}…`
}

const day = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : formatDate(d, { dateStyle: 'short' })
}
const moment = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : formatDateTime(d, { dateStyle: 'short', timeStyle: 'short' })
}

interface Index {
  codes: Map<string, ReportCode>
  /** Each passage's text and document, for the lists that point at it. */
  passages: Map<string, { passage: ReportPassage; document: string; text: string }>
  /** Style classes for the colours under a stretch of text, made as needed. */
  underlines: Map<string, string>
  say: ReturnType<typeof phrases>
}

function indexOf(model: ReportModel): Index {
  const codes = new Map<string, ReportCode>()
  const walk = (list: ReportCode[]): void => list.forEach((c) => { codes.set(c.key, c); walk(c.children) })
  walk(model.codes)
  const passages = new Map<string, { passage: ReportPassage; document: string; text: string }>()
  for (const doc of model.documents) {
    const blocks = new Map(doc.blocks.map((b) => [b.id, Array.from(b.text)]))
    for (const passage of doc.passages) {
      const text = passage.block ? blocks.get(passage.block)!.slice(passage.start, passage.end).join('') : ''
      passages.set(passage.id, { passage, document: doc.name, text })
    }
  }
  return { codes, passages, underlines: new Map(), say: phrases() }
}

/** One bar under the text for each colour of the codes there, four at most. */
function underline(index: Index, ids: string[]): string {
  const colors = new Set<string>()
  for (const id of ids) for (const key of index.passages.get(id)!.passage.codes) colors.add(index.codes.get(key)!.color)
  const shadow = [...colors].slice(0, 4).map((color, i) => `inset 0 -${(i + 1) * 2}px 0 ${color}`).join(',')
  return index.underlines.get(shadow) ?? index.underlines.set(shadow, `k${index.underlines.size + 1}`).get(shadow)!
}

const codeNames = (index: Index, passage: ReportPassage): string => passage.codes.map((k) => index.codes.get(k)!.name).join(', ')

/** A block's text with its passages marked. Nothing but the text itself is
 *  text in here, so the element's text is exactly what was published. */
function marked(index: Index, block: ReportBlock): string {
  const first = new Map<string, number>()
  const last = new Map<string, number>()
  block.segments.forEach((s, i) => {
    for (const id of s.ids) {
      if (!first.has(id)) first.set(id, i)
      last.set(id, i)
    }
  })
  const opening = block.segments.map(() => '')
  const closing = block.segments.map(() => '')
  for (const [id, i] of first) opening[i] += `<span id="s-${id}"></span>`
  for (const [id, i] of last) {
    const { passage } = index.passages.get(id)!
    closing[i] += `<a class="n" href="#${id}" data-n="${passage.number}" aria-label="${L('marker', { number: passage.number, codes: codeNames(index, passage) })}"></a>`
  }
  return block.segments.map((s, i) => {
    if (s.ids.length === 0) return esc(s.text)
    const depth = s.ids.length > 2 ? ' d3' : s.ids.length > 1 ? ' d2' : ''
    return `${opening[i]}<span class="h ${underline(index, s.ids)}${depth}" data-p="${s.ids.join(' ')}">${esc(s.text)}</span>${closing[i]}`
  }).join('')
}

function memos(list: ReportMemo[]): string {
  return list.map((m) => `<div class="memo"><strong>${L('memo')}${m.title ? `: ${esc(m.title)}` : ''}</strong>${m.about ? ` <span class="muted">(${esc(m.about)})</span>` : ''}\n${esc(m.content)}</div>`).join('')
}

function entry(index: Index, passage: ReportPassage): string {
  const { text } = index.passages.get(passage.id)!
  const codes = passage.codes.map((k) => `<a href="#${k}">${esc(index.codes.get(k)!.name)}</a>`).join(', ')
  const who = passage.authors.join(', ')
  const { say } = index
  const by = who && passage.date ? say.by(who, say.day(passage.date))
    : who ? L('codedBy', { who }) : passage.date ? esc(say.day(passage.date)) : ''
  return `<li id="${passage.id}" value="${passage.number}">` +
    (passage.block ? `<blockquote>${esc(short(text))}</blockquote>` : '') +
    (passage.place ? `<p class="meta">${esc(passage.place)}</p>` : '') +
    `<p class="codes">${say.word('codes')}: ${codes}</p>` +
    (by ? `<p class="by">${by}</p>` : '') +
    memos(passage.memos) +
    (passage.memoWithheld ? `<p class="meta">${say.word('memoWithheld')}</p>` : '') +
    (passage.block ? `<p><a href="#s-${passage.id}" data-go="${passage.id}">${say.word('seeInText')}</a></p>` : '') +
    '</li>'
}

const KINDS: Record<DocumentKind, string> = { text: 'kindText', pdf: 'kindPdf', transcript: 'kindTranscript', note: 'kindNote', survey: 'kindSurvey', image: 'kindImage' }

function article(index: Index, doc: ReportDocument, excerptsOnly: boolean): string {
  let heading = ''
  const blocks = doc.blocks.map((b) => {
    const own = b.heading && b.heading !== heading ? `<h4>${esc((heading = b.heading))}</h4>` : ''
    return `<div class="b" id="${b.id}">${own}${b.question ? `<p class="q">${esc(b.question)}</p>` : ''}<div class="t">${marked(index, b)}</div></div>`
  }).join('\n')
  const notes = [
    doc.kind === 'image' ? L('imageNotIncluded') : '',
    doc.kind === 'pdf' ? L('pdfAsText') : '',
    doc.kind === 'transcript' ? L('mediaNotIncluded') : ''
  ].filter(Boolean)
  return `<article class="doc${excerptsOnly ? ' excerpts' : ''}" id="${doc.key}" aria-labelledby="${doc.key}-h">` +
    `<h3 id="${doc.key}-h">${esc(doc.name)}</h3>` +
    `<p class="meta">${[L(KINDS[doc.kind]), L('passageCount', { count: doc.passages.length }), ...notes].join(' · ')}</p>` +
    memos(doc.memos) + blocks +
    (doc.passages.length
      ? `<details class="pl"><summary>${L('passagesOfDocument', { count: doc.passages.length })}</summary><ol>${doc.passages.map((p) => entry(index, p)).join('\n')}</ol></details>`
      : '') +
    '</article>'
}

function codeItem(index: Index, code: ReportCode): string {
  const counts = [
    L('passageCount', { count: code.passages.length }),
    L('documentCount', { count: code.documents }),
    ...(code.withSubcodes > code.passages.length ? [L('withSubcodes', { count: code.withSubcodes })] : [])
  ].join(' · ')
  const links = code.passages.map((id) => {
    const p = index.passages.get(id)!
    const where = p.passage.block ? `#s-${id}` : `#${id}`
    return `<li value="${p.passage.number}"><a href="${where}" data-go="${id}">${esc(p.document)}: ${esc(short(p.text || p.passage.place, 90))}</a></li>`
  }).join('')
  return `<li id="${code.key}"><p><span class="sw" style="background:${code.color}" aria-hidden="true"></span><strong>${esc(code.name)}</strong> <span class="count">${counts}</span></p>` +
    (code.description ? `<p>${esc(code.description)}</p>` : '') +
    memos(code.memos) +
    (links ? `<details><summary>${L('passagesOfCode', { name: code.name })}</summary><ol>${links}</ol></details>` : '') +
    (code.children.length ? `<ul>${code.children.map((c) => codeItem(index, c)).join('')}</ul>` : '') +
    '</li>'
}

function table(headers: string[], rows: string[][]): string {
  return `<table><thead><tr>${headers.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead>` +
    `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}

const yesNo = (v: boolean | undefined): string => L(v === undefined ? 'notRecorded' : v ? 'yes' : 'no')

const ANALYSES = { atr: 'thematic', ac: 'content', tf: 'grounded', ad: 'discourse' } as const

function aiSection(ai: NonNullable<ReportModel['ai']>): string {
  if (ai.analyses.length === 0 && ai.proposals.length === 0) return `<p>${L('noAi')}</p>`
  const languages: Record<string, string> = { pt: 'Português', es: 'Español', en: 'English' }
  const analyses = ai.analyses.length === 0 ? '' : `<h3>${L('analyses')}</h3>` + table(
    ['analysisKind', 'date', 'model', 'question', 'language', 'anonymized', 'masked', 'status', 'delivered'].map((k) => L(k)),
    ai.analyses.map((a) => [
      L(ANALYSES[a.kind]), esc(day(a.date)), esc(serviceAndModel(a.service, a.model)), esc(a.question),
      a.language ? esc(languages[a.language] ?? a.language) : L('notRecorded'), yesNo(a.anonymized), yesNo(a.masked),
      esc(t(`labiia.transparency.page.run.${a.status}`)),
      a.delivery ? L('deliveredCounts', { codes: a.delivery.codes, codings: a.delivery.codings }) : '—'
    ]))
  const proposals = ai.proposals.length === 0 ? '' : `<h3>${L('proposals')}</h3>` + table(
    ['model', 'approved', 'denied', 'pending', 'other'].map((k) => L(k)),
    ai.proposals.map((p) => [esc(p.model), String(p.approved), String(p.denied), String(p.pending), String(p.other)]))
  return analyses + proposals
}

async function sha256(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  let binary = ''
  for (const b of digest) binary += String.fromCharCode(b)
  return btoa(binary)
}

export async function renderHtml(model: ReportModel): Promise<string> {
  const index = indexOf(model)
  const sections: { id: string; title: string; body: string }[] = []
  const add = (id: string, key: string, body: string): void => { sections.push({ id, title: L(key), body }) }

  add('codes', 'codesTitle', model.codes.length ? `<ul class="tree">${model.codes.map((c) => codeItem(index, c)).join('\n')}</ul>` : `<p>${L('noCodes')}</p>`)
  const docs = model.documents.map((d) => article(index, d, model.excerptsOnly)).join('\n')
  add('documents', 'documentsTitle', docs || `<p>${L('noDocuments')}</p>`)
  if (model.projectMemos.length) add('memos', 'memosTitle', memos(model.projectMemos))
  if (model.cases) {
    add('cases', 'casesTitle', model.cases.length
      ? table([L('case'), L('role'), L('turns'), L('caseDocuments')], model.cases.map((c) => [
        esc(c.name), esc(t(`labiia.history.value.${c.role}`)), String(c.passages), esc(c.documents.join(', '))]))
      : `<p>${L('noCases')}</p>`)
  }
  if (model.ai) add('ai', 'aiTitle', aiSection(model.ai))
  if (model.history) {
    add('history', 'historyTitle', model.history.length
      ? `<ol class="timeline">${model.history.map((h) =>
        `<li><span class="muted">${esc([moment(h.at), h.who].filter(Boolean).join(' · '))}</span><br>${esc(h.text)}${h.justification ? `<br><em>${L('justification')}: ${esc(h.justification)}</em>` : ''}</li>`).join('\n')}</ol>`
      : `<p>${L('noHistory')}</p>`)
  }

  const notes = [
    L(model.excerptsOnly ? 'noteExcerpts' : 'noteWhole'),
    L(model.masked ? 'noteMasked' : 'noteUnmasked'),
    ...(model.hideAuthors ? [L('noteAuthors')] : []),
    L('noteMedia'),
    L('noteHowTo')
  ]
  const nav = sections.map((s) => `<li><a href="#${s.id}">${s.title}</a>` +
    (s.id === 'documents' && model.documents.length ? `<ul>${model.documents.map((d) => `<li><a href="#${d.key}">${esc(d.name)}</a></li>`).join('')}</ul>` : '') +
    '</li>').join('')
  const underlines = [...index.underlines].map(([shadow, name]) => `.${name}{box-shadow:${shadow}}`).join('')
  const title = L('title', { name: model.title })
  const policy = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${await sha256(PAGE_SCRIPT)}'; base-uri 'none'; form-action 'none'`

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${PAGE_CSS}${underlines}</style>
</head>
<body>
<a class="skip" href="#main">${L('skip')}</a>
<div class="wrap">
<header>
<h1>${title}</h1>
<p class="muted">${L('generated', { date: moment(model.generatedAt) })}</p>
<p class="muted">${[L('documentCount', { count: model.stats.documents }), L('passageCount', { count: model.stats.passages }), L('codeCount', { count: model.stats.codes })].join(' · ')}</p>
<ul class="notes">${notes.map((n) => `<li>${n}</li>`).join('')}</ul>
<div id="search" role="search" hidden data-none="${L('searchNone')}" data-some="${L('searchSome')}" data-more="${L('searchMore')}">
<label for="q">${L('search')}</label><br>
<input id="q" type="search" autocomplete="off">
<p id="found" role="status" class="muted"></p>
<ol id="results"></ol>
</div>
</header>
<nav aria-label="${L('contents')}"><ul>${nav}</ul></nav>
<main id="main">
${sections.map((s) => `<section id="${s.id}" aria-labelledby="${s.id}-h"><h2 id="${s.id}-h">${s.title}</h2>\n${s.body}\n</section>`).join('\n')}
</main>
</div>
<aside id="detail" hidden aria-label="${L('details')}">
<button type="button" id="close">${L('close')}</button>
<div id="detail-body" tabindex="-1" aria-live="polite"></div>
</aside>
<script>${PAGE_SCRIPT}</script>
</body>
</html>
`
  return withDocumentLanguage(html)
}
