/**
 * Checking and installing the CRAN packages the lexical analyses need, in
 * labiia_quali's own R library (see r-runtime.ts). Each package is checked
 * on its own, so one missing package never hides the state of the others.
 */
import { app } from 'electron'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'fs'
import { join } from 'path'
import { runRScript, cancelRun } from './r-runner'
import { standardLibraries, type RInstallation } from './r-runtime'

const CRAN = 'https://cloud.r-project.org'
/**
 * CRAN has no compiled packages for Linux, and compiling them needs tools a
 * researcher's computer rarely has. Posit's public mirror of CRAN has them
 * compiled for any Linux with glibc 2.28 or newer; it sends them only to an
 * R that says its version and system (HTTPUserAgent), and the source code
 * to an R too old for them.
 */
const LINUX_BINARIES = 'https://packagemanager.posit.co/cran/__linux__/manylinux_2_28/latest'
const VALID_NAME = /^[A-Za-z][A-Za-z0-9.]*$/

function tempDir(prefix: string): string {
  const base = join(app.getPath('temp'), 'labiia-lexical')
  mkdirSync(base, { recursive: true })
  return mkdtempSync(join(base, prefix))
}

/** R string literal for a path (forward slashes work on every platform). */
function rString(s: string): string {
  return JSON.stringify(s.replace(/\\/g, '/'))
}

function packageVector(packages: string[]): string {
  return `c(${packages.map((p) => JSON.stringify(p)).join(', ')})`
}

export function validPackages(packages: string[]): string[] {
  return [...new Set(packages)].filter((p) => VALID_NAME.test(p))
}

/** Which of the packages can be loaded from the installation's package folders. */
export async function checkPackages(r: RInstallation, packages: string[]): Promise<Record<string, boolean>> {
  const pkgs = validPackages(packages)
  const result: Record<string, boolean> = {}
  if (pkgs.length === 0) return result
  const dir = tempDir('check-')
  try {
    const script = join(dir, 'check.R')
    writeFileSync(script, [
      `for (p in ${packageVector(pkgs)}) cat("@@PKG", p, if (requireNamespace(p, quietly = TRUE)) "1" else "0", "\\n")`
    ].join('\n'), 'utf-8')
    const run = await runRScript(r, `check-${Date.now()}`, { script, cwd: dir, timeoutMs: 120_000 })
    for (const p of pkgs) result[p] = false
    for (const m of run.stdout.matchAll(/@@PKG (\S+) ([01])/g)) result[m[1]] = m[2] === '1'
    return result
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export interface LocatedPackages {
  packages: Record<string, boolean>
  /** The installation with the folders to run with, so an analysis loads what was found. */
  installation: RInstallation
}

/**
 * Which of the packages can be loaded from labiia_quali's folder or, for the
 * ones it lacks, from the folders R itself installs in. When some still cannot,
 * R's folders are tried first: a damaged or old package in labiia_quali's
 * folder would otherwise hide a good one. The order that loads more is used.
 */
export async function locatePackages(r: RInstallation, packages: string[]): Promise<LocatedPackages> {
  const standard = await standardLibraries(r.rscript)
  const ownFirst = { ...r, packageFolders: [r.libDir, ...standard] }
  const first = await checkPackages(ownFirst, packages)
  const count = (found: Record<string, boolean>): number => Object.values(found).filter(Boolean).length
  if (standard.length === 0 || count(first) === Object.keys(first).length) return { packages: first, installation: ownFirst }
  const standardFirst = { ...r, packageFolders: [...standard, r.libDir] }
  const second = await checkPackages(standardFirst, packages)
  return count(second) > count(first)
    ? { packages: second, installation: standardFirst }
    : { packages: first, installation: ownFirst }
}

/** What R says when each of these packages is opened: one "package: message" line for each that does not open. */
export async function packageReasons(r: RInstallation, packages: string[]): Promise<string[]> {
  const pkgs = validPackages(packages)
  if (pkgs.length === 0) return []
  const dir = tempDir('why-')
  try {
    const script = join(dir, 'why.R')
    writeFileSync(script, [
      `for (p in ${packageVector(pkgs)}) tryCatch(loadNamespace(p), error = function(e)`,
      '  writeLines(enc2utf8(paste("@@WHY", paste0(p, ":"), gsub("[[:space:]]+", " ", conditionMessage(e)))), useBytes = TRUE))'
    ].join('\n'), 'utf-8')
    const run = await runRScript(r, `why-${Date.now()}`, { script, cwd: dir, timeoutMs: 120_000 })
    return [...run.stdout.matchAll(/^@@WHY (.+?)\r?$/gm)].map((m) => m[1])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export interface InstallProgress {
  /** Package being installed, or '' when done. */
  current: string
  done: number
  total: number
  line?: string
}

export interface InstallResult {
  ok: boolean
  installed: string[]
  failed: string[]
  cancelled: boolean
  log: string
  /** Why the failed packages failed, in R's own words, a line for each reason; '' when none failed. */
  details: string
}

const INSTALL_RUN_ID = 'install-packages'

/** Where the reasons of the last failed installation stay, for the program's diagnostics. */
const lastFailurePath = (): string => join(app.getPath('userData'), 'lexical-r-install-error.txt')

/** The reasons of the last installation, when it failed; '' otherwise. */
export function lastInstallFailure(): string {
  try { return readFileSync(lastFailurePath(), 'utf-8') } catch { return '' }
}

function keepLastFailure(details: string): void {
  try {
    if (details) writeFileSync(lastFailurePath(), details, 'utf-8')
    else rmSync(lastFailurePath(), { force: true })
  } catch { /* the reasons are still on screen */ }
}

/** Runs the lines so that every warning R gives (a blocked download, a file in use) is also printed whole, on one line. */
function reportingWarnings(lines: string[]): string[] {
  return [
    'withCallingHandlers({',
    ...lines,
    '}, warning = function(w) writeLines(enc2utf8(paste("@@WARN", gsub("[[:space:]]+", " ", conditionMessage(w)))), useBytes = TRUE))'
  ]
}

/** First lines of every install script: the folder to install in and where the packages come from. */
function installSetup(r: RInstallation, repos?: string[]): string[] {
  return [
    `lib <- ${rString(r.libDir)}`,
    'dir.create(lib, recursive = TRUE, showWarnings = FALSE)',
    '.libPaths(c(lib, .libPaths()))',
    `options(repos = c(CRAN = ${JSON.stringify(CRAN)}), timeout = 600)`,
    'type <- if (.Platform$OS.type == "windows" || Sys.info()[["sysname"]] == "Darwin") "binary" else getOption("pkgType")',
    'linux <- Sys.info()[["sysname"]] == "Linux" && R.version[["arch"]] == "x86_64"',
    'if (linux) options(HTTPUserAgent = sprintf("R/%s R (%s)", getRversion(), paste(getRversion(), R.version[["platform"]], R.version[["arch"]], R.version[["os"]])))',
    repos ? `sources <- ${packageVector(repos)}` : `sources <- c(if (linux) ${JSON.stringify(LINUX_BINARIES)}, getOption("repos")[["CRAN"]])`
  ]
}

/**
 * Downloads the packages again with everything they need, replacing what is
 * in labiia_quali's folder. install.packages() alone skips a needed package
 * that is already there, even when it is damaged, blocked halfway or left by
 * another R, and then every package that uses it keeps failing. This runs in
 * an R of its own that loads none of them, because Windows does not let a
 * package in use be replaced. Without internet nothing is touched.
 */
async function repairPackages(
  r: RInstallation,
  packages: string[],
  dir: string,
  onLine: (line: string) => void,
  repos?: string[]
): Promise<{ cancelled: boolean; log: string }> {
  const script = join(dir, 'repair.R')
  writeFileSync(script, [
    ...installSetup(r, repos),
    ...reportingWarnings([
      'from <- sources[[1]]',
      'available <- available.packages(repos = from, type = type)',
      `wanted <- intersect(${packageVector(packages)}, rownames(available))`,
      'if (length(wanted) > 0) {',
      '  needed <- unlist(tools::package_dependencies(wanted, db = available, which = c("Depends", "Imports", "LinkingTo"), recursive = TRUE))',
      '  all <- setdiff(unique(c(wanted, needed)), rownames(installed.packages(priority = "base")))',
      '  install.packages(intersect(all, rownames(available)), lib = lib, repos = from, type = type, dependencies = FALSE)',
      '}'
    ])
  ].join('\n'), 'utf-8')
  const run = await runRScript(r, INSTALL_RUN_ID, {
    script,
    cwd: dir,
    timeoutMs: 60 * 60_000,
    onOutput: (line) => { if (line.trim() && !line.startsWith('@@')) onLine(line.slice(0, 300)) }
  })
  return { cancelled: run.cancelled, log: run.stdout + '\n' + run.stderr }
}

/**
 * Installs the packages from CRAN (Windows and macOS binaries, so no
 * compiler is needed), with the packages they depend on. Takes several
 * minutes on a first install and needs internet. A package that could not be
 * installed is looked for in R's own folders, and then downloaded again with
 * everything it needs (see repairPackages), before it counts as failed.
 * `repos` replaces the addresses the packages come from.
 */
export async function installPackages(
  r: RInstallation,
  packages: string[],
  onProgress: (p: InstallProgress) => void,
  repos?: string[]
): Promise<InstallResult> {
  const pkgs = validPackages(packages)
  const dir = tempDir('install-')
  try {
    const script = join(dir, 'install.R')
    writeFileSync(script, [
      ...installSetup(r, repos),
      ...reportingWarnings([
        `for (p in ${packageVector(pkgs)}) {`,
        '  cat("@@START", p, "\\n"); flush.console()',
        '  for (from in sources) {',
        '    if (requireNamespace(p, quietly = TRUE)) break',
        '    try(install.packages(p, lib = lib, repos = from, type = type, dependencies = c("Depends", "Imports", "LinkingTo")), silent = FALSE)',
        '  }',
        '  cat("@@END", p, if (requireNamespace(p, quietly = TRUE)) "1" else "0", "\\n"); flush.console()',
        '}'
      ])
    ].join('\n'), 'utf-8')
    const installed: string[] = []
    const failed: string[] = []
    let done = 0
    onProgress({ current: pkgs[0] ?? '', done, total: pkgs.length })
    const run = await runRScript(r, INSTALL_RUN_ID, {
      script,
      cwd: dir,
      timeoutMs: 60 * 60_000,
      onOutput: (line) => {
        const start = line.match(/^@@START (\S+)/)
        const end = line.match(/^@@END (\S+) ([01])/)
        if (start) onProgress({ current: start[1], done, total: pkgs.length })
        else if (end) {
          done++
          ;(end[2] === '1' ? installed : failed).push(end[1])
          onProgress({ current: '', done, total: pkgs.length })
        } else if (line.trim() && !line.startsWith('@@')) onProgress({ current: '', done, total: pkgs.length, line: line.slice(0, 300) })
      }
    })
    const unreported = pkgs.filter((p) => !installed.includes(p) && !failed.includes(p))
    const notInstalled = [...failed, ...unreported]
    const elsewhere = notInstalled.length > 0 && !run.cancelled ? (await locatePackages(r, notInstalled)).packages : {}
    let located = r
    let stillMissing = notInstalled.filter((p) => !elsewhere[p])
    let cancelled = run.cancelled
    let log = run.stdout + '\n' + run.stderr
    if (stillMissing.length > 0 && !cancelled && !run.timedOut) {
      const total = stillMissing.length
      onProgress({ current: '', done: 0, total })
      const repair = await repairPackages(r, stillMissing, dir, (line) => onProgress({ current: '', done: 0, total, line }), repos)
      cancelled = repair.cancelled
      log += '\n' + repair.log
      if (!cancelled) {
        const repaired = await locatePackages(r, stillMissing)
        located = repaired.installation
        stillMissing = stillMissing.filter((p) => !repaired.packages[p])
      }
    }
    let details = ''
    if (stillMissing.length > 0 && !cancelled) {
      const warnings = [...log.matchAll(/^@@WARN (.+?)\r?$/gm)].map((m) => m[1])
      details = [...await packageReasons(located, stillMissing), ...new Set(warnings)].join('\n').slice(0, 6000)
    }
    if (!cancelled) keepLastFailure(details)
    return {
      ok: !cancelled && !run.timedOut && stillMissing.length === 0,
      installed: pkgs.filter((p) => !stillMissing.includes(p)),
      failed: stillMissing,
      cancelled,
      log: log.slice(-20_000),
      details
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function cancelInstall(): boolean {
  return cancelRun(INSTALL_RUN_ID)
}
