// The second coder of team.js: a copy of the sample project, written next to
// it as "Bruna.qdpx", where the same texts were coded a little differently and
// two documents were classified differently.
import { writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'

const guid = () => randomUUID().toUpperCase()

export default function prepare(project, { qdpxTool }) {
  const { sourceContents, missingBinaries, ...second } = JSON.parse(qdpxTool('read', project))
  const document = (name) => second.sources.find((s) => s.name === name)
  const code = (name, list = second.codes) => list.reduce((found, c) => found ?? (c.name === name ? c : code(name, c.children ?? [])), undefined)
  const span = (source, phrase) => {
    const text = sourceContents[source.guid]
    const at = text.indexOf(phrase)
    if (at < 0) throw new Error(`"${phrase}" is not in ${source.name}`)
    const start = Array.from(text.slice(0, at)).length
    return { startPosition: start, endPosition: start + Array.from(phrase).length }
  }
  const find = (source, phrase) => source.selections.find((s) => s.name === phrase)
  const add = (source, phrase, codeGuid) => source.selections.push({
    guid: guid(), name: phrase, ...span(source, phrase), creatingUser: '', creationDateTime: '2026-01-05T10:00:00.000Z', modifyingUser: '',
    codings: [{ guid: guid(), codeGuid, creatingUser: '', creationDateTime: '2026-01-05T10:00:00.000Z' }]
  })

  const ana = document('Interview - Ana.txt')
  // A shorter passage, one the first coder has and she doesn't, and one more.
  Object.assign(find(ana, 'I feel completely exhausted and alone'), { name: 'completely exhausted and alone', ...span(ana, 'completely exhausted and alone') })
  ana.selections = ana.selections.filter((s) => s.name !== 'Cheaper housing near campus')
  add(ana, "students' union could run more social events", code('Belonging').guid)
  // Longer and shorter limits, for a union and an intersection.
  const longer = (name, from, to) => Object.assign(find(document(name), from), { name: to, ...span(document(name), to) })
  longer('Interview - Ben.txt', 'I skip meals at the end of the month', 'skip meals at the end of the month, and that')
  longer('Interview - Chen.txt', 'At first I felt alone', 'I felt alone, but')
  // Only one of the two codes.
  const ben = find(document('Interview - Ben.txt'), 'The debt worries me every day')
  ben.codings = ben.codings.filter((c) => c.codeGuid !== code('Wellbeing').guid)
  // A code the first coder doesn't have.
  const family = { guid: guid(), name: 'Family', isCodable: true, color: '#8E5BB5', children: [] }
  second.codes.push(family)
  add(document('Interview - Dee.txt'), 'with two children', family.guid)

  const tag = (name) => second.sets.find((s) => s.name === name)
  const chen = document('Interview - Chen.txt').guid
  tag('International').memberSourceGuids = tag('International').memberSourceGuids.filter((g) => g !== chen)
  tag('Domestic').memberSourceGuids.push(chen)
  tag('Mature').memberSourceGuids = []

  const input = join(dirname(project), 'bruna.json')
  writeFileSync(input, JSON.stringify({ project: second, sourceContents }))
  qdpxTool('write', input, join(dirname(project), 'Bruna.qdpx'), project)
  rmSync(input)
}
