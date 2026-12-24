// The attribute grid: a cell changed there is one change to the project, a
// value that doesn't fit its attribute is refused with the reason, the
// selected rows are filled at once, and a sheet made from the exported one
// changes exactly the cells that say something else, after being shown.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const tags = (await t.module('stores/tag-store')).useTagStore
  const project = (await t.module('stores/project-store')).useProjectStore
  const undo = (await t.module('stores/undo-store')).useUndoStore

  const exportsMade = []
  const exportTable = window.api.labiiaExportTable
  window.api.labiiaExportTable = async (request) => {
    const result = await exportTable(request)
    exportsMade.push({ request, result })
    return result
  }

  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const enter = (el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  const dialog = () => document.querySelector('[aria-labelledby="labiia-attribute-grid-title"]')
  const form = () => document.querySelector('[aria-labelledby="labiia-attribute-title"]')
  const sheet = () => document.querySelector('[aria-labelledby="labiia-sheet-title"]')
  const button = (label, root) => [...(root?.querySelectorAll('button') ?? [])].find((b) => t.visible(b) && b.textContent.trim() === label)
  const grid = () => dialog().querySelector('[role="grid"]')
  const rows = () => [...grid().querySelectorAll('.labiia-grid-body-row')]
  const heading = (name) => [...grid().querySelectorAll('[role="columnheader"]')].find((h) => h.textContent.trim() === name)
  const rowNamed = (name) => rows().find((r) => r.querySelector('[role="gridcell"][aria-colindex="2"]')?.textContent === name)
  const cell = (row, column) => rowNamed(row)?.querySelector(`[role="gridcell"][aria-colindex="${heading(column)?.getAttribute('aria-colindex')}"]`)
  const shown = (row, column) => cell(row, column)?.textContent ?? '?'
  const alert = () => dialog().querySelector('[role="alert"]')?.textContent ?? ''
  const category = (name) => tags.getState().categories.find((c) => c.name === name)
  const stored = (name, documentName) => {
    const guid = docs.getState().sources.find((s) => s.name === documentName)?.guid
    return tags.getState().tags.filter((x) => x.categoryGuid === category(name)?.guid && x.memberSourceGuids.includes(guid)).map((x) => x.value ?? x.name).join('|')
  }
  const key = async (opts) => {
    grid().focus()
    grid().dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true, ...opts }))
    await t.sleep(900)
  }
  /** Double-click a cell, type and press Enter. */
  const type = async (row, column, value) => {
    t.dblclick(cell(row, column))
    const input = await t.until(() => grid().querySelector('.labiia-grid-editor'), 3000)
    if (!input) return false
    set(input, value)
    await t.sleep(100)
    enter(input)
    await t.sleep(700)
    return true
  }

  // ── Opening it from the ribbon ──
  const ribbon = () => [...document.querySelectorAll('button')].find((b) => t.visible(b) && b.textContent.trim() === 'Attribute grid')
  if (!ribbon()) {
    for (const tab of document.querySelectorAll('.ribbon-tab')) {
      t.press(tab)
      await t.sleep(200)
      if (ribbon()) break
    }
  }
  t.check('the ribbon has the attribute grid', !!ribbon())
  t.press(ribbon())
  t.check('it opens', !!(await t.until(() => dialog() && rows().length > 0, 10000)))
  const documents = docs.getState().sources.filter((s) => s.sourceType !== 'survey').length
  t.check('a row for each document', Number(grid().getAttribute('aria-rowcount')) - 1 === documents, `${grid().getAttribute('aria-rowcount')} vs ${documents}`)

  // ── New attributes, by the dialog ──
  const create = async (name, kind, options) => {
    t.press(button('New attribute…', dialog()))
    await t.until(form, 3000)
    set(form().querySelector('input[type="text"]'), name)
    set(form().querySelector('select'), kind)
    await t.sleep(100)
    if (options) set(form().querySelector('textarea[rows="5"]'), options)
    await t.sleep(100)
    t.press(button('Save', form()))
    return !!(await t.until(() => !form() && heading(name), 5000))
  }
  t.check('a number attribute is created', await create('Age', 'numeric'))
  t.check('a date attribute is created', await create('Visit date', 'date'))
  t.check('a closed list is created', await create('Group', 'list', 'Alpha\nBeta'))

  const [first, second, third, fourth] = rows().map((r) => r.querySelector('[role="gridcell"][aria-colindex="2"]').textContent)
  t.log('rows: ' + [first, second, third, fourth].join(', '))

  // ── One cell at a time ──
  undo.getState().clearHistory()
  t.check('double-clicking a cell edits it', await type(first, 'Age', '34'))
  t.check('the value is in the cell and in the project', shown(first, 'Age') === '34' && stored('Age', first) === '34', `${shown(first, 'Age')} / ${stored('Age', first)}`)
  t.check('one cell is one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))

  // Keyboard alone: click, Enter, type, Enter.
  t.press(cell(third, 'Age'))
  await t.sleep(100)
  enter(grid())
  const input = await t.until(() => grid().querySelector('.labiia-grid-editor'), 3000)
  t.check('Enter edits the current cell', !!input)
  if (input) {
    set(input, '50')
    await t.sleep(100)
    enter(input)
    await t.sleep(700)
  }
  t.check('and Enter keeps what was typed', stored('Age', third) === '50', stored('Age', third))

  await type(first, 'Age', 'abc')
  t.check('a word is refused where a number goes', stored('Age', first) === '34' && shown(first, 'Age') === '34', stored('Age', first))
  t.check('and the reason is said', alert().includes('“abc” is not a number') && alert().includes(first), alert())
  await type(first, 'Visit date', '02/31/2025')
  t.check('a day that doesn\'t exist is refused', stored('Visit date', first) === '' && alert().includes('not a valid date'), `${stored('Visit date', first)} / ${alert()}`)
  await type(first, 'Visit date', '03/25/2025')
  t.check('a date that exists goes in', stored('Visit date', first) !== '' && alert() === '', `${stored('Visit date', first)} / shown ${shown(first, 'Visit date')}`)
  t.log(`date stored "${stored('Visit date', first)}", shown "${shown(first, 'Visit date')}"`)

  // ── Filling the selected rows ──
  const gutter = (name, opts = {}) => rowNamed(name).querySelector('[role="rowheader"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...opts }))
  gutter(first)
  await t.sleep(200)
  gutter(third, { shiftKey: true })
  await t.sleep(200)
  t.check('three rows are selected', dialog().querySelector('.labiia-grid-status').textContent.includes('3'), dialog().querySelector('.labiia-grid-status').textContent)
  set(dialog().querySelector('select[aria-label="Attribute to fill"]'), category('Group').guid)
  await t.sleep(200)
  set(dialog().querySelector('[aria-label="Value"]'), 'Alpha')
  await t.sleep(200)
  undo.getState().clearHistory()
  t.press(button('Fill selected', dialog()))
  await t.sleep(900)
  const three = () => [first, second, third].map((d) => stored('Group', d)).join()
  t.check('the three get the value', three() === 'Alpha,Alpha,Alpha' && stored('Group', fourth) === '', `${three()} / ${stored('Group', fourth)}`)
  t.check('the grid says how many changed', dialog().textContent.includes('3 cells changed'))
  t.check('filling is one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))
  await key()
  t.check('one Ctrl+Z empties the three', three() === ',,' && shown(second, 'Group') === '', three())
  await key({ shiftKey: true })
  t.check('redo fills them again', three() === 'Alpha,Alpha,Alpha' && shown(second, 'Group') === 'Alpha', three())

  // ── Export ──
  const exportAs = async (request) => {
    t.press([...dialog().querySelectorAll('button[aria-haspopup="menu"]')].find(t.visible))
    const item = await t.until(() => [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes(request)), 3000)
    const n = exportsMade.length
    t.press(item)
    await t.until(() => exportsMade.length > n, 20000)
    return exportsMade[n]
  }
  const made = await exportAs('CSV (.csv)')
  t.check('the CSV is written', !!made?.result?.path, made?.result?.path)
  const csv = made.request.csv.replace(/^\uFEFF/, '')
  const delimiter = csv.split('\n')[0].includes(';') ? ';' : ','
  const parse = (text) => {
    const out = [[]]
    let value = ''
    let quoted = false
    for (let i = 0; i < text.length; i++) {
      const c = text[i]
      if (quoted) {
        if (c !== '"') value += c
        else if (text[i + 1] === '"') { value += '"'; i++ }
        else quoted = false
      } else if (c === '"') quoted = true
      else if (c === delimiter) { out[out.length - 1].push(value); value = '' }
      else if (c === '\n') { out[out.length - 1].push(value); value = ''; out.push([]) }
      else if (c !== '\r') value += c
    }
    return out.filter((r) => r.length > 1)
  }
  const table = parse(csv)
  const header = table[0]
  const at = (name) => header.indexOf(name)
  t.log('exported header: ' + header.join(' | '))
  t.check('it starts with the program\'s identifier and has the attributes', header[0] === 'labiia_id' && ['Name', 'Age', 'Visit date', 'Group'].every((h) => at(h) > 0))
  t.check('and a row for each document', table.length === documents + 1, String(table.length - 1))
  const line = (name) => table.find((r) => r[at('Name')] === name)
  t.check('the values are written', line(first)[at('Age')] === '34' && line(first)[at('Visit date')] === '2025-03-25' && line(second)[at('Group')] === 'Alpha', line(first).join(' | '))

  // ── Updating with a sheet made from it ──
  const writeSheet = async (name, lines) => {
    const field = (v) => (v.includes(delimiter) || /["\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    const text = '\uFEFF' + lines.map((r) => r.map(field).join(delimiter)).join('\r\n') + '\r\n'
    const path = (await exportTable({ format: 'csv', table: null, csv: text, defaultName: name })).path
    // Stands in for choosing the file in the dialog.
    await t.call('automation_grant', { path })
    return path
  }
  const unchanged = await writeSheet('same-as-exported', table)
  const changed = table.map((r, i) => [...r, i === 0 ? 'City' : ''])
  const edit = (name, column, value) => { changed.find((r) => r[at('Name')] === name)[column === 'City' ? header.length : at(column)] = value }
  edit(first, 'Age', '35')
  edit(second, 'Group', 'Beta')
  edit(third, 'Age', '') // an empty cell changes nothing
  edit(fourth, 'Age', 'abc')
  edit(first, 'City', 'Recife')
  changed.push(header.map((_, i) => (i === 0 ? 'NOBODY' : i === 1 ? 'Ghost' : '')).concat(''))
  const update = await writeSheet('update', changed)

  let chosen = unchanged
  const pick = window.api.importTextFile
  window.api.importTextFile = () => window.api.readTextFiles([chosen])
  t.press(button('Update with a spreadsheet…', dialog()))
  await t.until(sheet, 3000)
  t.press(button('Choose file…', sheet()))
  t.check('the exported sheet, unchanged, has no difference', !!(await t.until(() => sheet().textContent.includes('No differences'), 15000)), sheet().textContent.slice(0, 500))
  chosen = update
  t.press(button('Choose another…', sheet()))
  const differences = () => [...sheet().querySelectorAll('.labiia-grid-body-row')].map((r) => [...r.querySelectorAll('[role="gridcell"]')].map((c) => c.textContent).slice(0, 4).join(' | '))
  t.check('two differences to begin with', !!(await t.until(() => sheet().textContent.includes('2 differences') && differences().length === 2, 15000)), sheet().textContent.slice(0, 500))
  t.check('the two expected ones', differences().includes(`${first} | Age | 34 | 35`) && differences().includes(`${second} | Group | Alpha | Beta`), JSON.stringify(differences()))
  t.check('the unknown row is listed', sheet().textContent.includes('1 row with no match') && sheet().textContent.includes('NOBODY'))
  t.check('the invalid value is listed', sheet().textContent.includes('1 invalid value') && sheet().textContent.includes('“abc”'))
  const city = [...sheet().querySelectorAll('label')].find((l) => l.textContent.includes('City (new attribute)'))?.querySelector('input')
  t.check('a new column is offered, not taken', !!city && !city.checked)
  city?.click()
  t.check('taking it adds its difference', !!(await t.until(() => sheet().textContent.includes('3 differences') && differences().length === 3, 5000)), JSON.stringify(differences()))
  t.check('nothing changed before applying', stored('Age', first) === '34' && !category('City'))
  undo.getState().clearHistory()
  t.press(button('Apply 3 changes', sheet()))
  t.check('the dialog closes', !!(await t.until(() => !sheet(), 10000)))
  await t.sleep(900)
  const now = () => [stored('Age', first), stored('Group', second), stored('City', first), stored('Age', third), stored('Age', fourth)].join(',')
  t.check('exactly those are applied', now() === '35,Beta,Recife,50,', now())
  t.check('the grid says how many', dialog().textContent.includes('3 values updated'))
  t.check('the update is one Undo step', undo.getState().undoStack.length === 1, String(undo.getState().undoStack.length))
  await key()
  t.check('one Ctrl+Z takes all of it back, the new attribute too', now() === '34,Alpha,,50,' && !category('City'), now())
  await key({ shiftKey: true })
  t.check('redo applies it again', now() === '35,Beta,Recife,50,', now())
  window.api.importTextFile = pick

  t.press(button('Done', dialog()))
  t.check('the grid closes', !!(await t.until(() => !dialog(), 3000)))
  t.check('the project is saved', !!(await t.until(() => !project.getState().isDirty, 30000)))
}
