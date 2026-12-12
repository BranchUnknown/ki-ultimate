# KI Ultimate installer (Windows). Double-click "Install KI Ultimate.bat", or run this script.
#
# It builds all of the game's data from YOUR OWN copies of the arcade games, checks the result, and can put a
# "KI Ultimate" shortcut on your desktop. Nothing is downloaded from the games; you must own them.
#
#   .\setup.ps1                              asks for what it needs (folder and file pickers)
#   .\setup.ps1 -MameDir C:\MAME             finds kinst.zip, kinst2.zip, kinst.chd, kinst2.chd and chdman.exe there
#   .\setup.ps1 -KinstZip ... -Kinst2Zip ... -KinstChd ... -Kinst2Chd ... -Chdman ...   everything explicit
#   .\setup.ps1 -VerifyOnly                  only checks an existing build against tools/release/manifest.json
#   .\setup.ps1 -NoPrompt ...                no questions or windows (fails instead of asking)
#
# What it needs on this PC: Node.js 18+ and Python 3.10+ with the pillow and numpy packages. If they are missing it
# offers to install them (with winget, which comes with Windows 10 and 11). chdman.exe from any MAME release reads the
# .chd hard-disk images. The DCS sound decoder (DCS Explorer, BSD-3) is bundled in tools/arcade/bin.
# Inputs: the MAME ROM sets "kinst" (Killer Instinct v1.5d) and "kinst2" (Killer Instinct 2 v1.4): the .zip files
# AND their .chd hard-disk images.
# Output: ..\ki-arcade (next to this folder: ROMs, disk images, extracted art and sound) plus the generated folders
# inside this one (assets/stills, assets/native-*, img/*-select, js/engine/gen, ...). The build is resumable: run it
# again after a failure and it continues. Expect 30-90 minutes and about 3 GB.
param(
    [string]$MameDir, [string]$KinstZip, [string]$Kinst2Zip, [string]$KinstChd, [string]$Kinst2Chd, [string]$Chdman,
    [string]$Python, [switch]$VerifyOnly, [switch]$Force, [string]$Only, [string]$From, [switch]$NoPrompt
)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Arcade = [System.IO.Path]::GetFullPath((Join-Path $Root '..\ki-arcade'))
$Interactive = -not $NoPrompt
function Say($s) { Write-Host $s -ForegroundColor Cyan }
function Fail($s) { Write-Host "`n$s" -ForegroundColor Red; exit 1 }
function Ask($prompt, $default) {
    if (-not $Interactive) { return $default }
    $v = Read-Host ($prompt + $(if ($default) { " [$default]" } else { '' }))
    if ([string]::IsNullOrWhiteSpace($v)) { return $default } else { return $v.Trim().Trim('"') }
}
function Yes($prompt) { return (Ask "$prompt (y/n)" 'y') -match '^y' }
function FirstExisting([string[]]$paths) { foreach ($p in $paths) { if ($p -and (Test-Path -LiteralPath $p)) { return (Resolve-Path -LiteralPath $p).Path } } return $null }

# ---- windows for picking files (falls back to typed paths when Windows Forms is not available)
$Forms = $false
if ($Interactive) { try { Add-Type -AssemblyName System.Windows.Forms; $Forms = $true } catch { } }
function Owner { $f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; return $f }
function PickFolder($desc) {
    if (-not $Forms) { return Ask $desc '' }
    $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = $desc; $d.ShowNewFolderButton = $false
    if ($d.ShowDialog((Owner)) -eq [System.Windows.Forms.DialogResult]::OK) { return $d.SelectedPath } else { return $null }
}
function PickFile($title, $filter) {
    if (-not $Forms) { return Ask $title '' }
    $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Title = $title; $d.Filter = $filter; $d.CheckFileExists = $true
    if ($d.ShowDialog((Owner)) -eq [System.Windows.Forms.DialogResult]::OK) { return $d.FileName } else { return $null }
}

Say "KI Ultimate installer"
Say "  game folder : $Root"
Say "  data folder : $Arcade"

# ---- Node.js and Python (offers to install them with winget)
function RefreshPath { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
function OfferInstall($what, $id) {
    if (-not $Interactive -or -not (Get-Command winget -ErrorAction SilentlyContinue)) { return }
    if (-not (Yes "$what is needed and was not found. Install it now with winget?")) { return }
    & winget install -e --id $id --accept-package-agreements --accept-source-agreements
    RefreshPath
}
function NodeVersion { $n = Get-Command node -ErrorAction SilentlyContinue; if (-not $n) { return 0 }; return [int](((& node --version) -replace '^v', '').Split('.')[0]) }
if ((NodeVersion) -lt 18) { OfferInstall 'Node.js 18 or newer' 'OpenJS.NodeJS.LTS' }
if ((NodeVersion) -lt 18) { Fail 'Node.js 18 or newer was not found. Install it from https://nodejs.org and run the installer again.' }
function PyVersion($exe) { try { $v = & $exe -c "import sys; print(sys.version_info[0]*100+sys.version_info[1])" 2>$null; if ($v) { return [int]$v } } catch { }; return 0 }
function FindPython {
    if ($Python) { return $Python }
    foreach ($c in @('python', 'py')) { $cmd = Get-Command $c -ErrorAction SilentlyContinue; if ($cmd -and (PyVersion $cmd.Source) -ge 310) { return $cmd.Source } }
    $local = Get-ChildItem "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($local -and (PyVersion $local.FullName) -ge 310) { return $local.FullName }
    return $null
}
$Python = FindPython
if (-not $Python) { OfferInstall 'Python 3.10 or newer' 'Python.Python.3.12'; $Python = FindPython }
if (-not $Python -or (PyVersion $Python) -lt 310) { Fail 'Python 3.10 or newer was not found. Install it from https://python.org (tick "Add python.exe to PATH") and run the installer again.' }
$deps = & $Python -c "import PIL, numpy; print('ok')" 2>$null
if ($deps -ne 'ok') {
    Say "Python needs the 'pillow' and 'numpy' packages (image writing for stage backgrounds and menu sheets)."
    if (Yes 'Install them now with pip?') { & $Python -m pip install --user pillow numpy; if ($LASTEXITCODE -ne 0) { Fail 'pip could not install pillow and numpy.' } }
    else { Fail 'The installer needs pillow and numpy: python -m pip install --user pillow numpy' }
}
Say "  node $((& node --version)), python: $Python"

if ($VerifyOnly) { & node (Join-Path $Root 'tools\release\manifest.js') verify; exit $LASTEXITCODE }

# ---- the player's game files
function FromMame($dir) {
    if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { return }
    $dir = (Resolve-Path -LiteralPath $dir).Path
    if (-not $script:KinstZip) { $script:KinstZip = FirstExisting @((Join-Path $dir 'roms\kinst.zip'), (Join-Path $dir 'kinst.zip')) }
    if (-not $script:Kinst2Zip) { $script:Kinst2Zip = FirstExisting @((Join-Path $dir 'roms\kinst2.zip'), (Join-Path $dir 'kinst2.zip')) }
    if (-not $script:KinstChd) { $script:KinstChd = FirstExisting @((Join-Path $dir 'roms\kinst\kinst.chd'), (Join-Path $dir 'chds\kinst\kinst.chd'), (Join-Path $dir 'chds\kinst.chd'), (Join-Path $dir 'kinst\kinst.chd'), (Join-Path $dir 'kinst.chd')) }
    if (-not $script:Kinst2Chd) { $script:Kinst2Chd = FirstExisting @((Join-Path $dir 'roms\kinst2\kinst2.chd'), (Join-Path $dir 'chds\kinst2\kinst2.chd'), (Join-Path $dir 'chds\kinst2.chd'), (Join-Path $dir 'kinst2\kinst2.chd'), (Join-Path $dir 'kinst2.chd')) }
    if (-not $script:Chdman) { $script:Chdman = FirstExisting @((Join-Path $dir 'chdman.exe')) }
}
foreach ($given in @(@('MameDir', $MameDir), @('KinstZip', $KinstZip), @('Kinst2Zip', $Kinst2Zip), @('KinstChd', $KinstChd), @('Kinst2Chd', $Kinst2Chd), @('Chdman', $Chdman))) {
    if ($given[1] -and -not (Test-Path -LiteralPath $given[1])) { Fail "-$($given[0]) '$($given[1])' does not exist." }
}
FromMame $MameDir
$haveRoms = (Test-Path -LiteralPath (Join-Path $Arcade 'roms\kinst\ki-l15d.u98')) -and (Test-Path -LiteralPath (Join-Path $Arcade 'roms\kinst2\ki2-l14.u98'))
$haveDisk = (Test-Path -LiteralPath (Join-Path $Arcade 'disk\kinst.raw')) -and (Test-Path -LiteralPath (Join-Path $Arcade 'disk\kinst2.raw'))
$needRoms = -not $haveRoms -and -not ($KinstZip -and $Kinst2Zip)
$needDisk = -not $haveDisk -and -not ($KinstChd -and $Kinst2Chd -and $Chdman)
if ($needRoms -or $needDisk) {
    # MAME folders in the usual places first (including one next to this folder)
    foreach ($guess in @((Join-Path (Split-Path -Parent $Root) 'KIMAME'), (Join-Path (Split-Path -Parent $Root) 'MAME'), 'C:\MAME', "$env:ProgramFiles\MAME", "$env:USERPROFILE\MAME", "$env:USERPROFILE\Downloads\MAME")) { FromMame $guess }
    if (-not ($KinstZip -and $Kinst2Zip -and $KinstChd -and $Kinst2Chd) -and $Interactive) {
        Say "`nThe installer needs your MAME files for Killer Instinct (kinst) and Killer Instinct 2 (kinst2):"
        Say "  kinst.zip, kinst2.zip, kinst.chd, kinst2.chd, and chdman.exe from MAME."
        Say "Pick your MAME folder in the window that opens (it looks in roms\ and chds\ inside it)."
        FromMame (PickFolder 'Select your MAME folder (the one with roms\kinst.zip, kinst2.zip and the kinst / kinst2 .chd files)')
    }
}
if (-not $haveRoms) {
    if (-not $KinstZip) { $KinstZip = PickFile 'Select kinst.zip (Killer Instinct v1.5d ROM set)' 'kinst.zip|kinst.zip|ZIP files (*.zip)|*.zip' }
    if (-not $Kinst2Zip) { $Kinst2Zip = PickFile 'Select kinst2.zip (Killer Instinct 2 v1.4 ROM set)' 'kinst2.zip|kinst2.zip|ZIP files (*.zip)|*.zip' }
    foreach ($p in @($KinstZip, $Kinst2Zip)) { if (-not $p -or -not (Test-Path -LiteralPath $p)) { Fail "ROM set not found: '$p'. The installer needs both kinst.zip and kinst2.zip." } }
}
if (-not $haveDisk) {
    if (-not $KinstChd) { $KinstChd = PickFile 'Select kinst.chd (Killer Instinct hard-disk image)' 'kinst.chd|kinst.chd|CHD images (*.chd)|*.chd' }
    if (-not $Kinst2Chd) { $Kinst2Chd = PickFile 'Select kinst2.chd (Killer Instinct 2 hard-disk image)' 'kinst2.chd|kinst2.chd|CHD images (*.chd)|*.chd' }
    foreach ($p in @($KinstChd, $Kinst2Chd)) { if (-not $p -or -not (Test-Path -LiteralPath $p)) { Fail "Disk image not found: '$p'. The installer needs both kinst.chd and kinst2.chd." } }
    if (-not $Chdman) { $Chdman = (Get-Command chdman -ErrorAction SilentlyContinue).Source }
    if (-not $Chdman) { $Chdman = FirstExisting @((Join-Path (Split-Path -Parent $KinstChd) 'chdman.exe'), (Join-Path (Split-Path -Parent (Split-Path -Parent $KinstChd)) 'chdman.exe'), (Join-Path (Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $KinstChd))) 'chdman.exe')) }
    if (-not $Chdman) { $Chdman = PickFile 'Select chdman.exe (in your MAME folder; any MAME version works)' 'chdman.exe|chdman.exe|Programs (*.exe)|*.exe' }
    if (-not $Chdman -or -not (Test-Path -LiteralPath $Chdman)) { Fail "chdman.exe not found: '$Chdman'. It ships with every MAME release (https://www.mamedev.org)." }
}

# ---- build
$buildArgs = @((Join-Path $Root 'tools\release\build-data.js'), '--python', $Python)
if ($KinstZip -and -not $haveRoms) { $buildArgs += @('--kinst-zip', $KinstZip) }
if ($Kinst2Zip -and -not $haveRoms) { $buildArgs += @('--kinst2-zip', $Kinst2Zip) }
if ($KinstChd -and -not $haveDisk) { $buildArgs += @('--kinst-chd', $KinstChd) }
if ($Kinst2Chd -and -not $haveDisk) { $buildArgs += @('--kinst2-chd', $Kinst2Chd) }
if ($Chdman -and -not $haveDisk) { $buildArgs += @('--chdman', $Chdman) }
if ($Force) { $buildArgs += '--force' }
if ($Only) { $buildArgs += @('--only', $Only) }
if ($From) { $buildArgs += @('--from', $From) }
Say "`nBuilding the game data. This takes 30-90 minutes the first time; the log is $Arcade\build-log.txt."
Say "You can close this window and run the installer again later: it continues where it stopped."
& node @buildArgs
if ($LASTEXITCODE -ne 0) { Fail "The build stopped. Fix what it reported and run the installer again: it continues where it left off." }

Say "`nChecking the result against tools/release/manifest.json..."
& node (Join-Path $Root 'tools\release\manifest.js') verify
$verified = ($LASTEXITCODE -eq 0)

Write-Host ''
if ($verified) { Say 'Install complete: every expected file is present.' }
else { Write-Host 'The install finished, but some files differ from the manifest (see above). The game usually still runs; rerun the installer with -Force -Only <step> to rebuild a step.' -ForegroundColor Yellow }
Say @"

To play: use the KI Ultimate shortcut, or double-click "KI Ultimate.exe" in $Root.
"@
if ($Interactive) {
    if (Yes 'Put a "KI Ultimate" shortcut on your desktop?') {
        $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'KI Ultimate.lnk'))
        $lnk.TargetPath = Join-Path $Root 'Play KI Ultimate.bat'; $lnk.WorkingDirectory = $Root; $lnk.Description = 'Play KI Ultimate'
        $icon = Join-Path $Root 'tools\installer\ki.ico'; if (Test-Path $icon) { $lnk.IconLocation = "$icon,0" }
        $lnk.Save()
        Say '  Shortcut created.'
    }
    if (Yes 'Start the game now?') { Start-Process -FilePath (Join-Path $Root 'Play KI Ultimate.bat') -WorkingDirectory $Root }
}
