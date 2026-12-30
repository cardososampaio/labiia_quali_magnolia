# Installs, opens, updates and uninstalls the program with the real installer.
#
# Only for a disposable computer (GitHub's): it writes to the user's own
# folders and removes the program. It refuses to run anywhere else.
#
#   pwsh scripts/windows-check/installer-check.ps1 -Installer <setup.exe>
#
# The rules it checks:
#   - R and its packages are installed by the installer's own step;
#   - the installed program opens and stays open;
#   - an update keeps the R packages and the transcription models;
#   - uninstalling without a window keeps both, unless it is told otherwise;
#   - /R=apagar deletes only the packages labiia_quali installed: R, the
#     packages in R's own folders, what a link inside the folder points to,
#     the models and the researcher's files stay;
#   - /MODELOS=apagar deletes the models.
# The questions shown in windows are not exercised here.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This check removes the installed program: it only runs on GitHub.' }

$script:failed = 0
function Check([string]$What, [bool]$Ok) {
    if ($Ok) { Write-Host "ok     $What" } else { Write-Host "FAILED $What"; $script:failed++ }
}
$env:PSModulePath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\Modules;$env:ProgramFiles\WindowsPowerShell\Modules"
function StopProgram {
    Get-Process labiia_quali, labiia-node -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 3
}
function Run([string]$Exe, [string]$Arguments) {
    # Waits only for the installer itself: with /R=..., it opens the program when it finishes.
    $p = Start-Process -FilePath $Exe -ArgumentList $Arguments -PassThru
    $null = $p.Handle
    if (-not $p.WaitForExit(25 * 60 * 1000)) {
        Get-Process | Where-Object MainWindowTitle | ForEach-Object { Write-Host "       open window: $($_.ProcessName): $($_.MainWindowTitle)" }
        $p.Kill($true)
        throw "$Exe $Arguments did not finish"
    }
    Write-Host "       $(Split-Path -Leaf $Exe) $Arguments -> $($p.ExitCode)"
    $p.ExitCode
}
function Installed {
    Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
        Where-Object { $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -eq 'labiia_quali' }
}
function Uninstall([string]$Arguments) {
    $dir = (Installed).InstallLocation.Trim('"')
    # _?= makes the uninstaller run in place, so that waiting for it works. It must come last, unquoted.
    Run (Join-Path $dir 'uninstall.exe') "/S $Arguments _?=$dir" | Out-Null
}

$packages = Join-Path $env:LOCALAPPDATA 'labiia_quali\R\library'
$models = Join-Path $env:APPDATA 'labiia_quali\transcription\models'

Write-Host ("Installer: {0:N1} MB" -f ((Get-Item $Installer).Length / 1MB))

Check 'the installer finishes, with R and the packages' ((Run $Installer '/S /R=install-r') -eq 0)
$app = Installed
Check 'Windows lists the program' ($null -ne $app)
$dir = $app.InstallLocation.Trim('"')
Write-Host "       version $($app.DisplayVersion), in $dir"
$igraph = @(Get-ChildItem $packages -Recurse -Depth 2 -Directory -Filter igraph -ErrorAction SilentlyContinue)
Check 'the R packages are in the folder of labiia_quali' ($igraph.Count -gt 0)
if (-not $igraph) { throw 'Without the packages there is nothing left to check: see the log of the R step.' }
$rscript = @(Get-ChildItem "$env:LOCALAPPDATA\Programs\R", "$env:ProgramFiles\R" -Recurse -Depth 3 -Filter Rscript.exe -ErrorAction SilentlyContinue)
Check 'there is an R on the computer' ($rscript.Count -gt 0)

StopProgram
$program = Start-Process (Join-Path $dir 'labiia_quali.exe') -PassThru
Start-Sleep -Seconds 20
Check 'the installed program opens and stays open' (-not $program.HasExited)
StopProgram

# What must survive: a model, a project, and a folder that a link among the packages points to.
New-Item -ItemType Directory -Force $models, "$env:RUNNER_TEMP\outside" | Out-Null
Set-Content "$models\model.bin" 'model'
Set-Content "$env:RUNNER_TEMP\outside\package.txt" 'a package of another folder'
$project = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'pesquisa.qdpx'
Set-Content $project 'project'
New-Item -ItemType Junction -Path "$packages\link" -Target "$env:RUNNER_TEMP\outside" | Out-Null

Check 'an update finishes' ((Run $Installer '/S /UPDATE') -eq 0)
Check 'an update keeps the R packages' (Test-Path $igraph[0].FullName)
Check 'an update keeps the models' (Test-Path "$models\model.bin")

Uninstall ''
Check 'the program is gone' (-not (Test-Path (Join-Path $dir 'labiia_quali.exe')))
Check 'uninstalling without an answer keeps the R packages' (Test-Path $igraph[0].FullName)
Check 'uninstalling without an answer keeps the models' (Test-Path "$models\model.bin")

Check 'it installs again' ((Run $Installer '/S') -eq 0)
Uninstall '/R=apagar'
Check '/R=apagar deletes the R packages' (-not (Test-Path $packages))
Check '/R=apagar keeps what a link pointed to' (Test-Path "$env:RUNNER_TEMP\outside\package.txt")
Check '/R=apagar keeps R' (Test-Path $rscript[0].FullName)
Check '/R=apagar keeps the models' (Test-Path "$models\model.bin")

Check 'it installs once more' ((Run $Installer '/S') -eq 0)
Uninstall '/MODELOS=apagar'
Check '/MODELOS=apagar deletes the models' (-not (Test-Path $models))
Check 'the project stays' (Test-Path $project)

if ($script:failed) { throw "$script:failed check(s) failed" }
Write-Host 'All checks passed'
