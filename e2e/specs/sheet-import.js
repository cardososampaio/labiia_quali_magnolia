// A spreadsheet goes in through the assistant: the guesses can be checked
// and changed, the question about lexical analyses has no answer chosen and
// holds Import back until there is one, and one Undo takes the whole import
// away. The same file can also go in as one document per row, with no such
// question. sheet-import.after.js reopens the project.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const plain = location.origin + '/labiia/tabular-import/TabularImportQueue.tsx'
  const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.split('?')[0] === plain).pop()
  const { queueTabularImport } = await import(loaded ?? plain)

  const path = project.getState().filePath.replace(/[^\\/]+$/, 'respostas da população.csv')
  const tableName = 'respostas da população'
  // Stands in for choosing the file in the dialog.
  await t.call('automation_grant', { path })

  const dialog = () => document.querySelector('[aria-labelledby="tabular-import-title"]')
  const button = (label) => [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent.trim() === label)
  const choice = (label) => dialog().querySelector(`select[aria-label="${label}"]`)
  const radios = (group) => [...dialog().querySelectorAll(`input[type="radio"][name="${group}"]`)]
  const radio = (group, words) => radios(group).find((r) => r.closest('label').textContent.includes(words))
  const text = () => dialog()?.textContent ?? ''
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const open = async () => {
    const [file] = await window.api.readTextFiles([path])
    t.check('the file is one for the assistant', !file.error && !!file.sheetToken, file.error)
    queueTabularImport(file)
    return !!(await t.until(() => dialog() && button('Continue') && !button('Continue').disabled, 20000))
  }
  const next = async (step) => {
    t.press(button('Continue'))
    return !!(await t.until(() => text().includes(`Step ${step} of 4`), 5000))
  }
  const key = async (opts) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...opts }))
    await t.sleep(900)
  }
  const categories = () => tags.getState().categories.map((c) => c.name).sort()
  const valuesOf = (name, member) => {
    const category = tags.getState().categories.find((c) => c.name === name)?.guid
    return tags.getState().tags.filter((x) => x.categoryGuid === category && member(x)).map((x) => x.value).join('|')
  }

  const before = { sources: docs.getState().sources.length, folders: docs.getState().folders.length, categories: categories().join(), tags: tags.getState().tags.length }

  // ── A record in a table ──
  t.check('the assistant opens', await open())
  t.check('step 1 reads 12 rows and 8 columns', text().includes('Rows: 12') && text().includes('Columns: 8'))
  t.check('it saw the ";" separator', choice('Column separator')?.value === ';', choice('Column separator')?.value)
  t.check('the sample keeps the accents', text().includes('Conceição Lima') && text().includes('São Paulo'))
  t.check('step 2', await next(2))
  t.check('a table is the first destination', radios('target')[0].checked)
  t.check('the table takes the file\'s name', dialog().querySelector('input[type="text"]').value === tableName)
  t.check('step 3', await next(3))
  const roles = { id: 'id', nome: 'name', resposta: 'text', cidade: 'attribute', data: 'attribute', nota: 'attribute', ativo: 'attribute' }
  for (const [column, role] of Object.entries(roles)) t.check(`"${column}" is guessed as ${role}`, choice(`What it is: ${column}`)?.value === role, choice(`What it is: ${column}`)?.value)
  for (const [column, type] of [['cidade', 'list'], ['data', 'date'], ['nota', 'numeric'], ['ativo', 'yesno']]) t.check(`"${column}" is a ${type}`, choice(`Type: ${column}`)?.value === type, choice(`Type: ${column}`)?.value)
  t.check('the dates are read day first', choice('Date order: data')?.value === 'dmy', choice('Date order: data')?.value)
  t.check('the decimals are read with a comma', choice('Decimal separator: nota')?.value === ',', choice('Decimal separator: nota')?.value)
  set(choice('What it is: rascunho'), 'ignore')
  t.check('a column can be left out', !!(await t.until(() => choice('What it is: rascunho').value === 'ignore', 3000)))
  t.check('step 4', await next(4))
  t.check('the review is worked out', !!(await t.until(() => text().includes('records will be imported'), 20000)))
  t.check('it tells of the repeated identifier', text().includes('1 row repeats an identifier'))
  t.press(radio('duplicates', 'Skip'))
  t.check('skipping it leaves 11 records', !!(await t.until(() => text().includes('11 records will be imported'), 10000)), text().slice(0, 300))
  t.check('the lexical question has no answer chosen', radios('lexical').length === 2 && radios('lexical').every((r) => !r.checked))
  t.check('and Import waits for it', button('Import').disabled)
  t.press(radio('lexical', 'each row is a text'))
  t.check('choosing frees Import', !!(await t.until(() => !button('Import').disabled, 3000)))
  undo.getState().clearHistory()
  t.press(button('Import'))
  t.check('the assistant closes', !!(await t.until(() => !dialog(), 20000)))
  await t.sleep(1500)

  const survey = () => docs.getState().sources.find((s) => s.sourceType === 'survey' && s.name === tableName)
  const data = survey()?.formatData.survey
  t.check('a table with 11 respondents arrived', data?.respondents.length === 11, String(data?.respondents.length))
  const person = (id) => data.respondents.find((r) => r.rawRespondentId === id)
  const question = data.questions[0]
  t.check('the text is the only question', data.questions.length === 1 && question.text === 'resposta' && question.type === 'open-ended')
  t.check('names and accents arrived', person('2')?.displayName === 'Conceição Lima')
  t.check('the ";" and "," inside a text stayed', person('1')?.answers[question.id] === 'A fila é longa; mas o atendimento, às vezes, compensa a espera.', person('1')?.answers[question.id])
  t.check('the row without text is still a respondent', !!person('7') && !person('7').answers[question.id])
  const guid = survey().guid
  const mine = (id) => (x) => (x.memberSurveyRespondents ?? []).some((m) => m.sourceGuid === guid && m.id === person(id).id)
  for (const [name, expected] of [['cidade', 'São Paulo'], ['data', '2025-03-25'], ['nota', '7.5'], ['ativo', 'sim']]) t.check(`respondent 1 has ${name} = ${expected}`, valuesOf(name, mine('1')) === expected, valuesOf(name, mine('1')))
  t.check('the other decimals arrived', valuesOf('nota', mine('3')) === '6.25' && valuesOf('nota', mine('6')) === '10', `${valuesOf('nota', mine('3'))} ${valuesOf('nota', mine('6'))}`)
  t.check('the ignored column made nothing', !categories().includes('rascunho'))
  t.check('the choice for the lexical analyses is kept', state.getState().data.tables[guid]?.lexicalUnit === 'row')
  t.check('the import is one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))

  await key()
  const gone = () => !survey() && docs.getState().sources.length === before.sources && categories().join() === before.categories && tags.getState().tags.length === before.tags && !state.getState().data.tables[guid]
  t.check('one Ctrl+Z takes the table, its attributes and the choice', gone(), `${docs.getState().sources.length}/${before.sources} sources, ${tags.getState().tags.length}/${before.tags} characteristics, ${categories().join()}`)
  await key({ shiftKey: true })
  t.check('redo brings it back', survey()?.formatData.survey.respondents.length === 11 && categories().includes('cidade') && state.getState().data.tables[guid]?.lexicalUnit === 'row')

  // ── One document per row ──
  t.check('the assistant opens again', await open())
  await next(2)
  t.press(radios('target')[1])
  await t.sleep(300)
  await next(3)
  set(choice('What it is: rascunho'), 'ignore')
  await t.sleep(300)
  t.check('step 4 for documents', await next(4))
  t.check('the review counts documents', !!(await t.until(() => /documents will be created/.test(text()), 20000)), text().slice(0, 300))
  t.check('12 rows, one without text: 11 documents', text().includes('11 documents will be created') && text().includes('1 row without text will be left out'), text().slice(0, 400))
  t.check('it says which attributes are used again', /reused:.*cidade/.test(text()))
  t.check('documents get no lexical question', radios('lexical').length === 0 && !button('Import').disabled)
  undo.getState().clearHistory()
  const sourcesBefore = docs.getState().sources.length
  t.press(button('Import'))
  t.check('the assistant closes again', !!(await t.until(() => !dialog(), 20000)))
  await t.sleep(1500)
  const folder = () => docs.getState().folders.find((f) => f.name === tableName)
  const inFolder = () => docs.getState().sources.filter((s) => docs.getState().sourceFolder[s.guid] === folder()?.guid)
  t.check('11 documents in a folder named after the file', inFolder().length === 11, String(inFolder().length))
  t.check('two people of one name are told apart', inFolder().some((s) => s.name === 'João Araújo (2)'), inFolder().map((s) => s.name).join(', '))
  const zoe = inFolder().find((s) => s.name === 'Zoë Simões')
  t.check('a document holds its text', docs.getState().sourceContents[zoe?.guid] === 'O posto mudou de endereço e ninguém avisou os moradores antigos.')
  const own = (x) => x.memberSourceGuids.includes(zoe.guid)
  t.check('and has its characteristics', valuesOf('cidade', own) === 'Belém' && valuesOf('data', own) === '2025-04-13' && valuesOf('nota', own) === '6.25', `${valuesOf('cidade', own)} ${valuesOf('data', own)} ${valuesOf('nota', own)}`)
  t.check('this import is one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))
  await key()
  t.check('one Ctrl+Z takes the documents and the folder', !folder() && docs.getState().sources.length === sourcesBefore, `${docs.getState().sources.length}/${sourcesBefore}`)
  await key({ shiftKey: true })
  t.check('redo brings them back', inFolder().length === 11)
  t.check('the project is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
