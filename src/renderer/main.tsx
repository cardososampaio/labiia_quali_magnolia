// Must load first: installs window.api for everything below.
import './platform/tauri-api'
import { initLanguage } from './i18n'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './styles/global.css'
import './labiia/labiia-shell.css'
// Keyboard and screen-reader access to the right-click menus.
import './utils/keyboard-access'
import { installErrorLog } from './utils/diagnostics'
import { applyStoredAppearance, installAppearanceListeners } from './utils/apply-theme'
// Initialize undo system (subscriptions activate on import)
import './stores/undo-store'
// labiia_quali: record the history of the codes (labiia/code-history-store.ts).
import { installCodeHistory } from './labiia/code-history-store'
import { installHistoryRecording } from './labiia/history/record' // labiia_quali
import { installMaskWindows } from './labiia/redaction/windows' // labiia_quali
installCodeHistory()
installHistoryRecording() // labiia_quali: documents, attributes and exports in the project's history
installMaskWindows() // labiia_quali: exports of the other windows hide what is marked here

installErrorLog()

// For the screenshot scripts (working_materials/screenshots): the stores,
// so a script can set a scene up directly. Not in a release build.
if (import.meta.env.DEV) {
  void Promise.all([import('./stores/document-store'), import('./stores/query-store'), import('./stores/project-store')]).then(([d, q, p]) => {
    Object.assign(window, { __magnoliaStores: { document: d.useDocumentStore, query: q.useQueryStore, project: p.useProjectStore } })
  })
}

// Prevent the webview from opening dropped files in the window.
// Individual components (e.g. DocumentBrowser) selectively handle drops.
document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

// Apply the user's saved theme before React mounts so the very first
// frame paints in the right colors. Then listen for live theme changes
// pushed from other windows (e.g. Preferences) so the main window keeps
// up too — historically the main window was the only initiator of theme
// changes, so it never had to listen.
void applyStoredAppearance()
installAppearanceListeners()

// data-platform on <html> (the toolbar's traffic-light indent hangs off
// it) is stamped by platform/tauri-api.ts, for every window.

// The first frame is already in the user's language (see i18n/index.ts).
await initLanguage()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
