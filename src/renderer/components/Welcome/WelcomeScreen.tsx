import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
// ES imports so Vite bundles and hashes the assets — plain `url(./assets/…)`
// strings only resolve in dev; production builds drop them.
// Welcome background lives in graphic_files/ alongside the icon sources so
// all app artwork is in one place. Replace that one file (1440×1040 ideal)
// to change the welcome image.
import { WelcomeArt } from './WelcomeArt'
import { recentProjectLabel } from '../../labiia/recent-projects' // labiia_quali
import { ExampleProjectHost, openExampleProject } from '../../labiia/example-project/ExampleProjectDialog' // labiia_quali
import { keyActivate } from '../../utils/key-activate'

export function WelcomeScreen() {
  const { t } = useTranslation()
  const [recentProjects, setRecentProjects] = useState<{ name: string; path: string }[]>([])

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
    // The window has no title bar on Windows and Linux: drag it by any part
    // that isn't a control (platform/tauri-api.ts). A fixed size, so a
    // double-click doesn't maximise it.
    <div data-drag-region="move-only" style={{
      position: 'relative',
      height: '100vh',
      width: '100vw',
      display: 'grid',
      gridTemplateColumns: '1fr 1fr',
      fontFamily: 'var(--font-family)',
      color: 'var(--text-primary)',
      userSelect: 'none'
    }}>
      <div style={{
        background: 'var(--bg-panel)',
        // No bottom padding: the sponsor link's flex:1 region extends to the
        // true window bottom so it centres between the buttons and that edge.
        padding: '40px 48px 0',
        borderInlineEnd: '1px solid var(--border-color)',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto'
      }}>
        {/* Top spacer — pairs with the equal-weight spacer holding the sponsor
            link below. The two keep the wordmark / projects / buttons stack
            vertically centred, while the sponsor link sits centred in the gap
            between the buttons and the bottom of the window. */}
        <div style={{ flex: 1 }} />
        {/* Wordmark — same mask-recolour pattern the toolbar uses. The
            welcome screen and PDF exports share the full-product
            wordmark (magnoliaqda.svg); the in-app toolbar uses the
            shorter magnolia.svg variant. Both take their colour from
            --text-secondary so the brand reads consistently across
            surfaces. */}
        {/* labiia_quali: the wordmark is set in text; Magnolia's logo
            belongs to the original project. */}
        <div style={{ textAlign: 'center', marginBottom: 28, color: 'var(--text-secondary)' }}>
          {/* i18n-ignore: the program's name */}
          <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: '-0.5px', lineHeight: 1.1 }}>labiia_quali</div>
          <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '1.4px', textTransform: 'uppercase', marginTop: 4 }}>
            {t('labiia.welcome.tagline')}
          </div>
        </div>

        <div style={{ marginBottom: 20 }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8
          }}>
            <div style={{
              fontSize: 'var(--font-size-sm)',
              fontWeight: 600,
              color: 'var(--text-secondary)'
            }}>
              {t('welcome.recentProjects')}
            </div>
            {recentProjects.length > 0 && (
              <button
                onClick={() => {
                  window.api.sendWelcomeAction('clear-recent')
                  setRecentProjects([])
                }}
                title={t('welcome.clearTitle')}
                className="secondary"
                style={{
                  fontSize: 11,
                  padding: '2px 8px'
                }}
              >
                {t('welcome.clear')}
              </button>
            )}
          </div>
          <div data-no-drag style={{
            maxHeight: 200,
            overflowY: 'auto',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-color)',
            background: 'var(--bg-primary)'
          }}>
            {recentProjects.length === 0 ? (
              <div style={{
                padding: '16px 12px',
                fontSize: 'var(--font-size-sm)',
                color: 'var(--text-muted)',
                textAlign: 'center',
                fontStyle: 'italic'
              }}>
                {t('welcome.noRecent')}
              </div>
            ) : (
              recentProjects.map((proj, i) => (
                <div {...keyActivate({})}
                  key={proj.path}
                  title={proj.path} // labiia_quali: the full path on hover
                  onClick={() => window.api.sendWelcomeAction('open-recent:' + proj.path)}
                  style={{
                    padding: '8px 12px',
                    cursor: 'pointer',
                    borderBottom: i < recentProjects.length - 1 ? '1px solid var(--border-color)' : undefined,
                    transition: 'background 0.1s'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <div style={{ fontSize: 'var(--font-size-base)', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {/* labiia_quali: the project's name, then its folder (labiia/recent-projects.ts). */}
                    {recentProjectLabel(proj.path, proj.name).name}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 2, direction: 'rtl', textAlign: 'left' }}>
                    {/* labiia_quali: a long folder is cut at its start, keeping the folders nearest the project. */}
                    <bdi>{recentProjectLabel(proj.path, proj.name).folder}</bdi>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="secondary"
            onClick={() => window.api.sendWelcomeAction('quit')}
            style={{ flex: 1, padding: '7px 12px', fontSize: 12, fontWeight: 600 }}
          >
            {t('welcome.quit')}
          </button>
          <button
            className="secondary"
            onClick={() => window.api.sendWelcomeAction('open-project')}
            style={{ flex: 1, padding: '7px 12px', fontSize: 12, fontWeight: 600 }}
          >
            {t('welcome.open')}
          </button>
          <button
            onClick={() => window.api.sendWelcomeAction('new-project')}
            style={{ flex: 1, padding: '7px 12px', fontSize: 12, fontWeight: 600 }}
          >
            {t('welcome.new')}
          </button>
        </div>
        {/* labiia_quali: a whole project to look at, for who starts with an empty screen. */}
        <button className="secondary" onClick={openExampleProject} style={{ marginTop: 8, padding: '7px 12px', fontSize: 12, fontWeight: 600 }}>
          {t('labiia.example.open')}
        </button>
        <ExampleProjectHost />

        {/* labiia_quali: credit to the original Magnolia, linking to its GitHub
            repository. Centred in the gap between the buttons and the bottom of
            the window via this flex:1 region (paired with the top spacer).
            Routed through a welcome action so it opens in the default browser
            (the welcome window has no setWindowOpenHandler). */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <span
            data-no-drag
            role="button"
            tabIndex={0}
            onClick={() => window.api.sendWelcomeAction('magnolia-github')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') window.api.sendWelcomeAction('magnolia-github') }}
            style={{
              fontSize: 11.5,
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--accent)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
          >
            {t('labiia.welcome.basedOnMagnolia')}
          </span>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', textAlign: 'center' }}>
            {t('labiia.welcome.developedBy')}{' '}
            <a
              href="https://www.linkedin.com/in/rafael-cardoso-sampaio-4a8b3822/"
              onClick={(e) => { e.preventDefault(); window.api.sendWelcomeAction('author') }}
              style={{ color: 'var(--accent)', textDecoration: 'underline', cursor: 'pointer' }}
            >
              {/* i18n-ignore: a person's name */}
              Rafael Sampaio
            </a>
            {/* i18n-ignore: a university's acronym */}
            {' '}(UFPE)
          </span>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', textAlign: 'center' }}>
            {t('labiia.welcome.programmedWithClaude')}
          </span>
        </div>
      </div>
      <WelcomeArt />

      {/* App version — bottom-right corner, over the welcome artwork.
          White with a soft shadow so it stays legible on any image. */}
      <div style={{
        position: 'absolute',
        bottom: 10,
        insetInlineEnd: 14,
        fontSize: 11,
        fontWeight: 500,
        color: 'var(--text-muted)',
        letterSpacing: 0.2,
        pointerEvents: 'none'
      }}>
        v{__APP_VERSION__}
      </div>
    </div>
  )
}
