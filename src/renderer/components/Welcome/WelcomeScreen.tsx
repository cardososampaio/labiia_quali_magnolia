import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { FolderOpen, Plus } from 'lucide-react'
import { WindowControls } from '../Toolbar/WindowControls'
import { WelcomeArt } from './WelcomeArt'
import { WelcomeGuide } from './WelcomeGuide'
import type { CommunityId } from './welcome-network'
import { recentProjectLabel } from '../../labiia/recent-projects' // labiia_quali
import { ExampleProjectHost, openExampleProject } from '../../labiia/example-project/ExampleProjectDialog' // labiia_quali

/** Up and Down go from one project to the next, as in any list of files. */
function moveInList(e: React.KeyboardEvent<HTMLUListElement>): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
  const next = items[items.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)]
  if (!next) return
  e.preventDefault()
  next.focus()
}

export function WelcomeScreen() {
  const { t } = useTranslation()
  const [recentProjects, setRecentProjects] = useState<{ name: string; path: string }[]>([])

  const [pointed, setPointed] = useState<CommunityId | null>(null)

  useEffect(() => {
    const refresh = () => {
      void window.api.getRecentProjects().then((projects) => {
        setRecentProjects(projects ?? [])
      })
    }
    refresh()
    const unsub = window.api.onRecentProjectsChanged(refresh)
    return unsub
  }, [])

  return (
    <div className="welcome">
      <main className="welcome-side">
        {/* labiia_quali: the wordmark is set in text; Magnolia's logo
            belongs to the original project. */}
        <header className="welcome-brand" data-drag-region>
          {/* i18n-ignore: the program's name */}
          <h1>labiia_quali</h1>
          <p>{t('labiia.welcome.tagline')}</p>
        </header>

        <section className="welcome-recent" aria-labelledby="welcome-recent-title">
          <div className="welcome-recent-head">
            <h2 id="welcome-recent-title">{t('welcome.recentProjects')}</h2>
            {recentProjects.length > 0 && (
              <button
                onClick={() => {
                  window.api.sendWelcomeAction('clear-recent')
                  setRecentProjects([])
                }}
                title={t('welcome.clearTitle')}
                className="welcome-quiet"
              >
                {t('welcome.clear')}
              </button>
            )}
          </div>
          {recentProjects.length === 0 ? (
            <p className="welcome-empty">{t('welcome.noRecent')}</p>
          ) : (
            <ul className="welcome-list" onKeyDown={moveInList}>
              {recentProjects.map((proj) => {
                const label = recentProjectLabel(proj.path, proj.name)
                return (
                  <li key={proj.path}>
                    {/* labiia_quali: the full path on hover */}
                    <button title={proj.path} onClick={() => window.api.sendWelcomeAction('open-recent:' + proj.path)}>
                      <span className="welcome-name">{label.name}</span>
                      {/* labiia_quali: a long folder is cut at its start, keeping the folders nearest the project. */}
                      <span className="welcome-folder"><bdi>{label.folder}</bdi></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* labiia_quali: a whole project to look at, for who starts with an empty screen. */}
        <button className="welcome-example" onClick={openExampleProject}>
          {t('labiia.example.open')}
        </button>

        {/* Quit stays away from the other two, and plain, so it isn't clicked by mistake. */}
        <div className="welcome-actions">
          <button className="welcome-quiet" onClick={() => window.api.sendWelcomeAction('quit')}>
            {t('welcome.quit')}
          </button>
          <button className="secondary" onClick={() => window.api.sendWelcomeAction('open-project')}>
            <FolderOpen size={16} aria-hidden="true" />
            {t('welcome.open')}
          </button>
          <button className="primary" onClick={() => window.api.sendWelcomeAction('new-project')}>
            <Plus size={16} aria-hidden="true" />
            {t('welcome.new')}
          </button>
        </div>

        {/* labiia_quali: this program's author, through a welcome action, which
            opens the default browser. The credit to the original Magnolia, with
            its licence, is in Licence & Attributions (LicenceDialog). */}
        <footer className="welcome-credits">
          <span>
            {t('labiia.welcome.developedBy')}{' '}
            <a
              href="https://www.linkedin.com/in/rafael-cardoso-sampaio-4a8b3822/"
              onClick={(e) => { e.preventDefault(); window.api.sendWelcomeAction('author') }}
            >
              {/* i18n-ignore: a person's name */}
              Rafael Sampaio
            </a>
            {/* i18n-ignore: a university's acronym */}
            {' '}(UFPE)
          </span>
          <span>{t('labiia.welcome.programmedWithClaude')}</span>
        </footer>
      </main>

      <div className="welcome-stage">
        <WelcomeArt pointed={pointed} />
        <WelcomeGuide onPoint={setPointed} />
        <div className="welcome-version">v{__APP_VERSION__}</div>
      </div>

      {/* The window has no title bar of its own on Windows and Linux: it is
          dragged by this strip (platform/tauri-api.ts), which carries the
          window's buttons. On a Mac the system draws them at the left. It comes
          last so that Tab starts at the projects. */}
      <div className="welcome-titlebar" data-drag-region>
        <WindowControls />
      </div>

      <ExampleProjectHost />
    </div>
  )
}
