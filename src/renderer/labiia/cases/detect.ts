/**
 * Finding who speaks in a text that is a labelled conversation: an interview
 * or a focus group typed, converted from Word or PDF, or exported by a
 * transcription program.
 *
 * A label opens a line: `Ana: speech`, `[00:01:23] Ana: speech`,
 * `00:01:23 Ana: speech`, `Ana (00:01:23): speech`, with or without Markdown
 * emphasis around the name, or alone on its line with the speech below. A
 * speech goes from its label to the next one, across paragraphs and line
 * breaks, because Word and PDF break one speech into several. A dash after a
 * name (`Ana - speech`) is not read as a label: lists and titles look the same.
 *
 * A text is a conversation only when
 * - at least two labels appear twice or more, and they are at least half of
 *   the labelled lines (otherwise it is a form or a list of fields);
 * - they are spread over the whole text, not one piece of a longer one.
 * A label seen only once then counts too, when it is written like the others
 * and reads like a name (up to three words and 25 characters, each
 * capitalised).
 *
 * Positions count code points, as selections do. Everything here is one pass
 * over the lines, and each line is read only at its start, so no text can
 * make it slow.
 */
import type { CaseRole } from '../state/model'
import type { DetectedSpeaker } from '../../utils/transcript-speakers'
import { codepointCount } from '../../utils/unicode'
import { codePoints } from '../text-match/positions'

export interface Stretch { start: number; end: number }

export interface FoundSpeaker {
  label: string
  /** A guess from the label. */
  role: CaseRole
  /** Where they speak, without the label or the time. */
  turns: Stretch[]
}

export interface SpeakerScan {
  speakers: FoundSpeaker[]
  /** Labels and time marks, in order. */
  marks: Stretch[]
}

// ── One line ──

const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?`
const SPAN = String.raw`${TIME}(?:[ \t]*(?:-->|-|–|—)[ \t]*${TIME})?`
const SQUARE = String.raw`\\?\[${SPAN}\\?\]`
const BRACKETED = String.raw`(?:${SQUARE}|\(${SPAN}\))`
const BOLD = String.raw`(?:\*\*|__)`
const EMPHASIS = String.raw`(?:\*\*|__|\*|_)`

/** Letters of any script, numbers, initials, and a short remark in brackets. */
const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} .'’/-]{0,38}[\p{L}\p{M}\p{N}.'’])?(?:[ \t]?\([^():\n]{1,20}\))?`

const MARKER = /^(?:(?:>[ \t]*)+|[-•*+][ \t]+)/
/** A time at the start of a line: in brackets, or followed by space. */
const LINE_TIME = new RegExp(`^(?:${BOLD}?(${BRACKETED})${BOLD}?(?:[ \\t]*[-–—](?=[ \\t]))?|${BOLD}?(${SPAN})${BOLD}?(?=[ \\t]|$)(?:[ \\t]+[-–—](?=[ \\t]))?)[ \\t]*`)
const LINE_LABEL = new RegExp(`^(${EMPHASIS})?[ \\t]*(${LABEL})(?:[ \\t]*(${BRACKETED}))?[ \\t]*(${EMPHASIS})?[ \\t]*[:：](?:(${EMPHASIS})|(?=[ \\t]|$))`, 'u')
const INNER_TIME = new RegExp(SQUARE, 'g')
/** As far into a line as a marker, a time and a label reach. */
const HEAD = 160

interface Line {
  from: number
  to: number
  /** UTF-16, from the start of the text. `markFrom` is where the marker, time or label begins. */
  markFrom: number
  /** A time that opens the line: where it ends. 0 when there is none. */
  timeEnd: number
  /** A time without brackets or seconds may be a time of day in the speech. */
  shortTime: boolean
  label?: { text: string; key: string; end: number; marked: boolean; format: string; emphasis: string }
}

/** How labels are compared: without accents, capitals or extra spaces. */
function keyOf(label: string): string {
  return label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Names of fields of forms, minutes, reports and references, and the words
 *  that open an explanation: never a speaker. As `keyOf` writes them. */
const FIELDS = new Set([
  // Portuguese
  'data,local,horario,hora,assunto,resumo,palavras-chave,fonte,titulo,autor,autores,ano,obs,observacao,observacoes,nota,notas',
  'pauta,objetivo,objetivos,tema,duracao,participantes,presentes,ausentes,referencia,referencias,disponivel em,acesso em',
  'nome,idade,sexo,genero,escolaridade,profissao,cidade,estado,bairro,renda,telefone,email,e-mail,endereco',
  'pros,contras,vantagens,desvantagens,problema,solucao,conclusao,introducao,metodologia,resultados,discussao',
  'justificativa,recomendacao,situacao,acao,encaminhamento,encaminhamentos,responsavel,prazo,deliberacao',
  'exemplo,atencao,importante,assim,entao,tipo,ou seja,por exemplo,resumindo,enfim,ps',
  // Spanish
  'fecha,lugar,asunto,resumen,palabras clave,fuente,enlace,observacion,observaciones,agenda,duracion',
  'nombre,edad,ocupacion,ciudad,ejemplo,asi,entonces,o sea,por ejemplo,en resumen,es decir',
  // English
  'date,place,location,time,subject,summary,abstract,keywords,source,title,author,year,link,url,http,https,doi,in',
  'note,notes,objective,topic,duration,attendees,present,absent,name,age,gender,sex,occupation,city,address,phone',
  'example,warning,tip,so,for example,in short,that is'
].join(',').split(','))

/** "Art. 5", "Figura 2", "Chapter 3": a numbered part of a text. */
const NUMBERED_PART = /^(art|artigo|articulo|article|inciso|paragrafo|capitulo|chapter|secao|seccion|section|figura|figure|tabela|tabla|table|quadro|cuadro|anexo|apendice|appendix|item|passo|paso|step)\.? ?\d/

function isField(key: string): boolean {
  return FIELDS.has(key) || FIELDS.has(key.replace(/ ?\d+$/, '')) || NUMBERED_PART.test(key)
}

function readLine(text: string, from: number, to: number): Line {
  const head = text.slice(from, Math.min(to, from + HEAD))
  let at = head.length - head.trimStart().length
  const line: Line = { from, to, markFrom: from + at, timeEnd: 0, shortTime: false }
  const marker = MARKER.exec(head.slice(at))
  if (marker) at += marker[0].length
  const time = LINE_TIME.exec(head.slice(at))
  if (time) {
    at += time[0].length
    line.timeEnd = from + at
    line.shortTime = !!time[2] && !/\d:\d\d:\d\d/.test(time[2])
  }
  const found = LINE_LABEL.exec(head.slice(at))
  // Emphasis after the colon that was not opened here must be followed by space.
  if (found && !(found[5] && !found[1] && /\S/.test(head.charAt(at + found[0].length)))) {
    const [all, open, name, ownTime, close, after] = found
    const label = name.replace(/\s+/g, ' ').trim()
    const key = keyOf(label)
    const words = key.split(' ').length
    if (label.length <= 40 && words <= 6 && /\p{L}/u.test(label) && !isField(key)) {
      const emphasis = open ?? close ?? after ?? ''
      let end = at + all.length
      // Opened and not closed around the name: `**Ana: **` closes after a space,
      // and `**Ana: speech**` at the end of the line.
      let pending = open && !close && !after ? open : ''
      if (pending) {
        const spaced = head.slice(end).trimStart()
        if (spaced.startsWith(pending) && spaced.length < head.length - end) {
          end = head.length - spaced.length + pending.length
          pending = ''
        }
      }
      line.label = { text: label, key, end: from + end, marked: !!marker, format: `${emphasis}|${time || ownTime ? 't' : ''}`, emphasis: pending }
    }
  }
  return line
}

function linesOf(text: string): Line[] {
  const breaks = /\r\n|[\n\r\f\u2028\u2029]/g
  const lines: Line[] = []
  let from = 0
  for (let m = breaks.exec(text); m; m = breaks.exec(text)) {
    lines.push(readLine(text, from, m.index))
    from = breaks.lastIndex
  }
  lines.push(readLine(text, from, text.length))
  return lines
}

// ── The whole text ──

const NAME_PARTICLES = new Set(['de', 'da', 'do', 'das', 'dos', 'del', 'la', 'e', 'y', 'van', 'von'])

/** Short, and capitalised word by word: "Maria da Luz", not "Como eu disse". */
function readsLikeAName(label: string): boolean {
  const words = label.replace(/ ?\([^)]*\)/g, '').split(' ')
  return label.length <= 25 && words.length <= 3 && words.every((w) => !/^\p{Ll}/u.test(w) || NAME_PARTICLES.has(w))
}

/** A dialogue quoted inside a longer text leaves a long stretch before or after it. */
function spreadOver(starts: number[], length: number): boolean {
  if (starts[0] > Math.max(1500, length * 0.3)) return false
  const turns = starts.slice(1).map((s, i) => s - starts[i]).sort((a, b) => a - b)
  const typical = turns[turns.length >> 1] ?? 0
  const tail = length - starts[starts.length - 1]
  return tail <= Math.max(3000, typical * 10) || tail <= length * 0.3
}

/** The labelled lines that are speakers' of a conversation; null when the text is none. */
function speakersLines(lines: Line[], length: number): Line[] | null {
  let labelled = lines.filter((l) => l.label)
  // List or quote marks before names count only when that is how the text is written.
  if (labelled.filter((l) => l.label!.marked).length * 2 < labelled.length) labelled = labelled.filter((l) => !l.label!.marked)
  const count = new Map<string, number>()
  for (const l of labelled) count.set(l.label!.key, (count.get(l.label!.key) ?? 0) + 1)
  const recurring = labelled.filter((l) => count.get(l.label!.key)! > 1)
  if ([...count.values()].filter((n) => n > 1).length < 2 || recurring.length * 2 < labelled.length) return null
  const formats = new Set(recurring.map((l) => l.label!.format))
  const accepted = labelled.filter((l) => count.get(l.label!.key)! > 1 || (formats.has(l.label!.format) && readsLikeAName(l.label!.text)))
  return spreadOver(accepted.map((l) => l.from), length) ? accepted : null
}

const MODERATION = new Set(['entrevistador', 'entrevistadora', 'moderador', 'moderadora', 'mediador', 'mediadora', 'pesquisador', 'pesquisadora',
  'facilitador', 'facilitadora', 'investigador', 'investigadora', 'interviewer', 'moderator', 'researcher', 'facilitator', 'e', 'm', 'i', 'q'])

/** The moderation's labels, by name. `E1, E2…` and `M1, M2…` can instead number
 *  interviewees or women: several of them do, unless someone else is plainly
 *  the one interviewed. */
function guessRoles(keys: string[]): CaseRole[] {
  const bare = keys.map((k) => k.replace(/ ?\([^)]*\)/g, '').replace(/\/a$/, ''))
  const numbered = (letter: string): number => bare.filter((k) => new RegExp(`^${letter} ?\\d+$`).test(k)).length
  const interviewed = bare.some((k) => /^(p ?\d*|entrevistad[oa]( ?\d+)?)$/.test(k))
  const eAreInterviewed = numbered('e') > 1 && !interviewed
  const mAreWomen = numbered('m') > 1 || numbered('h') > 0
  return bare.map((k) => {
    const word = k.replace(/ ?\d+$/, '')
    if (!MODERATION.has(word)) return 'participant'
    if (word !== k && ((word === 'e' && eAreInterviewed) || (word === 'm' && mAreWomen))) return 'participant'
    return 'moderator'
  })
}

/** The most common way a label was written. */
function usual(spellings: Map<string, number>): string {
  let best = ''
  let most = 0
  for (const [spelling, n] of spellings) if (n > most) [best, most] = [spelling, n]
  return best
}

interface Open { key: string; from: number }

/** null when the text is not a labelled conversation. */
export function findSpeakers(text: string): SpeakerScan | null {
  const lines = linesOf(text)
  const spoken = speakersLines(lines, text.length)
  if (!spoken) return null
  const isSpoken = new Set(spoken)
  const times = spoken.some((l) => l.timeEnd > 0)
  // Code points counted from the last place asked for: places come nearly in
  // order, and a table of the whole text would cost more than the reading.
  let at16 = 0
  let atCp = 0
  const toCp = (i: number): number => {
    atCp += i >= at16 ? codepointCount(text, at16, i) : -codepointCount(text, i, at16)
    at16 = i
    return atCp
  }
  const bySpeaker = new Map<string, { spellings: Map<string, number>; turns: Stretch[] }>()
  const marks: Stretch[] = []

  const trimmed = (from: number, to: number): Stretch | null => {
    while (from < to && /\s/.test(text[from])) from++
    while (to > from && /\s/.test(text[to - 1])) to--
    return to > from ? { start: toCp(from), end: toCp(to) } : null
  }
  let open: Open | null = null
  /** What is said from the open label to here. */
  const close = (to: number): void => {
    if (!open) return
    const piece = trimmed(open.from, to)
    if (piece) bySpeaker.get(open.key)!.turns.push(piece)
  }
  /** A label or time: not part of any speech. */
  const mark = (from: number, to: number): void => {
    if (open) {
      close(from)
      open.from = to
    }
    const found = trimmed(from, to)
    if (found) marks.push(found)
  }

  for (const line of lines) {
    let at = line.from
    if (isSpoken.has(line)) {
      const label = line.label!
      close(line.from)
      open = null
      mark(line.markFrom, label.end)
      let speaker = bySpeaker.get(label.key)
      if (!speaker) bySpeaker.set(label.key, (speaker = { spellings: new Map(), turns: [] }))
      speaker.spellings.set(label.text, (speaker.spellings.get(label.text) ?? 0) + 1)
      open = { key: label.key, from: label.end }
      at = label.end
    } else if (line.timeEnd && (!line.shortTime || times || !text.slice(line.timeEnd, line.to).trim())) {
      mark(line.markFrom, line.timeEnd)
      at = line.timeEnd
    }
    const rest = text.slice(at, line.to)
    if (rest.includes('[')) for (const m of rest.matchAll(INNER_TIME)) mark(at + m.index!, at + m.index! + m[0].length)
    const unclosed = isSpoken.has(line) ? line.label!.emphasis : ''
    if (unclosed && rest.trimEnd().endsWith(unclosed)) {
      const end = at + rest.trimEnd().length
      mark(end - unclosed.length, end)
    }
  }
  close(text.length)

  const found = [...bySpeaker.entries()]
  const roles = guessRoles(found.map(([key]) => key))
  return { speakers: found.map(([, s], i) => ({ label: usual(s.spellings), role: roles[i], turns: s.turns })), marks }
}

/**
 * The speakers a transcription file names apart from the text (WebVTT voices,
 * noScribe segments): each has whole lines. Consecutive lines of one are one
 * speech, and a label or time written in the line is left out of it.
 */
export function speakersFromSegments(content: string, detected: readonly DetectedSpeaker[]): SpeakerScan {
  const points = codePoints(content)
  const roles = guessRoles(detected.map((d) => keyOf(d.id)))
  const marks: Stretch[] = []
  const speakers = detected.map((d, i) => {
    const turns: Stretch[] = []
    let previousEnd = -2
    for (const { startChar, endChar } of d.ranges) {
      const from = points.toUtf16(startChar)
      const to = points.toUtf16(endChar)
      const line = readLine(content, from, to)
      // noScribe writes the label in the line where the speaker changes.
      const own = line.label && (line.label.key === keyOf(d.id) || /^s\d+$/.test(line.label.key))
      let start = own ? line.label!.end : line.timeEnd || from
      if (start > from) marks.push({ start: points.toCp(line.markFrom), end: points.toCp(start) })
      while (start < to && /\s/.test(content[start])) start++
      const said = start < to
      if (said) {
        // One speech goes on over the line break, unless a mark stands between.
        if (startChar === previousEnd + 1 && !own && !line.timeEnd && turns.length) turns[turns.length - 1].end = endChar
        else turns.push({ start: points.toCp(start), end: endChar })
      }
      previousEnd = said ? endChar : -2
    }
    return { label: d.id, role: roles[i], turns }
  })
  return { speakers: speakers.filter((s) => s.turns.length > 0), marks: marks.sort((a, b) => a.start - b.start) }
}
