// Checks that run inside the program's main window, injected by the
// debug-only MAGNOLIA_AUTOMATION hook (src-tauri/src/automation.rs).
// ui-check.mjs prepends OUT (where photos go) and reads the log lines:
// "ISSUE …" is a failed check, "OK …" a passed one, "CHECK …" one line of
// Program diagnostics, "DIAGNOSTICS {json}" its full data.
;(async () => {
  if (window.top !== window || window.__labiiaChecks) return
  window.__labiiaChecks = true
  // The guided tour's invitation, made on a computer's first run, would cover the corner of the window.
  localStorage.setItem('labiia.tour', '{"invited":true}')
  await new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r)))
  const call = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args)
  const log = (m) => call('automation_log', { message: String(m) })
  addEventListener('error', (e) => log('JSERROR ' + e.message))
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const visible = (el) => !!el && el.offsetParent !== null

  async function waitFor(fn, what, timeout = 20000) {
    const end = Date.now() + timeout
    for (;;) {
      const v = fn()
      if (v) return v
      if (Date.now() > end) throw new Error('timed out waiting for ' + what)
      await sleep(250)
    }
  }
  function press(el) {
    for (const t of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }))
    el.click()
  }
  /** A photo of the window (only on a Mac; elsewhere the check goes on without it). */
  async function shot(name) {
    await sleep(800)
    try {
      await call('automation_capture', { path: `${OUT}/${name}.png` })
    } catch (e) {
      await log(`INFO no photo ${name}: ${e}`)
    }
  }
  const buttonWithText = (text, root = document) =>
    [...root.querySelectorAll('button')].find((b) => visible(b) && b.textContent.trim().includes(text))

  async function diagnostics() {
    press(await waitFor(() => document.querySelector('.start-button'), 'the Start button'))
    await sleep(500)
    const item = await waitFor(() => [...document.querySelectorAll('.start-menu-action')].find((b) => b.textContent.includes('Diagnóstico do programa')), 'Diagnóstico do programa in Start')
    press(item)
    // R and its packages are checked too: a first run on a fresh Mac is slow.
    await waitFor(() => document.querySelector('.labiia-diag-list'), 'the diagnostics list', 6 * 60 * 1000)
    let bad = 0
    for (const li of document.querySelectorAll('.labiia-diag-item')) {
      const state = li.dataset.state
      if (state === 'bad' && !(MODE === 'no-r' && li.dataset.check === 'r')) bad++
      await log(`CHECK ${li.dataset.check} ${state} ${li.innerText.replace(/\s+/g, ' ').trim()}`)
    }
    await log(bad ? `ISSUE diagnostics: ${bad} part(s) marked ✗` : 'OK diagnostics: no part marked ✗')
    if (MODE === 'no-r') {
      const r = document.querySelector('.labiia-diag-item[data-check="r"]')
      await log(r && r.dataset.state === 'bad' ? 'OK diagnostics marks R as missing' : 'ISSUE diagnostics does not mark R as missing')
    }
    await shot('02-diagnostico')
    // The full data, for whoever reads the run's results.
    try {
      const all = await call('labiia_diagnostics', { packages: ['ggplot2'] })
      await log('DIAGNOSTICS ' + JSON.stringify(all))
    } catch (e) {
      await log('ISSUE diagnostics data: ' + e)
    }
    press(buttonWithText('Fechar', document.querySelector('.labiia-diag')))
    await sleep(500)
  }

  /** Opens a lexical analysis from the ribbon, runs it and waits for its result. */
  async function lexical(id, name, timeout) {
    if (ONLY.length && !ONLY.includes(id)) return
    let button = document.querySelector(`.ribbon-btn[data-ribbon-id="${id}"]`)
    for (const tab of document.querySelectorAll('.ribbon-tab')) {
      if (visible(button)) break
      press(tab)
      await sleep(400)
      button = document.querySelector(`.ribbon-btn[data-ribbon-id="${id}"]`)
    }
    if (!visible(button)) throw new Error(`no ribbon button for ${id}`)
    // The analysis opens in a tab of its own; every check below looks only
    // inside it, never at the tabs opened before.
    const before = new Set(document.querySelectorAll('.lex-tab'))
    press(button)
    const tab = await waitFor(() => [...document.querySelectorAll('.lex-tab')].find((t) => !before.has(t) && visible(t)), `the tab of ${id}`)
    const runButton = () => [...tab.querySelectorAll('.lex-run')].find(visible)
    const inTab = (sel) => [...tab.querySelectorAll(sel)].find(visible)
    // Run turns on once the documents and R's packages have been checked.
    await waitFor(() => { const b = runButton(); return b && !b.disabled }, `the Run button of ${id}`, 3 * 60 * 1000)
      .catch(() => {
        const note = [...tab.querySelectorAll('.lex-run-note, .lex-r-panel')].filter(visible).map((n) => n.innerText).join(' | ')
        throw new Error(`${id} cannot run: ${note || 'Run stays disabled'}`)
      })
    // A click while the tab is still settling can be lost: click again until
    // the run starts (Run turns off while an analysis runs).
    for (let attempt = 0; attempt < 5; attempt++) {
      press(runButton())
      const started = await waitFor(() => runButton()?.disabled || inTab('.lex-run-error, .lex-result-head'), `${id} to start`, 8000).catch(() => false)
      if (started) break
      await log(`INFO ${id} did not start on click ${attempt + 1}; clicking again`)
    }
    const end = await waitFor(() => {
      const err = inTab('.lex-run-error')
      if (err) return { error: err.innerText.replace(/\s+/g, ' ') }
      return inTab('.lex-result-head') && !runButton()?.disabled ? { ok: true } : null
    }, `the result of ${id}`, timeout).catch(async (e) => {
      // What the analysis tab showed when time ran out.
      const seen = [...tab.querySelectorAll('.lex-run-row, .lex-section, .lex-progress, .lex-run-progress')]
        .filter(visible).map((n) => n.innerText.replace(/\s+/g, ' ').slice(0, 300))
      await log(`INFO ${id} screen: ${JSON.stringify(seen)}`)
      throw e
    })
    if (id === 'network-text' && end.ok) {
      // A result header alone can survive a failed graphics context.
      const layer = await waitFor(() => inTab('.lex-network-canvas canvas[data-words], .lex-network-canvas canvas.sigma-labels'), 'network drawing')
      await waitFor(() => {
        if (!layer.width || !layer.height) return false
        const pixels = layer.getContext('2d').getImageData(0, 0, layer.width, layer.height).data
        return pixels.some((value, i) => i % 4 === 3 && value > 0)
      }, 'painted network labels')
      const zoom = inTab('.lex-network-zoom input')
      const before = zoom.value
      press(tab.querySelectorAll('.lex-network-zoom button')[1])
      await waitFor(() => zoom.value !== before, 'zooming the network')
      await log('OK network drawn and zoomed: ' + (layer.dataset.words ? 'Canvas 2D' : 'WebGL'))
    }
    await shot(name)
    await log(end.ok ? `OK ${id} ran and shows its result` : `ISSUE ${id} failed: ${end.error}`)
  }

  /** Without R, an analysis that needs it offers to download R for Mac. */
  async function noR() {
    let button = document.querySelector('.ribbon-btn[data-ribbon-id="wordcloud"]')
    for (const tab of document.querySelectorAll('.ribbon-tab')) {
      if (visible(button)) break
      press(tab)
      await sleep(400)
      button = document.querySelector('.ribbon-btn[data-ribbon-id="wordcloud"]')
    }
    press(button)
    const offer = await waitFor(() => buttonWithText('Baixar o R'), 'the offer to download R', 60000).catch(() => null)
    await shot('03-nuvem-sem-r')
    await log(offer ? `OK without R the analysis offers "${offer.textContent.trim()}"` : 'ISSUE without R there is no offer to download it')
  }

  /** The IA tab opens AI connections and closes it; nothing is sent to any service. */
  async function aiConnections() {
    const tab = await waitFor(() => [...document.querySelectorAll('.ribbon-tab')].find((t) => t.textContent.trim() === 'IA'), 'the IA tab')
    press(tab)
    const button = await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="ai-connections"]'); return visible(b) && b }, 'the Conexões de IA button')
    press(button)
    const dialog = await waitFor(() => { const d = document.querySelector('.labiia-ai-connections'); return visible(d) && d }, 'the Conexões de IA window')
    await sleep(1500)
    await shot('02b-conexoes-ia')
    const cards = dialog.querySelectorAll('.labiia-ai-cards > *').length
    await log(cards ? `OK Conexões de IA opens with ${cards} service(s)` : 'ISSUE Conexões de IA opens without any service')
    press(await waitFor(() => buttonWithText('Fechar', dialog), 'Fechar in Conexões de IA'))
    const closed = await waitFor(() => !visible(document.querySelector('.labiia-ai-connections')), 'Conexões de IA to close', 5000).catch(() => false)
    await log(closed ? 'OK Conexões de IA closes' : 'ISSUE Conexões de IA does not close with Fechar')
  }

  /** The guided tour goes from the first stop to the last with its card whole inside the window, and leaves nothing behind. */
  async function tour() {
    press(await waitFor(() => [...document.querySelectorAll('.ribbon-tab')].find((t) => t.textContent.trim() === 'Ajuda'), 'the Ajuda tab'))
    press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="tutorial"]'); return visible(b) && b }, 'the Tutorial guiado button'))
    const skip = await waitFor(() => document.querySelector('.tour-theatre-skip, .tour-theatre-actions .tour-go'), 'the opening of the tour')
    if (skip.matches('.tour-theatre-skip')) press(skip)
    await sleep(1500)
    await shot('02d-tutorial-abertura')
    press(await waitFor(() => document.querySelector('.tour-theatre-actions .tour-go'), 'the start of the tour'))
    const total = (await waitFor(() => { const all = document.querySelectorAll('.tour-path-stop'); return all.length && all }, 'the first stop')).length
    for (let i = 0; i < total; i++) {
      await waitFor(() => [...document.querySelectorAll('.tour-path-stop')].findIndex((s) => s.getAttribute('aria-current')) === i, `stop ${i + 1} of the tour`)
      await sleep(1800)
      const card = document.querySelector('.tour-card').getBoundingClientRect()
      if (card.width < 100 || card.left < 0 || card.top < 0 || card.right > innerWidth + 1 || card.bottom > innerHeight + 1) await log(`ISSUE stop ${i + 1} of the tour: its card is cut by the window`)
      await shot(`02d-tutorial-${String(i + 1).padStart(2, '0')}`)
      press(document.querySelector('.tour-moves .tour-go'))
    }
    await waitFor(() => document.querySelector('.is-closing .tour-theatre-close'), 'the closing of the tour')
    await sleep(1500)
    await shot('02d-tutorial-fim')
    press(document.querySelector('.is-closing .tour-theatre-close'))
    await waitFor(() => !document.querySelector('.tour-theatre, .tour-card'), 'the tour to close')
    await log(`OK the guided tour goes through its ${total} stops and closes`)
  }

  /** The example project came with the program, and its version with video can be downloaded. Nothing is copied or downloaded. */
  async function example() {
    press(await waitFor(() => document.querySelector('.start-button'), 'the Start button'))
    press(await waitFor(() => [...document.querySelectorAll('.start-menu-action')].find((b) => b.textContent.includes('Projeto de exemplo')), 'Projeto de exemplo in Start'))
    const dialog = await waitFor(() => document.querySelector('.modal[aria-label="Projeto de exemplo"]'), 'the Projeto de exemplo window')
    const open = await waitFor(() => dialog.querySelector('[data-first]'), 'the button that opens the example', 5000).catch(() => null)
    await shot('02e-projeto-de-exemplo')
    await log(open ? 'OK the example project came with the program' : 'ISSUE the example project did not come with the program')
    await log(dialog.querySelector('section button') ? 'OK the example with video and audio is offered' : 'ISSUE the example with video and audio is not offered')
    press(buttonWithText('Fechar', dialog))
    await waitFor(() => !dialog.isConnected, 'the Projeto de exemplo window to close')
  }

  // A new code belongs only to the selection still active when + is pressed.
  async function coding() {
    const store = async (name) => {
      const url = location.origin + '/stores/' + name + '-store.ts'
      const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.split('?')[0] === url).pop()
      return import(loaded || url)
    }
    const docs = (await store('document')).useDocumentStore
    const codes = (await store('code')).useCodeStore
    const project = (await store('project')).useProjectStore
    const source = docs.getState().sources[0]
    docs.getState().viewDocument(source.guid)
    const pane = await waitFor(() => [...document.querySelectorAll('[data-text-pane-scroller]')].find(visible), 'open interview')
    const select = async () => {
      const node = await waitFor(() => pane.querySelector('[data-cpoffset="0"]')?.firstChild, 'interview text')
      const view = pane.querySelector('.text-document')
      view.focus()
      const range = document.createRange()
      range.setStart(node, 0)
      range.setEnd(node, 10)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
      node.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      await waitFor(() => document.querySelector('[data-selection-menu-button]'), 'selection menu')
      if (getSelection().toString() !== 'Entrevista') throw new Error('unexpected selection')
    }
    const create = async (name) => {
      press(await waitFor(() => document.querySelector('[data-new-code]'), 'New Code button'))
      const input = await waitFor(() => document.querySelector('.modal input[type="text"]'), 'code name')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, name)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(250)
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitFor(() => !input.isConnected && codes.getState().flatCodes().some((c) => c.name === name), name)
    }
    await select()
    await create('Com trecho')
    await select()
    press(pane)
    await waitFor(() => getSelection().isCollapsed, 'cleared selection')
    await create('Sem trecho')
    await waitFor(() => !project.getState().isDirty, 'saved project', 30000)
    await shot('02c-codigos')
    await log('OK created codes with and without a selection and saved the project')
  }

  try {
    await call('automation_set_size', { width: 1400, height: 900 })
    await sleep(6000)
    await shot('01-janela')
    await log('OK main window open: ' + document.title)
    await diagnostics()
    if (MODE === 'normal' && (!ONLY.length || ONLY.includes('coding'))) await coding()
    // A failure here is logged and the lexical checks still run; the window
    // is closed so it cannot cover the ribbon.
    if (MODE === 'normal' && (!ONLY.length || ONLY.includes('ai'))) {
      try {
        await aiConnections()
      } catch (e) {
        await log('ISSUE Conexões de IA: ' + (e && e.message ? e.message : e))
        await shot('99-conexoes-ia-erro')
        const open = document.querySelector('.labiia-ai-connections')
        if (visible(open)) press(buttonWithText('Fechar', open) ?? open.parentElement)
        await sleep(500)
      }
    }
    for (const [id, check] of [['tour', tour], ['example', example]]) {
      if (MODE !== 'normal' || (ONLY.length && !ONLY.includes(id))) continue
      try {
        await check()
      } catch (e) {
        await log(`ISSUE ${id}: ` + (e && e.message ? e.message : e))
        await shot(`99-${id}-erro`)
        // What stayed open would cover the ribbon for the checks that follow.
        document.querySelector('.tour-close')?.click()
        await sleep(800)
        document.querySelector('.tour-theatre-close')?.click()
        const dialog = document.querySelector('.modal[aria-label="Projeto de exemplo"]')
        if (dialog) press(buttonWithText('Fechar', dialog))
        await sleep(800)
      }
    }
    if (MODE === 'no-r') {
      await noR()
      // Analyses without R keep working.
      await lexical('bigrams', '04-bigramas-sem-r', 5 * 60 * 1000)
    } else {
      await lexical('wordcloud', '03-nuvem', 5 * 60 * 1000)
      await lexical('chd', '04-chd', 10 * 60 * 1000)
      await lexical('network-text', '05-rede-textual', 5 * 60 * 1000)
    }
  } catch (e) {
    await log('ISSUE ' + (e && e.message ? e.message : e))
    await shot('99-erro')
  }
  await log('DONE')
  await call('automation_quit')
})()
