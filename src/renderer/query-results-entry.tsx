// Must load first: installs window.api for everything below.
import './platform/tauri-api'
import { initLanguage } from './i18n'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryResultsWindow } from './components/QueryResultViewer/QueryResultsWindow'
import './styles/global.css'
import './labiia/labiia-shell.css'
// Keyboard and screen-reader access to the right-click menus.
import './utils/keyboard-access'
import { installMaskWindows } from './labiia/redaction/windows' // labiia_quali
import { applyStoredAppearance, installAppearanceListeners } from './utils/apply-theme'

document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

installMaskWindows() // labiia_quali: exports made here hide what the main window says is marked
void applyStoredAppearance()
installAppearanceListeners()

// The first frame is already in the user's language (see i18n/index.ts).
await initLanguage()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryResultsWindow />
  </React.StrictMode>
)
