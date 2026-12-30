/**
 * R status for the lexical analyses.
 *
 * RStatusPanel sits in a test's tab: it says whether R was found and which
 * of the test's packages are missing, and offers to install them (with the
 * user's confirmation, since it downloads from CRAN). RSettingsPanel is the
 * "R" page of Preferences: where R is, choosing another Rscript, and the
 * packages of every lexical test.
 */
import { useEffect, useMemo } from 'react'
import { Icon, faExclamationTriangle, faCheck, faCircleInfo } from '../Icon'
import { t } from '../../i18n'
import { useLexicalRStore } from './lexical-r-store'
import { LEXICAL_TESTS } from './lexical-catalog'
import { requestPreferencesCategory } from '../Preferences/PreferencesWindow'
import { useDocumentStore } from '../../stores/document-store'
import { PREFERENCES_TAB_ID } from '../../utils/tab-ids'
import { isLinux, isMac } from '../../utils/platform'
import { DiagnosticsButton } from '../../labiia/Diagnostics'

// On a Mac, CRAN's page with the installer for Apple chips; on Linux, the
// one that says how each distribution installs R.
const R_DOWNLOAD_URL = isMac ? 'https://cloud.r-project.org/bin/macosx/' : isLinux ? 'https://cloud.r-project.org/bin/linux/' : 'https://cran.r-project.org/'
const downloadRLabel = (): string => t(isMac ? 'labiia.lexical.downloadRMac' : isLinux ? 'labiia.lexical.downloadRLinux' : 'labiia.lexical.downloadR')

/** Problems R itself has; anything else means the helper that looks for R did not answer. */
const R_PROBLEMS = new Set(['not-found', 'not-runnable', 'too-old'])

function problemText(problem?: string): string {
  if (problem === 'not-runnable') return t('labiia.lexical.theRscriptChosenInPreferences')
  if (problem === 'too-old') return t('labiia.lexical.thisRIsTooOld')
  if (problem && !R_PROBLEMS.has(problem)) return t('labiia.diagnostics.helperDidNotStart', { error: problem })
  return t('labiia.lexical.rWasNotFoundOn')
}

function useRPackages(packages: string[]) {
  const { status, checking, packages: known, refresh, checkPackages } = useLexicalRStore()
  const key = packages.join(',')
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    if (status?.found && packages.some((p) => known[p] === undefined)) void checkPackages(packages)
    // Re-check when R changes or new packages are asked about, not on every
    // answer (that would ask again for the packages just checked).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, key])
  const missing = packages.filter((p) => known[p] === false)
  const pending = status?.found === true && packages.some((p) => known[p] === undefined)
  return { status, checking, missing, pending }
}

function InstallButton({ missing }: { missing: string[] }) {
  const { install, installPackages, cancelInstall } = useLexicalRStore()
  if (install.running) {
    const p = install.progress
    const pct = p && p.total > 0 ? Math.round((p.done / p.total) * 100) : 0
    return (
      <div className="lex-install">
        <div className="lex-progress"><div className="lex-progress-bar" style={{ width: `${pct}%` }} /></div>
        <div className="lex-install-line">
          {p?.current ? t('labiia.lexical.installing', { name: p.current }) : t('labiia.lexical.installingRPackages')}
          {p ? ` (${p.done}/${p.total})` : ''}
        </div>
        <button className="secondary lex-small-btn" onClick={cancelInstall}>{t('labiia.lexical.cancel')}</button>
      </div>
    )
  }
  return (
    <button
      className="lex-small-btn"
      onClick={async () => {
        const ok = await window.api.askConfirm(t(
          'labiia.lexical.labiiaQualiWillDownloadAnd',
          { list: missing.join(', ') }
        ))
        if (ok) void installPackages(missing)
      }}
    >
      {t('labiia.lexical.installMissingPackages')}
    </button>
  )
}

function InstallOutcome() {
  const install = useLexicalRStore((s) => s.install)
  if (install.running) return null
  if (install.error === 'busy') return <div className="lex-note">{t('labiia.lexical.anotherInstallationIsAlreadyRunning')}</div>
  if (install.error) return <div className="lex-note lex-note-error">{t('labiia.lexical.theInstallationCouldNotStart', { error: install.error })}</div>
  if (!install.result) return null
  if (install.result.cancelled) return <div className="lex-note">{t('labiia.lexical.installationCancelled')}</div>
  if (install.result.failed.length > 0) {
    return (
      <div className="lex-note lex-note-error">
        {t('labiia.lexical.thesePackagesCouldNotBe', { list: install.result.failed.join(', ') })}
        {install.result.details && (
          <details className="lex-details">
            <summary>{t('labiia.lexical.detailsFromR')}</summary>
            <pre>{install.result.details}</pre>
          </details>
        )}
      </div>
    )
  }
  return null
}

export function RStatusPanel({ packages }: { packages: string[] }) {
  const { status, checking, missing, pending } = useRPackages(packages)

  const openRPreferences = (): void => {
    requestPreferencesCategory('r')
    useDocumentStore.getState().openToolTab(PREFERENCES_TAB_ID)
  }

  let body: JSX.Element
  if (!status || checking) {
    body = <span className="lex-muted">{t('labiia.lexical.lookingForR')}</span>
  } else if (!status.found) {
    body = (
      <>
        <div className="lex-r-line lex-r-bad">
          <Icon icon={faExclamationTriangle} style={{ fontSize: 13 }} />
          <span>{problemText(status.problem)}</span>
        </div>
        <div className="lex-r-actions">
          <button className="secondary lex-small-btn" onClick={() => window.open(R_DOWNLOAD_URL)}>{downloadRLabel()}</button>
          <button className="secondary lex-small-btn" onClick={() => void useLexicalRStore.getState().refresh(true)}>{t('labiia.lexical.lookAgain')}</button>
          <button className="secondary lex-small-btn" onClick={openRPreferences}>{t('labiia.lexical.chooseWhereRIs')}</button>
          <DiagnosticsButton />
        </div>
      </>
    )
  } else if (pending) {
    body = <span className="lex-muted">{t('labiia.lexical.checkingRPackages')}</span>
  } else if (missing.length > 0) {
    body = (
      <>
        <div className="lex-r-line lex-r-bad">
          <Icon icon={faExclamationTriangle} style={{ fontSize: 13 }} />
          <span>{t('labiia.lexical.thisTestNeedsAnR', { count: missing.length, ...{ list: missing.join(', ') } })}</span>
        </div>
        <InstallButton missing={missing} />
        <InstallOutcome />
        {/* After installing a package in R itself, the person has it recognised here. */}
        <div className="lex-r-actions">
          <button className="secondary lex-small-btn" onClick={() => void useLexicalRStore.getState().refresh(true)}>{t('labiia.lexical.lookAgain')}</button>
        </div>
      </>
    )
  } else {
    body = (
      <div className="lex-r-line lex-r-ok">
        <Icon icon={faCheck} style={{ fontSize: 13 }} />
        <span>{t('labiia.lexical.rAndThePackagesThis', { version: status.installation?.version ?? '' })}</span>
      </div>
    )
  }

  return <div className="analysis-section lex-section lex-r-panel">{body}</div>
}

export function RSettingsPanel() {
  const { status, checking, packages: known, refresh, setPath, checkPackages } = useLexicalRStore()
  const allPackages = useMemo(() => [...new Set(LEXICAL_TESTS.flatMap((d) => d.rPackages))].sort(), [])
  useEffect(() => { void refresh() }, [refresh])
  // Check the packages again whenever R is found or changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (status?.found) void checkPackages(allPackages) }, [status])

  const missing = allPackages.filter((p) => known[p] === false)
  const installation = status?.installation

  const choose = async (): Promise<void> => {
    const picked = await window.api.lexical.pickRPath()
    if (picked) await setPath(picked)
  }

  return (
    <div className="lex-r-settings">
      <h3>{t('labiia.lexical.rForTheLexicalAnalyses')}</h3>
      <p className="lex-muted">
        {t('labiia.lexical.wordCloudDescendingHierarchicalClassification')}
      </p>

      <div className="lex-r-row">
        <span className="lex-label">{t('labiia.lexical.rInUse')}</span>
        {checking || !status
          ? <span className="lex-muted">{t('labiia.lexical.lookingForR')}</span>
          : installation && status.found
            ? <span>R {installation.version} — <code>{installation.rscript}</code></span>
            : <span className="lex-r-bad">{problemText(status.problem)}</span>}
      </div>
      <div className="lex-r-row">
        <span className="lex-label">{t('labiia.lexical.location')}</span>
        <span>{status?.configuredPath ? t('labiia.lexical.chosenByYou') : t('labiia.lexical.foundAutomatically')}</span>
        <div className="lex-r-actions">
          <button className="secondary lex-small-btn" onClick={() => void choose()}>{t('labiia.lexical.chooseRscript')}</button>
          {status?.configuredPath && (
            <button className="secondary lex-small-btn" onClick={() => void setPath('')}>{t('labiia.lexical.findAutomatically')}</button>
          )}
          <button className="secondary lex-small-btn" onClick={() => void refresh(true)}>{t('labiia.lexical.lookAgain')}</button>
        </div>
      </div>
      {installation && (
        <div className="lex-r-row">
          <span className="lex-label">{t('labiia.lexical.packageFolder')}</span>
          <code className="lex-path">{installation.libDir}</code>
        </div>
      )}

      {status?.found && (
        <>
          <h4>{t('labiia.lexical.packages')}</h4>
          <div className="lex-pkg-grid">
            {allPackages.map((p) => (
              <span key={p} className={`lex-pkg ${known[p] === true ? 'ok' : known[p] === false ? 'missing' : ''}`}>
                <Icon icon={known[p] === true ? faCheck : known[p] === false ? faExclamationTriangle : faCircleInfo} style={{ fontSize: 11 }} />
                {p}
              </span>
            ))}
          </div>
          {missing.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <InstallButton missing={missing} />
              <InstallOutcome />
            </div>
          )}
        </>
      )}
      {!status?.found && !checking && (
        <div className="lex-r-actions" style={{ marginTop: 10 }}>
          <button className="lex-small-btn" onClick={() => window.open(R_DOWNLOAD_URL)}>{downloadRLabel()}</button>
          <DiagnosticsButton />
        </div>
      )}
    </div>
  )
}
