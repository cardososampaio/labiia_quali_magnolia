// Runs after records.js, in a fresh window on the same project: the record
// type, the records, their answers and their marked passages came back.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const codes = (await t.module('stores/code-store')).useCodeStore
  const state = (await t.module('labiia/state/store')).useLabiiaState
  const { t: tr } = await t.module('i18n/index')
  const data = () => state.getState().data
  await t.until(() => data().records.length > 0, 10000)

  const type = data().recordTypes[0]
  t.check('the record type came back', type?.name === 'Barrier' && type.fields.map((f) => f.name).join() === 'Kind,Since,Intensity,Summary' && type.fields[0].listOptions.join() === 'Money,Time,Health', JSON.stringify(type?.fields))
  const [ana, merged] = data().records
  const of = (record, name) => record?.values[type.fields.find((f) => f.name === name).guid]
  t.check('two records, as they were left', data().records.length === 2, String(data().records.length))
  t.check('their answers', of(ana, 'Since')?.values?.[0] === '2024-05-03' && of(ana, 'Intensity')?.values?.[0] === '3.5' && of(ana, 'Summary')?.values?.[0] === 'Two jobs leave no time.' && of(ana, 'Kind')?.values?.[0] === 'Money', JSON.stringify(ana?.values))
  t.check('"not stated" and "does not apply" survive saving', of(merged, 'Since')?.state === 'missing' && of(merged, 'Intensity')?.state === 'notApplicable', JSON.stringify(merged?.values))
  const marked = (record) => record.evidence.filter((e) => docs.getState().sources.find((s) => s.guid === e.sourceGuid)?.selections.some((x) => x.guid === e.selectionGuid)).length
  t.check('every passage is still marked in its document', marked(ana) === 2 && marked(merged) === 3, `${marked(ana)} of ${ana?.evidence.length}, ${marked(merged)} of ${merged?.evidence.length}`)
  const tree = () => [...document.querySelectorAll('.labiia-records [role="treeitem"]')].filter(t.visible)
  t.check('the panel lists them again', !!(await t.until(() => tree().length === 3, 5000)), String(tree().length))
  const codeItems = [...document.querySelectorAll('[role="tree"] [role="treeitem"][aria-level]')].filter((e) => !e.closest('.labiia-records'))
  t.check('and they are still no codes of the research', !codeItems.some((e) => /^Barrier/.test(e.textContent.trim())) && codes.getState().flatCodes().some((c) => c.name === 'Wellbeing'))
  docs.getState().viewDocument(docs.getState().sources.find((s) => s.name === 'Interview - Ana.txt').guid)
  t.check('the reader marks the evidence again', !!(await t.until(() => document.querySelector('[data-record-chip]'), 5000)))

  // ── Merging in a copy that has records ──────────────────────────────
  // The type is deleted here, without saving: the file still has it, so
  // merging that file has to bring the type, the records and their evidence.
  const project = (await t.module('stores/project-store')).useProjectStore
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter(t.visible)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label) => shown('button').find((b) => text(b) === label)
  const dialog = () => shown('[role="dialog"]').pop()
  const shot = async (name) => { if (!window.__shots) return; await t.sleep(700); t.log('SHOT ' + name); await t.sleep(2500) }
  const file = project.getState().filePath
  await t.call('automation_set_size', { width: 1366, height: 768 })
  window.api.askConfirm = async () => true
  const typeRow = shown('.labiia-record-row')[0]
  const box = typeRow.getBoundingClientRect()
  typeRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: box.left + 40, clientY: box.top + 8 }))
  const remove = await t.until(() => shown('[role="menuitem"]').find((e) => text(e) === tr('labiia.records.type.deleteMenu')), 3000)
  t.press(remove)
  await t.sleep(400)
  if (data().recordTypes.length && dialog()) t.press(shown('button', dialog()).pop())
  t.check('the type can be deleted from the panel, with its records', !!(await t.until(() => data().recordTypes.length === 0 && data().records.length === 0, 5000)), `${data().recordTypes.length} types, ${data().records.length} records`)

  window.api.pickProjectFile = async () => file
  t.press(button(tr('toolbar.merge')))
  const inReview = (label) => shown('button').find((b) => !b.classList.contains('ribbon-btn') && !b.closest('.labiia-records') && text(b).startsWith(label))
  // The list of what differs, at the side of the review.
  const section = await t.until(() => shown('[role="button"]').find((e) => e.firstElementChild?.textContent === tr('labiia.records.title')), 30000)
  t.check('the review of the merge has a section for the records', !!section)
  t.press(section)
  await t.sleep(500)
  const boxes = () => shown('input[type="checkbox"]')
  t.check('with the type and the two records that only the file has', boxes().length === 3, shown('label').map(text).join(' | '))
  t.press(inReview(tr('merge.selectAll')))
  await t.sleep(500)
  await shot('merge-records')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('merge-records-dark')
  document.documentElement.setAttribute('data-theme', 'windows')
  // The evidence travels with its record: it is not offered again as codings of
  // the research.
  const review = (await t.module('stores/merge-review-store')).useMergeReviewStore
  const offered = review.getState().diff.codings.flatMap((c) => (c.coarse ? [] : [...c.onlyMine, ...c.onlyTheirs]))
  t.check('the evidence is not listed among the codings', offered.length === 0, String(offered.length))
  const apply = inReview(tr('merge.applyApproved', { count: 3 }).split(' ')[0])
  t.check('approving them arms the button that applies', !!apply && !apply.disabled, apply && text(apply))
  t.press(apply)
  t.check('merging brings the type and both records back', !!(await t.until(() => data().recordTypes.length === 1 && data().records.length === 2, 15000)), `${data().recordTypes.length} types, ${data().records.length} records`)
  const all = data().records.flatMap((r) => r.evidence)
  const back = all.filter((e) => docs.getState().sources.find((x) => x.guid === e.sourceGuid)?.selections.some((x) => x.guid === e.selectionGuid)).length
  t.check('with every passage marked again', all.length === 5 && back === 5, `${back} of ${all.length}`)
  t.log(tr('labiia.records.title'))
}
