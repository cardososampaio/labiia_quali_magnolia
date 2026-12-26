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
$inspect = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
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
    # O diagnóstico pede o Node na janela do projeto. A tela de boas-vindas pode ficar sem ele.
    $project = Join-Path $env:LABIIA_DATA_DIR 'sample.qdpx'
    $xml = Join-Path $env:LABIIA_DATA_DIR 'project.qde'
    '<Project xmlns="urn:QDA-XML:project:1.0" name="Sample"><CodeBook><Codes/></CodeBook><Sources/></Project>' | Set-Content $xml -Encoding UTF8
    Compress-Archive -LiteralPath $xml -DestinationPath "$project.zip"
    Rename-Item -LiteralPath "$project.zip" -NewName 'sample.qdpx'
    $app = Start-Process -FilePath (Join-Path $pkg.InstallLocation 'labiia_quali.exe') -ArgumentList ('"' + $project + '"') -WorkingDirectory $env:LABIIA_DATA_DIR -PassThru
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 1
        $app.Refresh()
        if ($app.HasExited) { throw 'Aplicativo instalado encerrou durante a abertura' }
        $helper = Get-CimInstance Win32_Process -Filter "Name='labiia-node.exe' AND ParentProcessId=$($app.Id)"
        if ($helper -and $app.MainWindowHandle -ne 0) { break }
    }
    Write-Host "Janela: $($app.MainWindowTitle) $($app.MainWindowHandle)"
    if (!$helper -or $app.MainWindowHandle -eq 0) {
        Get-CimInstance Win32_Process -Filter "ParentProcessId=$($app.Id)" | Select-Object Name, ProcessId | Format-Table
        Get-ChildItem $env:LABIIA_DATA_DIR -Recurse -File | Select-Object Name, Length | Format-Table
        Get-Content "$env:LABIIA_DATA_DIR/logs/helper.log" -Tail 12 -ErrorAction SilentlyContinue
        throw 'Não foi possível confirmar a janela e o Node iniciado pelo aplicativo instalado'
    }
    Write-Host "Janela instalada e auxiliar detectados: $($app.Id) -> $($helper.ProcessId)"
    # O mesmo pacote visto de fora, pelos aplicativos de IA.
    # Com os processos da janela: enquanto um deles existir, o WebView2 não
    # aceita abrir a mesma pasta de dados com outras opções.
    $ErrorActionPreference = 'Continue'
    taskkill /PID $app.Id /T /F | Out-Null
    $ErrorActionPreference = 'Stop'
    for ($i = 0; $i -lt 30; $i++) {
        $left = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*labiia*' -or $_.CommandLine -like '*magnolia*' }
        if (!$left) { break }
        Start-Sleep -Seconds 1
    }
    Write-Host "Processos da janela ainda abertos: $(@($left).Count)"
    # O WebView2 do aplicativo empacotado não recebe a opção por variável de
    # ambiente. A regra do computador vale para ele e sai na limpeza.
    New-Item -Path $inspect -Force | Out-Null
    New-ItemProperty -Path $inspect -Name 'labiia_quali.exe' -Value '--remote-debugging-port=9341' -Force | Out-Null
    node scripts/msix/outside.mjs $pkg.InstallLocation $project
    if ($LASTEXITCODE) { throw 'Os aplicativos de IA não alcançam o pacote instalado' }
    $wack = "${env:ProgramFiles(x86)}\Windows Kits\10\App Certification Kit\appcert.exe"
    if (Test-Path $wack) {
        # O kit precisa extrair o pacote assinado para localizar manifesto e metadados.
        Remove-AppxPackage -Package $pkg.PackageFullName
        if (Get-AppxPackage -Name $name) { throw 'A cópia de teste continua registrada' }
        Write-Host 'WACK encontrado. Verificando o arquivo assinado.'
        $reports = (New-Item -ItemType Directory -Path out/wack -Force).FullName
        $report = Join-Path $reports 'result.xml'
        Push-Location (Split-Path $wack)
        try {
            & $wack reset
            if ($LASTEXITCODE) { throw 'WACK não inicializado' }
            & $wack test -appxpackagepath $copy -reportoutputpath $report |
                Tee-Object -FilePath "$reports/console.txt"
            $code = $LASTEXITCODE
        } finally { Pop-Location }
        Write-Host "WACK exit=$code, XML=$(Test-Path $report)"
        if (!(Test-Path $report)) { throw 'WACK sem relatório' }
        [xml]$result = Get-Content -LiteralPath $report -Raw -Encoding UTF8
        foreach ($failure in $result.SelectNodes('//RESULT[text()="FAIL"]')) {
            $test = $failure.ParentNode
            Write-Host "FAIL $($test.NAME) opcional=$($test.OPTIONAL)"
        }
        if ($code -or $result.REPORT.OVERALL_RESULT -ne 'PASS') { throw 'WACK sem aprovação. Consulte o XML.' }
    } else { Write-Warning 'WACK indisponível' }
} finally {
    try {
        Get-AppxPackage -Name $name | Remove-AppxPackage
        if (Get-AppxPackage -Name $name) { throw 'Falha ao remover pacote de desenvolvimento' }
        Write-Host 'Identidade de teste ausente após limpeza'
    } finally {
        if (Test-Path $inspect) { Remove-Item -LiteralPath $inspect -Recurse }
        if ($trusted) { Remove-Item -LiteralPath $trusted.PSPath }
        Remove-Item -LiteralPath $cert.PSPath -DeleteKey
    }
}
