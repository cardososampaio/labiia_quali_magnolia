import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'fs'
import { execFileSync } from 'child_process'
import { join, delimiter } from 'path'
import { tmpdir } from 'os'

// People also install packages in R itself, and R puts them in its own
// folders. A package that is there must count as present, or the program
// would ask for something the person already has. labiia_quali's folder comes
// first, and nothing is ever written in R's folders.
// These tests run R itself and are skipped on computers without R.

const base = mkdtempSync(join(tmpdir(), 'lexical-r-libs ação-'))
vi.mock('electron', () => ({
  app: { getPath: (name: string) => (name === 'temp' ? tmpdir() : base) }
}))

const { resolveR, rEnvironment, standardLibraries } = await import('../../src/helper/lexical/r-runtime')
const { runRScript } = await import('../../src/helper/lexical/r-runner')
const { checkPackages, locatePackages, installPackages, lastInstallFailure, packageReasons } = await import('../../src/helper/lexical/r-packages')

const status = await resolveR(true)
const withR = status.found ? it : it.skip
const personal = join(base, 'pessoal')
const cran = join(base, 'cran')
const built = join(base, 'pronto')
const savedUser = process.env.R_LIBS_USER

/** labiia_quali's folder for one test, with the given packages copied in. */
function own(name: string, packages: string[] = []): string {
  const dir = join(base, name)
  mkdirSync(dir, { recursive: true })
  for (const p of packages) cpSync(join(built, p), join(dir, p), { recursive: true })
  return dir
}
const using = (libDir: string) => ({ ...status.installation!, libDir })

beforeAll(() => {
  mkdirSync(personal, { recursive: true })
  mkdirSync(built, { recursive: true })
  if (!status.found) return
  // labiiaAux is needed by labiiaTeste, as igraph needs rlang.
  for (const [name, imports] of [['labiiaAux', ''], ['labiiaTeste', 'Imports: labiiaAux\n']]) {
    const src = join(base, 'src', name)
    mkdirSync(join(src, 'R'), { recursive: true })
    writeFileSync(join(src, 'DESCRIPTION'), `Package: ${name}\nVersion: 1.0\nTitle: Test\nDescription: Test.\nLicense: GPL-3\n${imports}`)
    writeFileSync(join(src, 'NAMESPACE'), imports ? 'import(labiiaAux)\nexport(f)\n' : 'export(g)\n')
    writeFileSync(join(src, 'R', 'x.R'), imports ? 'f <- function() 1\n' : 'g <- function() 1\n')
    const script = join(base, `${name}.R`)
    writeFileSync(script, `install.packages(${JSON.stringify(src.replace(/\\/g, '/'))}, lib = ${JSON.stringify(built.replace(/\\/g, '/'))}, repos = NULL, type = "source")`, 'utf-8')
    execFileSync(status.installation!.rscript, ['--vanilla', script], { env: { ...process.env, R_LIBS_USER: built }, stdio: 'pipe' })
  }
  for (const p of ['labiiaAux', 'labiiaTeste']) cpSync(join(built, p), join(personal, p), { recursive: true })
  // A small CRAN on disk with the same two packages, compiled where the program asks for compiled ones.
  const publish = join(base, 'publica.R')
  writeFileSync(publish, [
    `cran <- ${JSON.stringify(cran.replace(/\\/g, '/'))}`,
    'windows <- .Platform$OS.type == "windows"',
    'binary <- windows || Sys.info()[["sysname"]] == "Darwin"',
    'to <- contrib.url(cran, if (binary) "binary" else "source")',
    'dir.create(to, recursive = TRUE)',
    'to <- normalizePath(to, "/")',
    // A compiled package is the installed folder in an archive; Windows' own tar writes zips.
    'setwd(file.path(dirname(cran), if (binary) "pronto" else "src"))',
    'for (p in c("labiiaAux", "labiiaTeste")) {',
    '  if (windows) system2(file.path(Sys.getenv("SystemRoot"), "System32", "tar.exe"), c("-a", "-cf", paste0(p, "_1.0.zip"), p))',
    '  else if (binary) tar(paste0(p, "_1.0.tgz"), p, compression = "gzip")',
    '  else system2(file.path(R.home("bin"), "R"), c("CMD", "build", p))',
    '}',
    'files <- list.files(pattern = "_1[.]0[.]")',
    'stopifnot(length(files) == 2, file.copy(files, to)); unlink(files); setwd(to)',
    'tools::write_PACKAGES(".", type = if (windows) "win.binary" else if (binary) "mac.binary" else "source")'
  ].join('\n'), 'utf-8')
  execFileSync(status.installation!.rscript, ['--vanilla', publish], { env: { ...process.env, R_LIBS_USER: built }, stdio: 'pipe' })
  process.env.R_LIBS_USER = personal
}, 180_000)

afterAll(() => {
  if (savedUser === undefined) delete process.env.R_LIBS_USER
  else process.env.R_LIBS_USER = savedUser
  rmSync(base, { recursive: true, force: true })
})

describe('packages in R\'s standard folders', () => {
  it('gives R every folder in order, the first one also to the scripts', () => {
    const env = rEnvironment(['X:/own', 'X:/personal'])
    expect(env.R_LIBS_USER).toBe(['X:/own', 'X:/personal'].join(delimiter))
    expect(env.LABIIA_R_LIBS).toBe('X:/own')
  })

  withR('asks R itself which folders it installs in, leaving out the packages R comes with', async () => {
    const libs = await standardLibraries(status.installation!.rscript)
    expect(libs.some((l) => l.endsWith('pessoal'))).toBe(true)
    expect(libs.every((l) => !/R-\d+\.\d+\.\d+[\\/]library$/.test(l))).toBe(true)
  }, 60_000)

  withR('finds a package installed in R by the person, and the analysis can load it', async () => {
    const located = await locatePackages(using(own('vazia')), ['labiiaTeste', 'naoExiste123'])
    expect(located.packages).toEqual({ labiiaTeste: true, naoExiste123: false })
    const script = join(base, 'usa.R')
    // The first lines are the ones every analysis script starts with.
    writeFileSync(script, 'lib <- Sys.getenv("LABIIA_R_LIBS")\nif (nzchar(lib)) .libPaths(c(lib, .libPaths()))\nlibrary(labiiaTeste)\ncat("valor", f())\n', 'utf-8')
    const run = await runRScript(located.installation, 'usa', { script, cwd: base, timeoutMs: 60_000 })
    expect(run.stdout).toContain('valor 1')
  }, 60_000)

  withR('uses R\'s folders when a damaged package in labiia_quali\'s own folder hides a good one', async () => {
    const lib = own('danificada', ['labiiaAux', 'labiiaTeste'])
    rmSync(join(lib, 'labiiaAux', 'R'), { recursive: true })
    const r = using(lib)
    expect((await checkPackages({ ...r, packageFolders: [lib] }, ['labiiaTeste'])).labiiaTeste).toBe(false)
    // The reason is R's own, and names the package that was asked for.
    expect((await packageReasons({ ...r, packageFolders: [lib] }, ['labiiaTeste']))[0]).toMatch(/^labiiaTeste: .+/)
    const located = await locatePackages(r, ['labiiaTeste'])
    expect(located.packages.labiiaTeste).toBe(true)
    expect(located.installation.packageFolders?.at(-1)).toBe(lib)
  }, 60_000)

  withR('prefers labiia_quali\'s own folder when both have the package', async () => {
    const lib = own('propria', ['labiiaAux', 'labiiaTeste'])
    const located = await locatePackages(using(lib), ['labiiaTeste'])
    expect(located.packages.labiiaTeste).toBe(true)
    expect(located.installation.packageFolders?.[0]).toBe(lib)
  }, 60_000)

  withR('prefers its own folder to packages of an older R that R_LIBS still points to', async () => {
    const lib = own('atual', ['labiiaAux', 'labiiaTeste'])
    const old = own('antiga', ['labiiaAux', 'labiiaTeste'])
    rmSync(join(old, 'labiiaAux', 'R'), { recursive: true })
    const saved = process.env.R_LIBS
    process.env.R_LIBS = old
    try {
      expect((await locatePackages(using(lib), ['labiiaTeste'])).packages.labiiaTeste).toBe(true)
    } finally {
      if (saved === undefined) delete process.env.R_LIBS
      else process.env.R_LIBS = saved
    }
  }, 60_000)

  withR('counts a package that could not be downloaded as present when R already has it', async () => {
    const proxy = { http_proxy: process.env.http_proxy, https_proxy: process.env.https_proxy }
    process.env.http_proxy = process.env.https_proxy = 'http://127.0.0.1:9'
    try {
      const res = await installPackages(using(own('semrede')), ['labiiaTeste', 'naoExiste123'], () => {})
      expect(res.installed).toEqual(['labiiaTeste'])
      expect(res.failed).toEqual(['naoExiste123'])
      expect(res.ok).toBe(false)
      // The person sees why: what R says of the package, and the download that was refused.
      expect(res.details).toMatch(/^naoExiste123: /)
      expect(res.details).toMatch(/https?:\/\//)
      expect(res.details).not.toContain('labiiaTeste:')
      expect(lastInstallFailure()).toBe(res.details)
    } finally {
      for (const [k, v] of Object.entries(proxy)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  }, 60_000)

  withR('downloads again a damaged package that another one needs, which R alone leaves as it is', async () => {
    const lib = own('reparo', ['labiiaAux', 'labiiaTeste'])
    rmSync(join(lib, 'labiiaAux', 'R'), { recursive: true })
    process.env.R_LIBS_USER = join(base, 'nenhuma')
    try {
      const url = 'file:///' + cran.replace(/\\/g, '/').replace(/^\//, '')
      const res = await installPackages(using(lib), ['labiiaTeste', 'naoExiste123'], () => {}, [url])
      expect(res.installed).toEqual(['labiiaTeste'])
      expect(res.failed).toEqual(['naoExiste123'])
      expect((await checkPackages({ ...using(lib), packageFolders: [lib] }, ['labiiaTeste'])).labiiaTeste).toBe(true)
    } finally {
      process.env.R_LIBS_USER = personal
    }
  }, 120_000)
})
