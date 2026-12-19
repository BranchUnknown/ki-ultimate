# Builds tools\installer\ki.ico (the launcher icon: Setup.exe, the desktop / Start menu shortcuts, the Apps entry) from
# tools\installer\ki-icon.png, the user's gold "KU" logo (2026-11-24). Square on black, PNG-compressed frames at
# 16, 20, 24, 32, 40, 48, 64, 96, 128 and 256 px.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\installer\build-icon.ps1
param(
    [string]$Source = (Join-Path $PSScriptRoot 'ki-icon.png'),
    [string]$Out = (Join-Path $PSScriptRoot 'ki.ico')
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile((Resolve-Path $Source).Path)
try {
    $sizes = 16, 20, 24, 32, 40, 48, 64, 96, 128, 256
    $side = [Math]::Max($src.Width, $src.Height)
    $frames = foreach ($n in $sizes) {
        $bmp = New-Object System.Drawing.Bitmap $n, $n, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        try {
            $g.Clear([System.Drawing.Color]::Black)
            $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
            $scale = $n / $side
            $w = $src.Width * $scale; $h = $src.Height * $scale
            $g.DrawImage($src, [single](($n - $w) / 2), [single](($n - $h) / 2), [single]$w, [single]$h)
        } finally { $g.Dispose() }
        $ms = New-Object System.IO.MemoryStream
        $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
        , $ms.ToArray()
    }
} finally { $src.Dispose() }

# ICO: 6-byte header, a 16-byte directory entry per frame, then the PNG data
$fs = [System.IO.File]::Create($Out)
$bw = New-Object System.IO.BinaryWriter $fs
try {
    $bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $n = $sizes[$i]; $d = $frames[$i]
        $bw.Write([byte]($n % 256)); $bw.Write([byte]($n % 256))   # 256 is written as 0
        $bw.Write([byte]0); $bw.Write([byte]0)                     # no palette, reserved
        $bw.Write([uint16]1); $bw.Write([uint16]32)                # planes, bits per pixel
        $bw.Write([uint32]$d.Length); $bw.Write([uint32]$offset)
        $offset += $d.Length
    }
    foreach ($d in $frames) { $bw.Write($d) }
} finally { $bw.Dispose() }
Write-Host ('Built {0} ({1} sizes, {2:N0} bytes)' -f $Out, $sizes.Count, (Get-Item $Out).Length)
