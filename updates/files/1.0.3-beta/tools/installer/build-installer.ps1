# Builds "KI Ultimate Setup.exe": the game's files (exactly what .gitignore lets into the public repository) packed into
# a zip, embedded in the installer program (Setup.cs), compiled with the C# compiler that ships with Windows.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\installer\build-installer.ps1
#   -> dist\KI Ultimate Setup.exe   (attach it to a GitHub release; it is not committed)
#
# PRIVATE builds only (never a release asset): -WithGameFiles also embeds the five MAME files (kinst.zip, kinst2.zip,
# kinst.chd, kinst2.chd, chdman.exe, found in -Mame, default ..\KIMAME next to the game folder), so setup needs no files
# from the player:   build-installer.ps1 -WithGameFiles   -> dist\KI Ultimate Setup (with game files).exe
#
# Needs: git (only to read .gitignore the same way a commit would) and the .NET Framework 4.x (part of Windows).
param(
    [string]$Source = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
    [string]$Out,
    [switch]$WithoutCustomPacks,
    [switch]$WithGameFiles,
    [string]$Mame = (Join-Path (Split-Path -Parent (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path) 'KIMAME'),
    [string]$Arcade = (Join-Path (Split-Path -Parent (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path) 'ki-arcade'),
    [string]$Public =(Join-Path (Split-Path -Parent (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path) 'ki-ultimate-public')
)
$ErrorActionPreference = 'Stop'
if (-not $Out) { $Out = Join-Path $Source $(if ($WithGameFiles) { 'dist\KI Ultimate Setup (with game files).exe' } else { 'dist\KI Ultimate Setup.exe' }) }
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path $csc)) { throw 'csc.exe (.NET Framework 4) was not found.' }

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('kisetup-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
# Windows version information for both exes (Properties > Details: product, version, description, copyright), from
# the source's version.json. Without it the exes read "0.0.0.0" with no product name, which automated scanners score
# as suspicious.
$verText = '0.0.0'
try { $verText = [string](Get-Content -Raw -LiteralPath (Join-Path $Source 'version.json') | ConvertFrom-Json).version } catch { }
if (-not $verText) { $verText = '0.0.0' }
$verNums = @(([regex]::Matches(($verText -split '-')[0], '\d+') | Select-Object -First 3 | ForEach-Object { [int]$_.Value }))
while ($verNums.Count -lt 3) { $verNums += 0 }
$verNumeric = ($verNums -join '.') + '.0'
function Write-VersionInfo([string]$file, [string]$title, [string]$description) {
    $q = { param($s) $s.Replace('\', '\\').Replace('"', '\"') }
    @(
        'using System.Reflection;'
        "[assembly: AssemblyTitle(""$(& $q $title)"")]"
        "[assembly: AssemblyDescription(""$(& $q $description)"")]"
        '[assembly: AssemblyProduct("KI Ultimate")]'
        '[assembly: AssemblyCompany("KI Ultimate (unofficial fan project)")]'
        "[assembly: AssemblyCopyright(""KI Ultimate fan project, $((Get-Date).Year)"")]"
        "[assembly: AssemblyVersion(""$verNumeric"")]"
        "[assembly: AssemblyFileVersion(""$verNumeric"")]"
        "[assembly: AssemblyInformationalVersion(""$(& $q $verText)"")]"
    ) | Set-Content -LiteralPath $file -Encoding UTF8
}
$setupInfo = Join-Path $tmp 'SetupVersionInfo.cs'; Write-VersionInfo $setupInfo 'KI Ultimate Setup' 'KI Ultimate installer'
$launcherInfo = Join-Path $tmp 'LauncherVersionInfo.cs'; Write-VersionInfo $launcherInfo 'KI Ultimate' 'KI Ultimate game launcher'
try {
    # 1. the file list: a throwaway git index over the source folder, so only .gitignore decides (never an old history)
    $gitDir = Join-Path $tmp 'git'
    & git init -q --bare $gitDir
    $list = & git --git-dir=$gitDir --work-tree=$Source -c core.excludesFile= -c core.quotePath=false -c core.autocrlf=false add -A -n -- . 2>$null |
        ForEach-Object { if ($_ -match "^add '(.*)'$") { $Matches[1] } }
    if ($WithoutCustomPacks) {
        $list = $list | Where-Object { $_ -notlike 'Custom Characters and Stages/*' }
    } else {
        foreach ($manifest in ($list | Where-Object { $_ -match '^Custom Characters and Stages/[^/]+/pack\.json$' })) {
            $pack = Get-Content -LiteralPath (Join-Path $Source $manifest) -Raw | ConvertFrom-Json
            if ($pack.developmentOnly -eq $true) {
                $prefix = $manifest.Substring(0, $manifest.LastIndexOf('/') + 1)
                $list = $list | Where-Object { -not $_.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) }
            }
        }
    }
    # where each packed file is read from (relative path -> full path); ordinarily all from $Source
    $from = @{}
    foreach ($rel in $list) { $from[$rel] = Join-Path $Source ($rel -replace '/', '\') }
    # Private builds from the development tree: the release's file set is the public tree's list (-Public), each file read
    # from the development tree when it has it (newer), the custom stages from the public tree (its .ogg music and the
    # stage.json files that point at it), plus the development tree's newer code and the menu music it ships.
    if ($WithGameFiles -and (Test-Path -LiteralPath $Public) -and ((Resolve-Path $Public).Path -ne (Resolve-Path $Source).Path)) {
        $pubGit = Join-Path $tmp 'gitpub'
        & git init -q --bare $pubGit
        $pubList = & git --git-dir=$pubGit --work-tree=$Public -c core.excludesFile= -c core.quotePath=false -c core.autocrlf=false add -A -n -- . 2>$null |
            ForEach-Object { if ($_ -match "^add '(.*)'$") { $Matches[1] } }
        $devSet = @{}; foreach ($rel in $list) { $devSet[$rel] = $true }
        $pubSet = @{}; foreach ($rel in $pubList) { $pubSet[$rel] = $true }
        $from = @{}
        foreach ($rel in $pubList) {
            $fromPublic = $rel -like 'Stages/*' -or -not $devSet.ContainsKey($rel)
            $from[$rel] = Join-Path $(if ($fromPublic) { $Public } else { $Source }) ($rel -replace '/', '\')
        }
        $newer = '^(js|css|tools|test|docs)/|^netplay\.html$|^Play Dad Fighter.bat$|^audio/[^/]+\.ogg$|^assets/(dad-fighter|cabinets|kimwu-shrine)/'
        foreach ($rel in $list) {
            if (-not $pubSet.ContainsKey($rel) -and $rel -match $newer -and $rel -notmatch '\.log$') { $from[$rel] = Join-Path $Source ($rel -replace '/', '\') }
        }
        $list = @($from.Keys | Sort-Object)
        Write-Host "Private build: $($pubList.Count) release files (public list) + $($list.Count - $pubList.Count) newer development files"
    }
    # A release install image (tools/release/make-release.js: dist/releases/<version>/install/ki-ultimate) is packed whole:
    # its packages, signed installed manifest and loose files, so the installed copy can update itself.
    $releaseImage = Test-Path -LiteralPath (Join-Path $Source 'packages\installed-manifest.json')
    if ($releaseImage) {
        foreach ($need in @('packages/packages.json', 'packages/installed-manifest.json', 'version.json', 'serve.ps1', 'tools/release/build-data.js', 'tools/updater/updater.js', 'tools/updater/update-config.json')) {
            if ($list -notcontains $need) { throw "The release image lacks $need." }
        }
        if ($list.Count -lt 100) { throw "The release image looks wrong ($($list.Count) files)." }
        Write-Host "Release image: $($list.Count) files (self-updating install)"
    } elseif (-not $list -or $list.Count -lt 500) { throw "The file list looks wrong ($($list.Count) files)." }
    foreach ($bad in @('^docs/', '^test/(?!board_fight.js$)', '(^|/)PLAN.md$', '^PROGRESS.md$', '^assets/fighters/santa-', '^img/fighters/santa-', '^audio/Santa', '^js/engine/gen/ki1\.js$', '^assets/stills/', '\.wav$', '^assets/holiday-cosmetics/', '^Custom Characters and Stages/Santa Orchid/', '^audio/2013/', '^audio/Unused/', '(^|/)2013/', '^Stages/(Aria Pinnacle|Astral Plane|Downtown Demolition|Shadow Tiger Lair)/', '^img/KI Logo\.gif$', '^img/dojo', '^js/ui/character-creator\.js$', '^js/data/creator-parts\.js$', '\.kicreate\.json$')) {
        $hit = $list | Where-Object { $_ -match $bad } | Select-Object -First 1
        if ($hit) { throw "Refusing to pack $hit (excluded content; check .gitignore)." }
    }
    Write-Host "Packing $($list.Count) files..."

    # 1b. KI Ultimate.exe (Launcher.cs): built here and packed into the game folder (not kept in the repository)
    $launcher = Join-Path $tmp 'KI Ultimate.exe'
    $launcherArgs = @('/nologo', '/target:winexe', '/optimize+', '/codepage:65001', '/r:System.Management.dll', '/r:System.Windows.Forms.dll', '/r:System.Web.Extensions.dll', "/out:$launcher", (Join-Path $PSScriptRoot 'Launcher.cs'), $launcherInfo)
    if (Test-Path (Join-Path $PSScriptRoot 'ki.ico')) { $launcherArgs = @("/win32icon:$(Join-Path $PSScriptRoot 'ki.ico')") + $launcherArgs }
    & $csc @launcherArgs
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $launcher)) { throw 'KI Ultimate.exe (Launcher.cs) did not compile.' }

    # 2. the payload zip
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    $zipPath = Join-Path $tmp 'KIPayload.zip'
    $zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
    try {
        foreach ($rel in $list) {
            $full = $from[$rel]
            $level = if ($rel -match '\.(png|jpg|webp|ogg|mp4|gz|zip|exe|kipack)$') { 'NoCompression' } else { 'Optimal' }
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $full, $rel, $level)
        }
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $launcher, 'KI Ultimate.exe', 'Optimal')
    } finally { $zip.Dispose() }
    Write-Host ('Payload: {0:N1} MB' -f ((Get-Item $zipPath).Length / 1MB))

    # 2b. private builds: the MAME files
    $gameZip = $null
    if ($WithGameFiles) {
        $files = [ordered]@{
            'kinst.zip'  = @('roms\kinst.zip', 'kinst.zip')
            'kinst2.zip' = @('roms\kinst2.zip', 'kinst2.zip')
            'kinst.chd'  = @('chds\kinst\kinst.chd', 'roms\kinst\kinst.chd', 'kinst.chd')
            'kinst2.chd' = @('chds\kinst2\kinst2.chd', 'roms\kinst2\kinst2.chd', 'kinst2.chd')
            'chdman.exe' = @('chdman.exe')
        }
        $gameZip = Join-Path $tmp 'KIGameFiles.zip'
        $zip = [System.IO.Compression.ZipFile]::Open($gameZip, 'Create')
        try {
            foreach ($name in $files.Keys) {
                $found = $files[$name] | ForEach-Object { Join-Path $Mame $_ } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
                if (-not $found) { throw "$name was not found in $Mame." }
                $level = if ($name -match '\.(zip|chd)$') { 'NoCompression' } else { 'Optimal' }
                [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $found, $name, $level)
            }
            # the board snapshots the development data was built from (a fresh capture differs: the KI2 fight snapshots
            # drift, and build-native-ship-sky.js's check fails on them). Setup puts them in ki-arcade\out\state first.
            $state = Join-Path $Arcade 'out\state'
            if (-not (Test-Path -LiteralPath $state)) { throw "Board snapshots not found in $state." }
            foreach ($f in Get-ChildItem -LiteralPath $state -File -Filter '*.gz') {
                [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, 'state/' + $f.Name, 'NoCompression')
            }
        } finally { $zip.Dispose() }
        Write-Host ('Game files: {0:N1} MB (private build: do not publish)' -f ((Get-Item $gameZip).Length / 1MB))
    }

    # 3. compile
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Out) | Out-Null
    $ico = Join-Path $PSScriptRoot 'ki.ico'
    $cscArgs = @('/nologo', '/target:winexe', '/optimize+', '/codepage:65001', "/out:$Out",
        "/win32manifest:$(Join-Path $PSScriptRoot 'app.manifest')", "/resource:$zipPath,KIPayload.zip",
        '/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
        '/r:System.IO.Compression.dll', '/r:System.IO.Compression.FileSystem.dll', '/r:System.Web.Extensions.dll',
        (Join-Path $PSScriptRoot 'Setup.cs'), $setupInfo)
    if ($gameZip) { $cscArgs = @("/resource:$gameZip,KIGameFiles.zip") + $cscArgs }
    if (Test-Path $ico) { $cscArgs = @("/win32icon:$ico") + $cscArgs }
    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0) { throw 'The compiler reported errors.' }
    Write-Host ('Built {0} ({1:N1} MB)' -f $Out, ((Get-Item $Out).Length / 1MB))
} finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
