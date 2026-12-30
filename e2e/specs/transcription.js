// Transcribe: a real recording read on this computer, from the button to the
// transcript with its times, its speakers and the captions over the video.
// Needs E2E_SPEECH (see transcription.prepare.mjs); nothing is downloaded.

async function spec(t) {
  const docs = (await t.module('stores/document-store')).useDocumentStore
  const undo = (await t.module('stores/undo-store')).useUndoStore
  const { speechApi } = await t.module('labiia/transcription/api')
  const { sendSpeech } = await t.module('labiia/transcription/audio')
  const { sourceTypeFromExtension } = await t.module('utils/format-registry')
  const { t: tr, currentLanguage } = await t.module('i18n/index')

  const shot = async (name, wait = 500) => { if (!window.__shots) return; await t.sleep(wait); t.log('SHOT ' + name); await t.sleep(1500) }
  const shown = (sel, root = document) => [...root.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0)
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
  const button = (label, root = document) => shown('button', root).find((b) => text(b) === label)
  const key = (el, k, o = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  window.api.askConfirm = async () => true

  await t.call('automation_set_size', { width: 1366, height: 768 })
  const status = await speechApi.status()
  t.log(JSON.stringify(status.computer))
  t.check('the program says what this computer has', status.computer?.memory > 1e9 && status.computer.cores > 0 && status.computer.free > 0)
  if (!status.models.find((m) => m.id === 'multi-small')?.installed) { t.log('SKIP no speech models: set E2E_SPEECH'); return }
  const folder = '__E2E_SPEECH__'

  const add = async (name) => {
    await t.call('automation_grant', { path: `${folder}/${name}` })
    const [f] = await window.api.readTextFiles([`${folder}/${name}`])
    if (!f || f.error) { t.log(`(no ${name}: ${f?.error})`); return null }
    return docs.getState().addSource(f.name, f.content, sourceTypeFromExtension(f.extension), f.formatting)
  }
  const source = (guid) => docs.getState().sources.find((s) => s.guid === guid)
  const handleOf = (guid) => source(guid).formatData.videoFilePath ?? source(guid).formatData.audioFilePath

  // ── An hour with a beep every five minutes: every format keeps the time ──
  const listen = async (guid) => {
    const beeps = []
    let position = 0
    let quiet = 0
    const started = performance.now()
    const seconds = await sendSpeech(await window.api.openMedia(handleOf(guid)), async (samples) => {
      for (let i = 0; i + 160 <= samples.length; i += 160) {
        let peak = 0
        for (let j = i; j < i + 160; j++) peak = Math.max(peak, Math.abs(samples[j]))
        if (peak > 16000) { if (quiet > 100) beeps.push((position + i) / 16000); quiet = 0 } else quiet++
      }
      position += samples.length
    }, { stopped: () => false, onProgress: () => {} })
    return { seconds, beeps, took: (performance.now() - started) / 1000 }
  }
  for (const name of ['marcas.mp3', 'marcas22.mp3', 'marcas.m4a', 'marcas.ogg', 'marcas.flac']) {
    const guid = await add(name)
    if (!guid) continue
    const { seconds, beeps, took } = await listen(guid)
    const worst = Math.max(...beeps.map((b, i) => Math.abs(b - 300 * (i + 1))))
    t.check(`${name}: an hour read with every sound at its time`, Math.abs(seconds - 3600) < 1 && beeps.length === 11 && worst < 0.15, `${seconds.toFixed(2)} s, ${beeps.length} beeps, ${worst.toFixed(3)} s off, in ${took.toFixed(0)} s`)
  }
  for (const name of ['fala.wav', 'fala.mp3']) {
    const guid = await add(name)
    if (!guid) continue
    const got = await listen(guid).catch((e) => ({ seconds: 0, error: e.message }))
    t.check(`${name}: its sound is read`, Math.abs(got.seconds - 120) < 1, got.error ?? `${got.seconds}`)
  }

  // ── From the button to the transcript ───────────────────────────────
  const video = await add('fala.mp4')
  docs.getState().viewDocument(video)
  await t.until(() => !shown('.import-progress').length, 15000)
  const invitation = await t.until(() => button(tr('labiia.transcription.menu')), 10000)
  t.check('a recording without a transcript offers it', !!invitation)
  await shot('transcrever-convite')
  t.press(invitation)
  const dialog = () => shown('.labiia-speech')[0]
  await t.until(() => dialog()?.querySelector('.speech-badge'), 8000)
  t.check('the window opens on that recording, in the program’s language', dialog()?.querySelectorAll('select')[0].value === video && dialog().querySelectorAll('select')[1].value === currentLanguage().slice(0, 2))
  set(dialog().querySelectorAll('select')[1], 'pt')
  await t.sleep(300)
  await shot('transcrever-escolhas')
  const small = shown('.speech-model', dialog()).find((m) => text(m).startsWith(tr('labiia.transcription.size.small')))
  small.querySelector('input').click()
  await t.sleep(200)
  t.check('the installed model asks for no download', !!button(tr('labiia.transcription.transcribe'), dialog()), text(dialog()))
  const started = performance.now()
  t.press(button(tr('labiia.transcription.transcribe'), dialog()))
  t.check('it writes as it reads', !!(await t.until(() => dialog()?.querySelector('.speech-heard'), 180000)), text(dialog()))
  await shot('transcrever-andamento', 100)
  key(dialog(), 'Escape')
  await t.sleep(300)
  t.check('Escape sets it aside, and the program can be used', !dialog() && !!shown('.speech-aside')[0])
  await shot('transcrever-canto', 100)
  await t.until(() => shown('.speech-aside button.primary')[0], 240000)
  t.log(`two minutes read in ${((performance.now() - started) / 1000).toFixed(0)} s`)
  t.press(shown('.speech-aside button')[0])
  await t.until(() => dialog()?.querySelector('.speech-lines'), 5000)
  const rows = () => shown('.speech-lines > div', dialog())
  t.check('the lines are shown with their times', rows().length > 5, String(rows().length))
  t.check('two voices, as asked', shown('.speech-person', dialog()).length === 2)
  await shot('transcrever-conferir')
  document.documentElement.setAttribute('data-theme', 'windows-dark')
  await shot('transcrever-conferir-escuro')
  document.documentElement.setAttribute('data-theme', 'windows')
  t.press(rows()[3].querySelector('button'))
  t.check('clicking a time plays from there', !!(await t.until(() => dialog().querySelector('.speech-lines .is-current'), 5000)))
  set(shown('.speech-person input', dialog())[0], 'Ana')
  await t.sleep(200)
  undo.getState().clearHistory()
  t.press(button(tr('labiia.transcription.use'), dialog()))
  await t.until(() => !dialog(), 5000)
  const content = () => docs.getState().sourceContents[video]
  const lineTimes = () => source(video).formatData.lineTimes
  t.check('the recording has the transcript', content().includes('Ana: ') && Object.keys(lineTimes()).length === content().split('\n').length, content().slice(0, 200))
  t.log(content().slice(0, 600))

  // ── Its speakers become cases ───────────────────────────────────────
  const people = await t.until(() => shown('[aria-labelledby="labiia-speakers-title"]')[0], 5000)
  t.check('the window of who speaks comes next', !!people && text(people).includes('Ana'))
  await shot('transcrever-casos')
  key(people, 'Escape')
  await t.sleep(500)

  // ── Text and video together ─────────────────────────────────────────
  const player = shown('.video-frame video')[0]
  player.muted = true
  const [line, at] = Object.entries(lineTimes())[4]
  player.currentTime = at + 0.3
  const words = content().split('\n')[line]
  t.check('the caption is what is being said', !!(await t.until(() => { const c = text(shown('.speech-caption')[0]); return c && words.startsWith(c.slice(0, 20)) }, 5000)), `${text(shown('.speech-caption')[0])} / ${words}`)
  await player.play()
  const marked = () => document.querySelector('.transcript-coding-area [data-playing="true"]')
  t.check('and its line is marked in the text', !!(await t.until(marked, 5000)))
  t.check('and only that one', document.querySelectorAll('.transcript-coding-area [data-playing="true"]').length === 1)
  await shot('legenda-e-texto', 1500)
  player.currentTime = Object.values(lineTimes()).at(-2) + 0.2
  await t.sleep(2500)
  const box = document.querySelector('.transcript-coding-area').getBoundingClientRect()
  const row = marked()?.getBoundingClientRect()
  t.check('the text follows the recording', !!row && row.top >= box.top - 2 && row.bottom <= box.bottom + 2, JSON.stringify([row, box]))
  await shot('legenda-e-texto-fim')
  player.pause()

  // ── Captions for other programs ─────────────────────────────────────
  let handed = null
  const realClick = HTMLAnchorElement.prototype.click
  const realUrl = URL.createObjectURL
  URL.createObjectURL = (blob) => { handed = { blob }; return realUrl(blob) }
  HTMLAnchorElement.prototype.click = function () { if (this.download) handed.name = this.download; else realClick.call(this) }
  for (const [format, form] of [['srt', /^\ufeff?1\r?\n\d\d:\d\d:\d\d,\d{3} --> \d\d:\d\d:\d\d,\d{3}\r?\n\S/], ['vtt', /^WEBVTT\n\n\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}\n\S/]]) {
    handed = null
    t.press(shown('button[data-export-menu]')[0])
    const item = await t.until(() => shown('[role="menuitem"], .context-menu-item, .ribbon-menu-item').find((e) => text(e) === tr(`labiia.transcription.captions.${format}`)), 3000)
    if (item) t.press(item)
    const file = await t.until(() => handed?.name && handed, 5000)
    // Read as bytes: text() drops the mark that says it is UTF-8.
    const written = file ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.blob.arrayBuffer()) : ''
    const ends = [...written.matchAll(/--> (\d\d):(\d\d):(\d\d)/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3])
    t.check(`captions are exported as ${format}, inside the recording`, form.test(written) && file.name === `fala.${format}` && ends.length > 5 && ends.at(-1) <= 121, `${file?.name}: ${written.slice(0, 120)}`)
  }
  URL.createObjectURL = realUrl
  HTMLAnchorElement.prototype.click = realClick

  t.press(document.querySelector(`button[aria-label="${tr('labiia.transcription.captions.hide')}"]`))
  await t.sleep(300)
  t.check('captions can be hidden', !shown('.speech-caption').length)
  t.press(document.querySelector(`button[aria-label="${tr('labiia.transcription.captions.show')}"]`))

  key(document.body, 'z', { code: 'KeyZ', ctrlKey: true })
  await t.sleep(1000)
  t.check('one Undo takes the transcript back', !content()?.trim() && !Object.keys(lineTimes() ?? {}).length, content()?.slice(0, 80))
  key(document.body, 'z', { code: 'KeyZ', ctrlKey: true, shiftKey: true })
  await t.sleep(1000)
  t.check('and Redo brings it again', !!content()?.includes('Ana: '))
}
