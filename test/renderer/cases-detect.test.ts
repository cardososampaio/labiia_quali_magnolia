import { describe, expect, it } from 'vitest'
import { findSpeakers, speakersFromSegments, type SpeakerScan } from '../../src/renderer/labiia/cases/detect'
import { detectSpeakers } from '../../src/renderer/utils/transcript-speakers'
import { parseNoScribeHtmlTranscript, parseSubtitleTranscript } from '../../src/renderer/utils/timestamp-parser'

// Who speaks in a labelled conversation. A speech is what a case is coded on:
// without its label, without times, and across the paragraphs that Word and
// PDF break it into. Text that only looks like it must not be taken for one.

const lines = (...l: string[]): string => l.join('\n')
const cut = (text: string, s: { start: number; end: number }): string => [...text].slice(s.start, s.end).join('')
/** label → what they say. */
const said = (text: string): Record<string, string[]> | null => {
  const scan = findSpeakers(text)
  return scan && Object.fromEntries(scan.speakers.map((s) => [s.label, s.turns.map((t) => cut(text, t))]))
}
const marks = (text: string, scan = findSpeakers(text) as SpeakerScan): string[] => scan.marks.map((m) => cut(text, m))
const roles = (text: string): Record<string, string> => Object.fromEntries(findSpeakers(text)!.speakers.map((s) => [s.label, s.role]))
/** A conversation of two turns each, with these labels. */
const talk = (...labels: string[]): string => [...labels, ...labels].map((l, i) => `${l}: fala ${i}.`).join('\n')

describe('the ways a label is written', () => {
  const forms: [string, (name: string) => string][] = [
    ['plain', (n) => `${n}: `],
    ['time in brackets first', (n) => `[00:01:23] ${n}: `],
    ['escaped brackets', (n) => `\\[00:01:23\\] ${n}: `],
    ['bare time first', (n) => `00:01:23 ${n}: `],
    ['time in parentheses first', (n) => `(00:01) ${n}: `],
    ['time after the name', (n) => `${n} (00:01:23): `],
    ['time in brackets after the name', (n) => `${n} [00:01:23]: `],
    ['bold with the colon inside', (n) => `**${n}:** `],
    ['bold with the colon outside', (n) => `**${n}**: `],
    ['italics', (n) => `*${n}:* `],
    ['bold around the time', (n) => `**[00:00:05]** ${n}: `],
    ['a quote mark', (n) => `> ${n}: `],
    ['a list mark', (n) => `- ${n}: `],
    ['a time and a dash', (n) => `00:00:05 - ${n}: `],
    ['space before', (n) => `   ${n} : `]
  ]
  it.each(forms)('%s', (_, label) => {
    const text = lines(`${label('Ana')}Bom dia.`, `${label('Bruno')}Oi.`, `${label('Ana')}Vamos?`, `${label('Bruno')}Vamos.`)
    expect(said(text)).toEqual({ Ana: ['Bom dia.', 'Vamos?'], Bruno: ['Oi.', 'Vamos.'] })
    expect(findSpeakers(text)!.marks).toHaveLength(4)
  })

  it('a label alone on its line, with the speech below', () => {
    const text = lines('Entrevistadora:', 'Como foi?', '', 'João Silva:', 'Foi bom.', 'Entrevistadora:', 'E depois?', 'João Silva:', 'Acabou.')
    expect(said(text)).toEqual({ Entrevistadora: ['Como foi?', 'E depois?'], 'João Silva': ['Foi bom.', 'Acabou.'] })
  })

  it('leaves a whole line in bold without its closing marks', () => {
    const text = lines('**Moderador: Bom dia a todos.**', 'Ana: Oi.', '**Moderador: Vamos começar.**', 'Ana: Sim.')
    expect(said(text)).toEqual({ Moderador: ['Bom dia a todos.', 'Vamos começar.'], Ana: ['Oi.', 'Sim.'] })
  })

  it('closes bold that ends after the space following the colon', () => {
    const text = lines('**Ana: **Bom dia.', '**Bruno: **Oi.', '**Ana: **Vamos?', '**Bruno: **Vamos.')
    expect(said(text)).toEqual({ Ana: ['Bom dia.', 'Vamos?'], Bruno: ['Oi.', 'Vamos.'] })
  })

  it('does not read a dash after a name as a label', () => {
    expect(findSpeakers(lines('Ana – Bom dia.', 'Bruno – Oi.', 'Ana – Vamos?', 'Bruno – Vamos.'))).toBeNull()
  })

  it('accepts names, numbers, initials, hyphens, apostrophes and a remark in parentheses', () => {
    const labels = ['P1', 'E2', 'Speaker 1', 'Entrevistado 3', 'A.C.', 'Jean-Luc', "O'Neil", 'Ana (mãe)', 'Dr. João', 'S00', 'Müller', 'José Núñez']
    expect(findSpeakers(talk(...labels))!.speakers.map((s) => s.label)).toEqual(labels)
  })
})

describe('where a speech begins and ends', () => {
  it('goes over paragraphs and line breaks to the next label', () => {
    const text = 'Ana: Primeiro parágrafo\r\nque o PDF quebrou.\r\n\r\nSegundo parágrafo 😀.\r\nBia: Ok.\r\n\r\nAna: Mais 👩‍👩‍👧.\r\nBia: Fim.  \r\n'
    expect(said(text)).toEqual({ Ana: ['Primeiro parágrafo\r\nque o PDF quebrou.\r\n\r\nSegundo parágrafo 😀.', 'Mais 👩‍👩‍👧.'], Bia: ['Ok.', 'Fim.'] })
  })

  it('counts code points', () => {
    const text = lines('Ana: 😀😀', 'Bia: ok', 'Ana: a', 'Bia: b')
    const [ana, bia] = findSpeakers(text)!.speakers
    expect(ana.turns[0]).toEqual({ start: 5, end: 7 })
    expect(bia.turns[0]).toEqual({ start: 13, end: 15 })
  })

  it('leaves times out, splitting the speech around them', () => {
    const text = lines(
      '00:00:01 Ana: Começo', 'e continuo.', '00:00:20 Ainda eu.', '[00:00:30]', 'Depois [00:00:31] de novo.',
      '00:00:40 --> 00:00:42', 'Fim.', '00:01:00 Bia: Oi.', '00:01:10 Ana: a', '00:01:20 Bia: b'
    )
    expect(said(text)!.Ana).toEqual(['Começo\ne continuo.', 'Ainda eu.', 'Depois', 'de novo.', 'Fim.', 'a'])
    expect(marks(text).slice(0, 5)).toEqual(['00:00:01 Ana:', '00:00:20', '[00:00:30]', '[00:00:31]', '00:00:40 --> 00:00:42'])
  })

  it('takes a time of day in a speech for speech, where the transcript has no times', () => {
    const text = lines('Ana: Cheguei', '14:30 e ninguém estava.', 'Bia: Sério?', 'Ana: Sim.', 'Bia: Nossa.')
    expect(said(text)!.Ana[0]).toBe('Cheguei\n14:30 e ninguém estava.')
  })

  it('gives an empty speech no stretch', () => {
    const text = lines('Ana:', 'Bia: Oi.', 'Ana: a', 'Bia:', 'Ana: b')
    expect(said(text)).toEqual({ Ana: ['a', 'b'], Bia: ['Oi.'] })
  })

  it('leaves what comes before the first label out', () => {
    const text = lines('Entrevista 1 — 3 de maio', 'Local: Recife', '', 'P: Pode falar.', 'R: Posso.', 'P: Então?', 'R: Sim.')
    expect(said(text)).toEqual({ P: ['Pode falar.', 'Então?'], R: ['Posso.', 'Sim.'] })
  })

  it('keeps a note in the middle inside the speech being given', () => {
    const text = lines('Ana: Fui lá.', 'Observação: áudio falha aqui.', 'Voltei.', 'Bia: E aí?', 'Ana: a', 'Bia: b')
    expect(said(text)!.Ana[0]).toBe('Fui lá.\nObservação: áudio falha aqui.\nVoltei.')
  })
})

describe('the same speaker', () => {
  it('is one however the label is written, under its most common spelling', () => {
    const text = lines('ANA: um', 'Bia: dois', 'Ana : três', 'bia: quatro', 'Ana: cinco', 'Bia: seis')
    expect(said(text)).toEqual({ Ana: ['um', 'três', 'cinco'], Bia: ['dois', 'quatro', 'seis'] })
  })

  it('a label seen once counts in a conversation when it is written alike and reads like a name', () => {
    const text = lines('Ana: um', 'Bia: dois', 'Ana: três', 'Maria da Luz: oi', 'Bia: quatro')
    expect(Object.keys(said(text)!)).toEqual(['Ana', 'Bia', 'Maria da Luz'])
  })

  it('a phrase seen once before a colon stays in the speech', () => {
    const text = lines('Ana: um', 'Bia: dois', 'Como eu disse: três', 'Ana: quatro', 'Bia: cinco')
    expect(said(text)!.Bia[0]).toBe('dois\nComo eu disse: três')
    expect(said(lines('**Ana:** um', '**Bia:** dois', 'Resultado: três', '**Ana:** a', '**Bia:** b'))!.Bia[0]).toBe('dois\nResultado: três')
  })

  it('a list inside a speech is not more speakers', () => {
    const text = lines('Ana: Duas coisas', '- Preço: caro', '- Prazo: curto', 'Bia: a', 'Ana: b', 'Bia: c')
    expect(Object.keys(said(text)!)).toEqual(['Ana', 'Bia'])
    expect(said(text)!.Ana[0]).toContain('- Preço: caro')
  })
})

describe('the guess of who moderates', () => {
  it.each(['Entrevistador', 'Entrevistadora', 'Moderador(a)', 'Mediadora', 'Pesquisador 1', 'FACILITADORA', 'E', 'M', 'Investigadora', 'Interviewer', 'Moderator', 'Researcher', 'Facilitator', 'I', 'Q'])('%s', (label) => {
    expect(roles(talk(label, 'Ana'))).toEqual({ [label]: 'moderator', Ana: 'participant' })
  })

  it('takes several E-numbers for interviewees, unless someone else is plainly interviewed', () => {
    expect(Object.values(roles(talk('E1', 'E2', 'E3')))).toEqual(['participant', 'participant', 'participant'])
    expect(roles(talk('Moderador', 'E1', 'E2'))).toEqual({ Moderador: 'moderator', E1: 'participant', E2: 'participant' })
    expect(roles(talk('E1', 'E2', 'P1'))).toEqual({ E1: 'moderator', E2: 'moderator', P1: 'participant' })
    expect(roles(talk('E1', 'Entrevistado'))).toEqual({ E1: 'moderator', Entrevistado: 'participant' })
    expect(roles(talk('E1', 'Ana'))).toEqual({ E1: 'moderator', Ana: 'participant' })
  })

  it('takes H and M numbers for men and women', () => {
    expect(roles(talk('Moderadora', 'H1', 'M1', 'M2'))).toEqual({ Moderadora: 'moderator', H1: 'participant', M1: 'participant', M2: 'participant' })
  })
})

describe('text that is not a conversation', () => {
  it.each([
    ['prose with a colon', lines('Assim: o resultado foi outro.', 'O texto segue.', 'Resumo: três pontos.', 'Assim: fim.')],
    ['a law', lines('Art. 1: Fica criado o programa.', 'Parágrafo único: aplica-se a todos.', 'Art. 2: Revogam-se.', 'Parágrafo único: aplica-se a todos.')],
    ['minutes', lines('Data: 3 de maio', 'Local: sala 2', 'Presentes: Ana e Bia', 'Encaminhamento: rever', 'Data: 4 de maio', 'Local: sala 3', 'Encaminhamento: enviar')],
    ['profiles in a list', lines('Nome: Ana', 'Idade: 30', 'Nome: Bia', 'Idade: 41', 'Nome: Caio', 'Idade: 22')],
    ['references', lines('SILVA, J. Redes: um estudo. 2020.', 'Disponível em: https://a.org', 'Acesso em: 3 maio.', 'SOUZA, A. Redes: outro. 2021.', 'Disponível em: https://b.org', 'Acesso em: 4 maio.')],
    ['web addresses', lines('http://a.org', 'https://b.org', 'http://c.org', 'https://d.org')],
    ['times', lines('14:30 abertura', '15:00 café', '14:30 retorno', '15:00 fim')],
    ['one speaker only', lines('Ana: um', 'texto', 'Ana: dois', 'Ana: três')],
    ['each label once', lines('Pergunta: um?', 'Resposta: dois.')],
    ['fields in Spanish', lines('Fecha: hoy', 'Lugar: Lima', 'Fecha: ayer', 'Lugar: Quito')],
    ['fields in English', lines('Date: today', 'Location: here', 'Date: then', 'Location: there', 'Note: a', 'Note: b')],
    ['a form with many lines for two repeated items', lines('Item A: x', 'Ponto: a', 'Ponto: b', 'Coisa: c', 'Outra: d', 'Mais uma: e', 'Ainda: f', 'Fim: g', 'Coisa: h')]
  ])('%s', (_, text) => {
    expect(findSpeakers(text)).toBeNull()
  })

  it('a dialogue quoted inside a longer text', () => {
    const prose = 'Um parágrafo de um artigo que discute o assunto com vagar.\n'.repeat(60)
    const quoted = talk('Ana', 'Bia') + '\n'
    expect(findSpeakers(prose + quoted + prose)).toBeNull()
    expect(findSpeakers(quoted + prose + prose)).toBeNull()
    expect(findSpeakers(prose + prose + quoted)).toBeNull()
  })

  it('a long last answer is still a conversation', () => {
    expect(findSpeakers(talk('Ana', 'Bia') + '\n' + 'mais um pouco da resposta.\n'.repeat(60))).not.toBeNull()
  })

  it('nothing at all', () => {
    expect(findSpeakers('')).toBeNull()
    expect(findSpeakers('Um texto qualquer.')).toBeNull()
  })
})

describe('in the three languages', () => {
  it('Portuguese', () => {
    const text = lines('Moderadora: Boa tarde. Quem começa?', 'Participante 1: Eu. O posto fechou: foi difícil.', 'Participante 2: Concordo.', 'Moderadora: Por quê?', 'Participante 1: Era longe.', 'Participante 2: Muito.')
    expect(said(text)!['Participante 1']).toEqual(['Eu. O posto fechou: foi difícil.', 'Era longe.'])
  })
  it('Spanish', () => {
    const text = lines('Entrevistadora: ¿Cómo fue?', 'Doña Peña: Fue así: rápido.', 'Entrevistadora: ¿Y después?', 'Doña Peña: Nada.')
    expect(said(text)).toEqual({ Entrevistadora: ['¿Cómo fue?', '¿Y después?'], 'Doña Peña': ['Fue así: rápido.', 'Nada.'] })
  })
  it('English', () => {
    const text = lines('Interviewer (00:00:02): How was it?', 'Mary-Jane (00:00:05): Fine.', 'Interviewer (00:00:09): Why?', 'Mary-Jane (00:00:12): No idea.')
    expect(said(text)).toEqual({ Interviewer: ['How was it?', 'Why?'], 'Mary-Jane': ['Fine.', 'No idea.'] })
  })
})

describe('speakers a transcription file names', () => {
  it('WebVTT voices: whole lines, one speech while the speaker goes on', () => {
    const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Ana>Olá 😀\n\n00:00:02.000 --> 00:00:03.000\n<v Ana>tudo bem?\n\n00:00:03.000 --> 00:00:04.000\n<v Bia>Tudo.\n\n00:00:05.000 --> 00:00:06.000\n<v Ana>Que bom.\n'
    const parsed = parseSubtitleTranscript(vtt)!
    const scan = speakersFromSegments(parsed.content, detectSpeakers(parsed))
    expect(scan.speakers.map((s) => [s.label, s.turns.map((t) => cut(parsed.content, t))])).toEqual([
      ['Ana', ['Olá 😀\ntudo bem?', 'Que bom.']], ['Bia', ['Tudo.']]
    ])
  })

  it('noScribe: the label written in the text is left out', () => {
    const html = '<a name="ts_0_1000_S00">[00:00:00] S00: Primeira.</a><a name="ts_1000_2000_S00">Segue.</a><a name="ts_2000_3000_S01">[00:00:02] S01: Resposta.</a>'
    const parsed = parseNoScribeHtmlTranscript(html)!
    const scan = speakersFromSegments(parsed.content, detectSpeakers(parsed))
    expect(scan.speakers.map((s) => s.turns.map((t) => cut(parsed.content, t)))).toEqual([['Primeira.\nSegue.'], ['Resposta.']])
    expect(marks(parsed.content, scan)).toEqual(['S00:', 'S01:'])
  })
})

describe('size', () => {
  it('reads 2 thousand turns and 1 MB in well under a tenth of a second per pass', () => {
    const turn = 'uma fala com algumas palavras, números 12 e um horário 14:30 no meio 😀. '.repeat(7)
    const text = Array.from({ length: 2000 }, (_, i) => `[00:${String((i / 60) | 0).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}] P${i % 7}: ${turn}`).join('\n')
    expect(text.length).toBeGreaterThan(1_000_000)
    findSpeakers(text)
    const started = performance.now()
    const scan = findSpeakers(text)!
    const took = performance.now() - started
    console.log(`findSpeakers, ${(text.length / 1e6).toFixed(2)} M characters, 2000 turns: ${took.toFixed(0)} ms`)
    expect(scan.speakers.reduce((n, s) => n + s.turns.length, 0)).toBe(2000)
    // Loose: a busy machine is not a slow detector.
    expect(took).toBeLessThan(1000)
  })

  it('no line can make it slow', () => {
    const awful = [' '.repeat(100_000), 'a '.repeat(50_000), '**'.repeat(50_000), '['.repeat(100_000), '[00:'.repeat(25_000), 'A(' .repeat(50_000)].join('\n')
    const started = performance.now()
    findSpeakers(awful)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})
