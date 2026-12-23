# A confiança temporária pertence apenas ao Windows descartável do GitHub.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:ImageOS -notlike 'win*' -or $env:RUNNER_OS -ne 'Windows') { throw 'Exige runner hospedado do GitHub' }
$name = 'Labiia.Quali.Development'
if (Get-AppxPackage -Name $name) { throw 'Identidade de teste já instalada' }
$tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) { throw 'SignTool ausente' }
$copy = Join-Path $env:RUNNER_TEMP 'test.msix'
Copy-Item out/msix/*-dev-*.msix $copy
$cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject 'CN=Labiia Quali Development' -KeyExportPolicy NonExportable -CertStoreLocation Cert:\CurrentUser\My -NotAfter (Get-Date).AddDays(1)
try {
    & $tool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $copy
    if ($LASTEXITCODE) { throw 'Falha na assinatura descartável' }
    $public = Export-Certificate -Cert $cert -FilePath "$copy.cer"
    $trusted = Import-Certificate -FilePath $public.FullName -CertStoreLocation Cert:\LocalMachine\TrustedPeople
    & $tool.FullName verify /pa $copy
    if ($LASTEXITCODE) { throw 'Assinatura inválida' }
    Add-AppxPackage -Path $copy
    $pkg = Get-AppxPackage -Name $name
    if (!$pkg -or $pkg.Status -ne 'Ok') { throw 'Registro ausente ou inválido' }
    Write-Host "Instalado $($pkg.PackageFullName)"
    node scripts/msix/science.mjs $pkg.InstallLocation
    if ($LASTEXITCODE) { throw 'Falha ao iniciar componentes da instalação' }
    $wack = "${env:ProgramFiles(x86)}\Windows Kits\10\App Certification Kit\appcert.exe"
    if (Test-Path $wack) {
        Write-Host 'WACK encontrado. Verificando o pacote registrado.'
        & $wack reset
        & $wack test -packagefullname $pkg.PackageFullName -reportoutputpath "$env:RUNNER_TEMP\wack.xml"
        if ($LASTEXITCODE -or !(Test-Path "$env:RUNNER_TEMP\wack.xml")) { Write-Warning 'Conferir execução do WACK' }
    } else { Write-Warning 'WACK indisponível' }
} finally {
    try {
        Get-AppxPackage -Name $name | Remove-AppxPackage
        if (Get-AppxPackage -Name $name) { throw 'Falha ao remover pacote de desenvolvimento' }
        Write-Host 'Identidade de teste ausente após limpeza'
    } finally {
        if ($trusted) { Remove-Item -LiteralPath $trusted.PSPath }
        Remove-Item -LiteralPath $cert.PSPath -DeleteKey
    }
}
