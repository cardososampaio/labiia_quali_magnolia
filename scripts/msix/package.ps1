# Executar na raiz, após compilar. Cada execução usa uma pasta nova para evitar resíduos.
param([ValidateSet('dev','store')][string]$Channel='dev', [string]$Sequence='0')
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/version.ps1"
$source = (Get-Content package.json -Raw | ConvertFrom-Json).version
$version = Get-PackageVersion $source $Sequence
$name = 'Labiia.Quali.Development'
$publisher = 'CN=Labiia Quali Development'
$display = 'labiia_quali dev'
if ($Channel -eq 'store') {
    $name = $env:STORE_NAME
    $publisher = $env:STORE_PUBLISHER
    $display = $env:STORE_DISPLAY
    if ($name -notmatch '^[A-Za-z0-9.-]{3,50}$' -or $name -eq 'Labiia.Quali.Development' -or
        $publisher -notmatch '^CN=.+' -or $publisher -eq 'CN=Labiia Quali Development' -or
        [string]::IsNullOrWhiteSpace($display)) { throw 'Confira os três campos de identidade no Partner Center' }
}
$tool = Get-ChildItem "${env:ProgramFiles(x86)}/Windows Kits/10/bin/*/x64/makeappx.exe" |
    Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (!$tool) { throw 'Windows SDK x64 ausente' }
Write-Host "$tool | $source -> $version ($Channel)"
$stage = (New-Item -ItemType Directory out/stage-msix).FullName
$dest = (New-Item -ItemType Directory out/msix).FullName
$unpack = Join-Path $PWD 'out/MSIX extraído'
if (Test-Path $unpack) { throw 'A pasta de extração precisa estar ausente' }
function Copy-Payload($From, $To) {
    $path = Join-Path $stage $To
    New-Item -ItemType Directory -Force (Split-Path $path) | Out-Null
    Copy-Item -LiteralPath $From -Destination $path
}
# Sem o NSIS, a CLI pode preservar o nome do binário do Cargo.
$main = if (Test-Path target/release/labiia_quali.exe) { 'target/release/labiia_quali.exe' } else { 'target/release/magnolia.exe' }
Copy-Payload $main labiia_quali.exe
$node = 'src-tauri/binaries/labiia-node-x86_64-pc-windows-msvc.exe'
$expected = (Get-Content scripts/helper-node.json -Raw | ConvertFrom-Json).targets.'x86_64-pc-windows-msvc'.sha256
if ((Get-FileHash $node).Hash -ne $expected) { throw 'Node divergente' }
Copy-Payload $node labiia-node.exe
foreach ($script in 'labiia-helper.cjs','lexical-worker.cjs') { Copy-Payload "helper/dist/$script" "helper/$script" }
foreach ($file in 'LICENSE','THIRD-PARTY-LICENSES.txt') { Copy-Payload $file $file }
$resources = git ls-files -- resources/ai resources/lexical
if ($LASTEXITCODE -or !$resources) { throw 'Recursos não encontrados' }
foreach ($file in $resources) {
    if ($file -match '/testes/|/\.gitignore$') { continue }
    if ($file -notmatch '(\.(md|txt|csv|cfg|R|py|cff)|/LICENSE)$') { throw "Revisar recurso: $file" }
    Copy-Payload $file $file.Substring(10)
}
foreach ($icon in 'StoreLogo','Square44x44Logo','Square150x150Logo') {
    Copy-Payload "src-tauri/icons/$icon.png" "Assets/$icon.png"
}
[xml]$xml = Get-Content "$PSScriptRoot/AppxManifest.xml" -Raw
$id = $xml.Package.Identity
$id.SetAttribute('Name',$name)
$id.SetAttribute('Publisher',$publisher)
$id.SetAttribute('Version',$version)
$xml.Package.Properties.PublisherDisplayName = $display
$xml.Save("$stage/AppxManifest.xml")
$msix = "$dest/labiia_quali-$Channel-$version-x64.msix"
& $tool.FullName pack /d $stage /p $msix /h SHA256
if ($LASTEXITCODE) { throw 'Falha ao validar ou empacotar' }
& $tool.FullName unpack /p $msix /d $unpack
if ($LASTEXITCODE) { throw 'Falha na extração' }
function Get-Inventory($Root) {
    Get-ChildItem $Root -Recurse -File -Force | ForEach-Object {
        $rel = [IO.Path]::GetRelativePath($Root,$_.FullName)
        if ($rel -notin 'AppxBlockMap.xml','[Content_Types].xml') {
            "$((Get-FileHash -LiteralPath $_.FullName).Hash)  $rel"
        }
    }
}
$files = Get-Inventory $stage
$diff = Compare-Object $files (Get-Inventory $unpack)
if ($diff) { throw "Conteúdo divergente: $diff" }
$files | Set-Content "$dest/files.sha256"
"$((Get-FileHash $msix).Hash)  $(Split-Path $msix -Leaf)" | Tee-Object -FilePath "$msix.sha256"
