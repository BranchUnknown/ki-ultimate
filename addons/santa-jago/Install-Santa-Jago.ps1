# Installs an existing local Santa Jago pack into KI Ultimate.
# Run with -GameFolder <folder containing serve.ps1> -PackFolder <folder containing pack.json>.
# This installer includes no fighter or game files.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$GameFolder,
    [Parameter(Mandatory)][string]$PackFolder
)
$ErrorActionPreference = 'Stop'
$game = (Resolve-Path -LiteralPath $GameFolder).ProviderPath
$source = (Resolve-Path -LiteralPath $PackFolder).ProviderPath
if (!(Test-Path -LiteralPath (Join-Path $game 'serve.ps1') -PathType Leaf) -or
    !(Test-Path -LiteralPath (Join-Path $game 'js/data/roster.js') -PathType Leaf)) {
    throw 'Choose the KI Ultimate game folder containing serve.ps1 and js/data/roster.js.'
}
$manifest = Get-Content -Raw -LiteralPath (Join-Path $source 'pack.json') | ConvertFrom-Json
$fighter = $manifest.fighter
if ($manifest.version -ne 1 -or $fighter.id -ne 'ultimate_santa_jago1' -or
    $fighter.model.sprites -ne 'frames.json' -or $fighter.model.colors.Count -lt 1) {
    throw 'Choose the folder containing the baked Santa Jago pack.'
}
$required = @('frames.json', $fighter.portraitUrl, $fighter.sackSound, $fighter.model.sweets)
for ($color = 0; $color -lt $fighter.model.colors.Count; $color++) {
    $required += "color-$color/anchors.json", "color-$color/textures.kipack"
}
foreach ($file in $required) {
    if (!$file -or $file -match '(^[\\/]|:|(^|[\\/])\.\.([\\/]|$))' -or
        !(Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)) {
        throw "The local Santa Jago pack is incomplete or has an invalid file path: $file"
    }
}
$packs = Join-Path $game 'Custom Characters and Stages'
$destination = Join-Path $packs 'Santa Jago'
if (Test-Path -LiteralPath $destination) { throw "Santa Jago is already installed at $destination." }
if ($source.TrimEnd('\').Equals($game.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase) -or
    $game.StartsWith($source.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose the Santa Jago pack folder itself.'
}
$staging = Join-Path $game ('.santa-jago-install-' + [guid]::NewGuid().ToString('N'))
try {
    Copy-Item -LiteralPath $source -Destination $staging -Recurse
    [void][IO.Directory]::CreateDirectory($packs)
    [IO.Directory]::Move($staging, $destination)
} finally {
    if (Test-Path -LiteralPath $staging) {
        $resolved = (Resolve-Path -LiteralPath $staging).ProviderPath
        if ([IO.Path]::GetDirectoryName($resolved) -eq $game -and
            [IO.Path]::GetFileName($resolved) -like '.santa-jago-install-*') {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
Write-Output "Installed Santa Jago to $destination. Reopen character select to find him under custom fighters."
