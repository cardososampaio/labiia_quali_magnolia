# A cópia extraída testa recursos e execução sem registrar o aplicativo no Windows.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path 'out/MSIX extraído').Path
$env:LABIIA_DATA_DIR = (New-Item -ItemType Directory -Path ([IO.Path]::GetTempPath() + [guid]::NewGuid())).FullName
$reply = '{"id":1,"method":"diagnostics.selfCheck","params":{"packages":["stats","graphics"]}}' |
    & "$root/labiia-node.exe" "$root/helper/labiia-helper.cjs" --resources $root --data $env:LABIIA_DATA_DIR
if ($LASTEXITCODE) { throw 'Node não iniciou' }
$result = $reply | ConvertFrom-Json
$r = $result.result
if (!$result.ok -or $r.missingResources.Count -or !$r.dataWritable -or !$r.tempWritable) { throw "$reply" }
Write-Host "Node $($r.node), recursos e escrita OK"
if ($r.r.found) {
    if (!$r.packages.stats -or !$r.packages.graphics) { throw 'R sem stats ou graphics' }
    & $r.r.installation.rscript --vanilla -e 'stopifnot(sum(table(c(1,1,2)))==3); print(R.version.string)'
    if ($LASTEXITCODE) { throw 'Falha no cálculo com R' }
} else { Write-Warning 'R compatível ausente. Teste estatístico pendente.' }
node scripts/msix/science.mjs $root
if ($LASTEXITCODE) { throw 'Falha no conector ou na análise léxica' }
$app = Start-Process "$root/labiia_quali.exe" -WorkingDirectory $env:LABIIA_DATA_DIR -PassThru
try {
    for ($i=0; $i -lt 45; $i++) {
        Start-Sleep 1
        $app.Refresh()
        if ($app.HasExited) { throw "Saída prematura: $($app.ExitCode)" }
        if ($app.MainWindowHandle -ne 0) { Write-Host 'Janela detectada'; return }
    }
    throw 'Janela não detectada no runner'
} finally {
    if (!$app.HasExited) { $app.Kill($true) }
}
