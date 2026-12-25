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
$target = (cargo metadata --format-version 1 --no-deps | ConvertFrom-Json).target_directory
$main = 'labiia_quali.exe','magnolia.exe' | ForEach-Object { "$target/release/$_" } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (!$main) { throw 'Programa não compilado' }
Copy-Payload $main labiia_quali.exe
$node = 'src-tauri/binaries/labiia-node-x86_64-pc-windows-msvc.exe'
$expected = (Get-Content scripts/helper-node.json -Raw | ConvertFrom-Json).targets.'x86_64-pc-windows-msvc'.sha256
if ((Get-FileHash $node).Hash -ne $expected) { throw 'Node divergente' }
Copy-Payload $node labiia-node.exe
# O ajudante vai inteiro. Sem uma destas partes o programa abre, mas perde a
# função correspondente: análises, OCR ou análises feitas por aplicativos de IA.
$dist = (Resolve-Path helper/dist).Path
foreach ($file in Get-ChildItem $dist -Recurse -File) {
    Copy-Payload $file.FullName ('helper/' + [IO.Path]::GetRelativePath($dist, $file.FullName))
}
foreach ($part in 'labiia-helper.cjs','lexical-worker.cjs','ocr-worker.cjs','agent-steps.cjs','ocr-core/LICENSES.txt') {
    if (!(Test-Path "$stage/helper/$part")) { throw "Ajudante incompleto: $part" }
}
foreach ($file in 'LICENSE','THIRD-PARTY-LICENSES.txt') { Copy-Payload $file $file }
$resources = git ls-files -- resources/ai resources/lexical
if ($LASTEXITCODE -or !$resources) { throw 'Recursos não encontrados' }
foreach ($file in $resources) {
    if ($file -match '/testes/|/\.gitignore$') { continue }
    if ($file -notmatch '(\.(md|txt|csv|cfg|R|py|cff|lex|br)|/LICENSE)$') { throw "Revisar recurso: $file" }
    Copy-Payload $file $file.Substring(10)
}
# O projeto de exemplo fica fora do git e só entra se for o arquivo conferido.
foreach ($file in Get-ChildItem resources/example -File | Where-Object Extension -in '.qdpx','.json','.md') {
    Copy-Payload $file.FullName "example/$($file.Name)"
}
node scripts/fetch-example.mjs --check "$stage/example"
if ($LASTEXITCODE) { throw 'Projeto de exemplo ausente ou divergente' }
foreach ($icon in Get-ChildItem "$PSScriptRoot/Assets" -Filter *.png) { Copy-Payload $icon.FullName "Assets/$($icon.Name)" }
[xml]$xml = Get-Content "$PSScriptRoot/AppxManifest.xml" -Raw
$id = $xml.Package.Identity
$id.SetAttribute('Name',$name)
$id.SetAttribute('Publisher',$publisher)
$id.SetAttribute('Version',$version)
$xml.Package.Properties.PublisherDisplayName = $display
$xml.Save("$stage/AppxManifest.xml")
# O índice de recursos faz o Windows escolher o ícone do tamanho certo.
$makepri = Join-Path $tool.DirectoryName 'makepri.exe'
$config = Join-Path $PWD 'out/priconfig.xml'
& $makepri createconfig /cf $config /dq pt-BR_en-US_es-419 /pv 10.0.0 /o
if ($LASTEXITCODE) { throw 'Falha ao preparar os ícones' }
# Um pacote só, sem partes por escala: o índice precisa ser único.
[xml]$pri = Get-Content $config -Raw
$split = $pri.SelectSingleNode('/resources/packaging')
if ($split) { $null = $split.ParentNode.RemoveChild($split); $pri.Save($config) }
& $makepri new /pr $stage /cf $config /mn "$stage/AppxManifest.xml" /of "$stage/resources.pri" /o
if ($LASTEXITCODE) { throw 'Falha ao indexar os ícones' }
if (Test-Path "$stage/resources.*.pri") { throw 'Índice de ícones dividido' }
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
