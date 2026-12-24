// Walks the program's main window through the screens the manual shows,
// injected by the debug-only MAGNOLIA_AUTOMATION hook. Before each picture
// it logs "SHOT <name>" and waits; run.mjs takes the picture meanwhile.
;(async () => {
  if (window.top !== window || window.__manualShots) return
  window.__manualShots = true
  await new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r)))
  // The words of the screen and of the project, in the manual's language;
  // run.mjs writes them before this script.
  const W = window.__manualWords
  const call = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args)
  const log = (m) => call('automation_log', { message: String(m) })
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
  function press(el, double = false) {
    for (const t of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }))
    el.click()
    if (double) el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, detail: 2 }))
  }
  async function shot(name) {
    await sleep(1200)
    await log('SHOT ' + name)
    await sleep(3000)
  }
  const leaf = (text) => [...document.querySelectorAll('*')].find((x) => x.children.length === 0 && x.textContent.trim() === text && visible(x) && !x.closest('[data-margin-label]'))
  const button = (text, root = document) => [...root.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.trim().includes(text)).pop()
  async function ribbonTab(name) {
    press(await waitFor(() => [...document.querySelectorAll('.ribbon-tab')].find((t) => t.textContent.trim() === name), 'the ribbon tab ' + name))
    await sleep(500)
  }
  async function step(name, fn) {
    if (W.only && !W.only.includes(name)) return
    try { await fn() } catch (e) { await log('ISSUE ' + name + ': ' + (e && e.message ? e.message : e)) }
  }

  async function lexical(id, name, timeout) {
    await ribbonTab(W.lexical)
    const before = new Set(document.querySelectorAll('.lex-tab'))
    press(await waitFor(() => { const b = document.querySelector(`.ribbon-btn[data-ribbon-id="${id}"]`); return visible(b) && b }, id))
    const tab = await waitFor(() => [...document.querySelectorAll('.lex-tab')].find((t) => !before.has(t) && visible(t)), `the tab of ${id}`)
    const run = () => [...tab.querySelectorAll('.lex-run')].find(visible)
    await waitFor(() => { const b = run(); return b && !b.disabled }, `Run of ${id}`, 3 * 60 * 1000)
    for (let i = 0; i < 5; i++) {
      press(run())
      if (await waitFor(() => run()?.disabled || tab.querySelector('.lex-result-head'), id, 8000).catch(() => false)) break
    }
    await waitFor(() => tab.querySelector('.lex-run-error') || (tab.querySelector('.lex-result-head') && !run()?.disabled), `the result of ${id}`, timeout)
    await shot(name)
  }

  await call('automation_set_size', { width: 1400, height: 900 })
  await sleep(6000)

  await step('document', async () => {
    press(await waitFor(() => leaf(W.firstInterview), 'the first interview'), true)
    await sleep(1500)
    await shot('documento-codificado')
  })
  await step('coding bar', async () => {
    press(await waitFor(() => leaf(W.firstInterview), 'the first interview'), true)
    await sleep(1500)
    // The first question, which no code marks: the selection stands out.
    const view = await waitFor(() => document.querySelector('.text-document'), 'the document')
    const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node && !node.nodeValue.trim().endsWith('?')) node = walker.nextNode()
    getSelection().setBaseAndExtent(node, 0, node, node.nodeValue.trimEnd().length)
    node.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    await waitFor(() => document.querySelector('.qc-bar'), 'the coding bar')
    await shot('barra-de-codificacao')
    press(document.querySelector('.qc-bar .qc-close'))
    getSelection().removeAllRanges()
    await sleep(500)
  })
  await step('code passages', async () => {
    press(await waitFor(() => leaf(W.firstCode), 'the first code'), true)
    await sleep(1500)
    await shot('trechos-de-um-codigo')
    // The query panel would cover the next screens.
    const head = leaf(W.query)
    const close = head && [...head.parentElement.querySelectorAll('button')].pop()
    if (close) press(close)
    await sleep(500)
  })
  await step('code frequencies', async () => {
    await ribbonTab(W.analyses)
    press(await waitFor(() => button(W.codeFrequencies), 'Code Frequencies'))
    await sleep(1500)
    // Grouped by the characteristic of the year, then every code in the rows.
    for (const which of ['group', 'codes']) {
      const all = [...document.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.includes(W.selectManually))
      press(which === 'group' ? all[0] : all[all.length - 1])
      press(await waitFor(() => button(W.selectAll), 'Select All'))
      await sleep(300)
      press(await waitFor(() => [...document.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.trim() === W.ok).pop(), 'OK'))
      await sleep(800)
    }
    await shot('frequencias-de-codigos')
  })
  await step('coding clusters', async () => {
    await ribbonTab(W.analyses)
    press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="coding-clusters"]'); return visible(b) && b }, 'Coding clusters'))
    const tab = await waitFor(() => [...document.querySelectorAll('.labiia-clustering-shell')].find(visible), 'the clusters tab')
    press(await waitFor(() => button(W.chooseCodes, tab), 'Select codes'))
    press(await waitFor(() => button(W.selectAll), 'Select All'))
    await sleep(300)
    press(await waitFor(() => [...document.querySelectorAll('button')].filter((b) => visible(b) && b.textContent.trim() === W.ok).pop(), 'OK'))
    const tree = await waitFor(() => tab.querySelector('.labiia-cluster-tree'), 'the dendrogram')
    tree.closest('.analysis-section').scrollIntoView({ block: 'end' })
    await shot('agrupamento-por-codificacao')
  })
  await step('diagnostics', async () => {
    press(await waitFor(() => document.querySelector('.start-button'), 'the Start button'))
    await sleep(500)
    press(await waitFor(() => [...document.querySelectorAll('.start-menu-action')].find((b) => b.textContent.includes(W.diagnostics)), 'Program diagnostics'))
    await waitFor(() => document.querySelector('.labiia-diag-list'), 'the diagnostics list', 6 * 60 * 1000)
    // The manual is public: folder paths show a generic user name, not the
    // name of whoever took the pictures.
    const walker = document.createTreeWalker(document.querySelector('.labiia-diag'), NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      n.nodeValue = n.nodeValue
        .replace(/\\Packages\\Claude_[^\\]+\\LocalCache\\Local/g, '')
        .replace(/([A-Z]:\\Users\\)[^\\]+/g, '$1' + W.folder)
        .replace(/\\Temp\\labiia-manual-[^\\]+/g, '\\Temp\\labiia')
    }
    await shot('diagnostico')
    press(button(W.close, document.querySelector('.labiia-diag')))
    await sleep(500)
  })
  await step('ai connections', async () => {
    await ribbonTab(W.ai)
    press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="ai-connections"]'); return visible(b) && b }, 'AI connections'))
    const dialog = await waitFor(() => { const d = document.querySelector('.labiia-ai-connections'); return visible(d) && d }, 'the AI connections window')
    await shot('conexoes-de-ia')
    press(button(W.close, dialog))
    await sleep(500)
  })
  await step('ai assistance', async () => {
    // What a reader sees the first time: both apps installed, none connected.
    // Asked for real, it would show the connections of whoever took the
    // pictures, and a development build offers no Connect button.
    // Tauri's own `invoke` cannot be replaced, but its answers come by fetch.
    const real = window.fetch
    window.fetch = async (url, ...rest) => {
      const answer = await real(url, ...rest)
      if (!String(url).includes('mcp_status')) return answer
      const state = { ...(await answer.json()), claude: 'missing', codex: 'missing', devBuild: false }
      return new Response(JSON.stringify(state), { status: answer.status, headers: answer.headers })
    }
    try {
      await ribbonTab(W.ai)
      press(await waitFor(() => { const b = document.querySelector('.ribbon-btn[data-ribbon-id="ai-review"]'); return visible(b) && b }, 'AI Assistance'))
      await waitFor(() => document.querySelector('[data-ai-app="codex"] button'), 'the Connect button')
      await shot('assistencia-de-ia')
    } finally {
      window.fetch = real
    }
  })
  await step('wordcloud', () => lexical('wordcloud', 'nuvem-de-palavras', 5 * 60 * 1000))
  await step('chd', () => lexical('chd', 'chd', 10 * 60 * 1000))
  await step('network', () => lexical('network-text', 'rede-textual', 5 * 60 * 1000))
  await log('DONE')
  await call('automation_quit')
})()
