# A Store reserva o quarto campo e precisa de números crescentes mesmo entre prévias.
function Get-PackageVersion([string]$Source, [string]$Sequence) {
    if ($Sequence -cnotmatch '^(0|[1-9][0-9]?)$' -or
        $Source -cnotmatch '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$') {
        throw "Versão ou sequência inválida: $Source / $Sequence"
    }
    $major = 1 + [int]$Matches[1]
    $minor = [int]$Matches[2]
    $patch = [int]$Matches[3]
    $offset = if ($Matches[4]) { 0 } else { 100 }
    if ($major -gt 65535 -or $minor -gt 65535 -or $patch -gt 326) { throw 'Versão fora da faixa reservada' }
    "$major.$minor.$($patch * 200 + $offset + [int]$Sequence).0"
}
