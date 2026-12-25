// Runs in Magnolia's main window, ahead of each spec (see run.mjs). It
// reports to the runner through the automation_log command, one line per
// event: "CHECK ok|FAIL <label>", "ERROR <message>", "DONE".
// Specs define `async function spec(t)`; `t` is the toolkit below.
;(function () {
  if (window.top !== window || window.__e2e) return
  window.__e2e = true
  // The guided tour's invitation, made on a computer's first run, would cover the corner of the window.
  localStorage.setItem('labiia.tour', '{"invited":true}')
  const call = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args)
  const log = (m) => call('automation_log', { message: String(m) })

  // Anything the page reports as wrong fails the run.
  const origError = console.error
  console.error = (...a) => {
    log('ERROR console.error: ' + a.map((x) => (x && x.stack) || String(x)).join(' ').slice(0, 400))
    origError(...a)
  }
  const origWarn = console.warn
  console.warn = (...a) => {
    const s = a.map(String).join(' ')
    // "Invalid layout" is react-resizable-panels saying a PanelGroup's
    // sizes don't add up to 100 (App.tsx equalShares): a real mistake, and
    // one that only shows in the console, so let it fail the run.
    if (/React|Maximum update depth|act\(|Invalid layout/i.test(s)) log('ERROR console.warn: ' + s.slice(0, 400))
    origWarn(...a)
  }
  addEventListener('error', (e) => log('ERROR ' + e.message))
  addEventListener('unhandledrejection', (e) => log('ERROR unhandled rejection: ' + ((e.reason && e.reason.message) || e.reason)))

  // A test window works behind the others, and Windows (WebView2) doesn't
  // tell the page about the focus while its window hasn't got it: focus()
  // moves document.activeElement, but no focus or blur event comes, so
  // nothing that waits for one happens. Send those the browser left out, so
  // a spec sees what a user, whose window is in front, does.
  let told = null
  for (const type of ['focus', 'blur']) addEventListener(type, (e) => { if (e.isTrusted) told?.add(type) }, true)
  const tell = (el, type, bubbling, relatedTarget) => {
    el.dispatchEvent(new FocusEvent(type, { relatedTarget, composed: true }))
    el.dispatchEvent(new FocusEvent(bubbling, { relatedTarget, composed: true, bubbles: true }))
  }
  const held = () => (document.activeElement === document.body ? null : document.activeElement)
  for (const proto of [HTMLElement.prototype, SVGElement.prototype]) {
    for (const method of ['focus', 'blur']) {
      const original = proto[method]
      proto[method] = function (...args) {
        const outer = told
        const mine = (told = new Set())
        const from = held()
        original.apply(this, args)
        const to = held()
        told = outer
        if (from === to) return
        if (from && !mine.has('blur')) tell(from, 'blur', 'focusout', to)
        // Something told of the blur may have moved the focus on.
        if (to && to === held() && !mine.has('focus')) tell(to, 'focus', 'focusin', from)
      }
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const t = {
    log,
    call,
    sleep,
    /** Record a check; a failed one fails the run. */
    check(label, ok, detail) {
      log('CHECK ' + (ok ? 'ok   ' : 'FAIL ') + label + (detail ? ' — ' + detail : ''))
      return !!ok
    },
    /** A module of the app (as the dev server serves it), e.g. t.module('stores/query-store'). */
    //  The address the app itself loaded it from: a dev server that has
    //  reloaded a module since it started serves it as "…?t=<when>", and
    //  importing the plain address would give a second, separate copy of
    //  it (a store with nothing in it).
    module: (path) => {
      const plain = location.origin + '/' + path + '.ts'
      const loaded = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.split('?')[0] === plain).pop()
      return import(loaded ?? plain)
    },
    visible: (el) => !!el && el.offsetParent !== null,
    /** Click as a user does: press, release, click. */
    press(el) {
      for (const type of ['mousedown', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    },
    dblclick(el) {
      t.press(el)
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    },
    /** Wait until `test()` is truthy (polling), or give up after `ms`. */
    async until(test, ms = 10000, step = 100) {
      const start = Date.now()
      while (Date.now() - start < ms) {
        const v = await test()
        if (v) return v
        await sleep(step)
      }
      return null
    }
  }

  ;(async () => {
    await new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r)))
    try {
      // The project opens, and settles, before the spec starts.
      const project = (await t.module('stores/project-store')).useProjectStore
      // A timing spec with a very large project may ask for longer.
      if (!(await t.until(() => project.getState().filePath, window.__e2eOpenMs ?? 30000))) throw new Error('the project never opened')
      await sleep(2000)
      // eslint-disable-next-line no-undef
      await spec(t)
    } catch (e) {
      // WebKit's stack is only where it was thrown: the message says what.
      log('ERROR spec threw: ' + String((e && e.message) || e) + (e && e.stack ? ' at ' + e.stack : ''))
    }
    log('DONE')
    await call('automation_quit')
  })()
})()
