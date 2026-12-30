# Add a Fighter: one box to drop a fighter on, and the fighters of the player's own Killer Instinct (2013), one click
# each. tools/add-fighter.js works out the rest and adds them to character select.
# Opened by Ultratech Labs > Character Importer > Add a Fighter (serve.ps1) and by Convert Custom Fighter.bat, which
# also takes a file or folder dropped on its icon. The old converter, with every field, is behind Advanced.
# Keep this file plain ASCII: Windows PowerShell misreads anything else without a byte order mark.
param([string]$Source)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$ErrorActionPreference = 'Stop'
[Windows.Forms.Application]::EnableVisualStyles()
$packs = Join-Path (Split-Path $PSScriptRoot -Parent) 'Custom Characters and Stages'
$ink = [Drawing.Color]::FromArgb(18,20,28)
$panel = [Drawing.Color]::FromArgb(30,34,48)
$gold = [Drawing.Color]::FromArgb(255,196,64)
$soft = [Drawing.Color]::FromArgb(188,196,214)
$edge = [Drawing.Color]::FromArgb(74,82,108)
$good = [Drawing.Color]::FromArgb(120,224,140)
$bad = [Drawing.Color]::FromArgb(255,140,124)

$form = New-Object Windows.Forms.Form
$form.Text = 'KI Ultimate - Add a Fighter'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = [Drawing.Size]::new(904,466)
$form.FormBorderStyle = 'FixedSingle'
$form.MaximizeBox = $false
$form.BackColor = $ink
$form.ForeColor = $soft
$form.Font = [Drawing.Font]::new('Segoe UI', 10)
$form.AllowDrop = $true
# over the full-screen game, and still there while the player drags from Explorer
$form.TopMost = $true

$box = New-Object Windows.Forms.Button
$box.SetBounds(20,20,480,190)
$box.FlatStyle = 'Flat'
$box.FlatAppearance.BorderSize = 2
$box.FlatAppearance.BorderColor = $gold
$box.BackColor = $panel
$box.ForeColor = [Drawing.Color]::White
$box.Font = [Drawing.Font]::new('Segoe UI Semibold', 17)
$box.Cursor = 'Hand'
$box.AllowDrop = $true
$idleText = "Drop a fighter here`nor click to pick a file"

$kinds = New-Object Windows.Forms.Label
$kinds.Text = 'MUGEN fighters, 3D models (GLB) and shared character packs. ZIP, RAR, 7Z and whole folders are fine.'
$kinds.SetBounds(20,220,480,42)
$kinds.TextAlign = 'MiddleCenter'

# the label beside the fighter's name in the game
$gameLabel = New-Object Windows.Forms.Label
$gameLabel.Text = 'Game they come from'
$gameLabel.SetBounds(90,270,170,26)
$gameLabel.TextAlign = 'MiddleRight'
$game = New-Object Windows.Forms.ComboBox
$game.SetBounds(270,270,140,26)
$game.MaxLength = 12
$game.AccessibleName = 'Game they come from'
[void]$game.Items.AddRange(@('Automatic','KIU','KI3'))
$game.SelectedIndex = 0

$progress = New-Object Windows.Forms.ProgressBar
$progress.SetBounds(20,308,480,10)
$progress.Visible = $false

$status = New-Object Windows.Forms.Label
$status.SetBounds(20,326,480,84)
$status.TextAlign = 'MiddleCenter'
$status.Font = [Drawing.Font]::new('Segoe UI', 11)
$status.AccessibleRole = 'StatusBar'

function New-Link($text,$x,$width,$align) {
 $link = New-Object Windows.Forms.LinkLabel
 $link.Text = $text
 $link.SetBounds($x,428,$width,24)
 $link.TextAlign = $align
 $link.LinkColor = $soft
 $link.ActiveLinkColor = $gold
 $form.Controls.Add($link)
 $link
}

# the fighters of the installed Killer Instinct (2013)
$listTitle = New-Object Windows.Forms.Label
$listTitle.Text = 'Your Killer Instinct (2013)'
$listTitle.SetBounds(526,18,360,28)
$listTitle.Font = [Drawing.Font]::new('Segoe UI Semibold', 13)
$listTitle.ForeColor = [Drawing.Color]::White
$listHint = New-Object Windows.Forms.Label
$listHint.SetBounds(526,46,360,22)
$tiles = New-Object Windows.Forms.FlowLayoutPanel
$tiles.SetBounds(523,72,366,350)
$tiles.AutoScroll = $true
$tiles.Visible = $false
$noGame = New-Object Windows.Forms.Label
$noGame.SetBounds(526,72,354,150)
$tips = New-Object Windows.Forms.ToolTip
$form.Controls.AddRange(@($box,$kinds,$gameLabel,$game,$progress,$status,$listTitle,$listHint,$tiles,$noGame))
$folderLink = New-Link 'Pick a folder' 20 110 'MiddleLeft'
$packsLink = New-Link 'My fighters' 135 110 'MiddleCenter'
$detailsLink = New-Link 'Details' 250 90 'MiddleCenter'
$advancedLink = New-Link 'Advanced converter' 345 155 'MiddleRight'
$findLink = New-Link 'Find the game' 726 156 'MiddleRight'
$allLink = New-Link '' 523 195 'MiddleLeft'
$allLink.Visible = $false
# what one fighter takes, for the question before all of them are added (the average of six measured on a PC from 2017 with
# nothing else to do: 35 to 94 seconds and 71 to 405 MB, by the fighter's size and colors)
$each = @{ Minutes=1.1; Megabytes=190 }

# what is still to be added: files, folders, and "ki2013:sadira" for a fighter from the list
$queue = New-Object 'System.Collections.Generic.List[string]'
$job = @{ Process=$null; Stdout=$null; Stderr=$null; Name=''; Id=''; Log=''; Done=0; Added=@(); Notes=@(); Failed=@() }
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 300
# Game: the installation the list shows, and the one its fighters are read from; Late: who was added while the list was being read
$list = @{ Process=$null; Stdout=$null; Stderr=$null; Game=''; Tiles=@{}; Names=@{}; Added=@{}; Late=@{} }
$listTimer = New-Object Windows.Forms.Timer
$listTimer.Interval = 200
$noNode = "A part of the game's setup is missing (Node.js). Run KI Ultimate Setup again, then retry."

function Say($text,$color=$soft) {
 if ($job.Process -and $queue.Count) { $text += "`n$($queue.Count) more waiting" }
 $status.ForeColor = $color
 if ($status.Text -ne $text) { $status.Text = $text }
}
function Find-Node {
 $own = Join-Path $PSScriptRoot '..\..\runtime\node\node.exe'
 if (Test-Path -LiteralPath $own) { return (Resolve-Path -LiteralPath $own).Path }
 $found = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
 if ($found) { $found.Source }
}
function Read-Log($file) {
 if (!$file) { return '' }
 # an empty file reads as nothing at all, so quote it into a string
 try { "$(Get-Content -LiteralPath $file -Raw -Encoding UTF8 -ErrorAction Stop)" } catch { '' }
}
# runs tools/add-fighter.js; its output goes to files, which a timer reads while the window stays alive
function Start-Tool($into,$node,$values) {
 $into.Stdout = [IO.Path]::GetTempFileName()
 $into.Stderr = [IO.Path]::GetTempFileName()
 $into.Process = Start-Process -FilePath $node -ArgumentList ('"{0}" {1}' -f (Join-Path $PSScriptRoot 'add-fighter.js'), $values) -RedirectStandardOutput $into.Stdout -RedirectStandardError $into.Stderr -WindowStyle Hidden -PassThru
 # without this, Windows PowerShell loses the exit code
 $null = $into.Process.Handle
}
function Stop-Tool($from) {
 Remove-Item -LiteralPath $from.Stdout,$from.Stderr -ErrorAction SilentlyContinue
 $from.Process.Dispose()
 $from.Process = $null
}
# a trailing backslash would escape the closing quote
function Quote-Path($file) { '"' + $file.TrimEnd('\') + '"' }
function Last-Line($text) { ($text.Trim() -split "`r?`n")[-1] }

# a fighter in the list: free, waiting, working or added
function Set-Tile($id,$state) {
 $tile = $list.Tiles[$id]
 if (!$tile) { return }
 $name = $list.Names[$id]
 $tile.Tag = $state
 $tile.Text = $(if ($state -eq 'added') { [string][char]0x2713 + ' ' + $name } else { $name })
 # a long name in smaller letters, so that all of it is there
 foreach ($size in 9.5,9,8.5,8,7.5) {
  $tile.Font = [Drawing.Font]::new('Segoe UI', $size)
  if ([Windows.Forms.TextRenderer]::MeasureText($tile.Text, $tile.Font).Width -le $tile.Width - 10) { break }
 }
 $tile.BackColor = $(if ($state -eq 'working') { $gold } else { $panel })
 $tile.ForeColor = $(switch ($state) { 'working' { $ink } 'waiting' { $gold } 'added' { $good } default { [Drawing.Color]::White } })
 $tile.FlatAppearance.BorderColor = $(if ($state -eq 'waiting' -or $state -eq 'working') { $gold } else { $edge })
 $tip = $(switch ($state) { 'working' { 'Being added now' } 'waiting' { 'Waiting. Click to take off the list.' } 'added' { 'Already on character select' } default { 'Click to add to character select' } })
 $tips.SetToolTip($tile, $tip)
 $tile.AccessibleName = $name
 $tile.AccessibleDescription = $tip
 Set-AllLink
}
# one click for every fighter that is not there yet, or to take the waiting ones off again
function Set-AllLink {
 $free = @($tiles.Controls | Where-Object { $_.Tag -eq 'free' }).Count
 $waiting = @($tiles.Controls | Where-Object { $_.Tag -eq 'waiting' }).Count
 $allLink.Text = $(if ($waiting -gt 1) { "Take the $waiting waiting off the list" } else { "Add all $free" })
 $allLink.Visible = $waiting -gt 1 -or $free -gt 1
}
function Rest-Tile($id) { Set-Tile $id $(if ($list.Added[$id]) { 'added' } else { 'free' }) }
# a fighter of the list is on character select now, however they came: a click, a dropped PAK or a shared pack
function Set-Added($id) {
 $list.Added[$id] = $list.Late[$id] = $true
 if ($list.Tiles[$id] -and $list.Tiles[$id].Tag -eq 'free') { Rest-Tile $id }
}
$pick = {
 $id = $this.Name
 if ($this.Tag -eq 'working') { return }
 if ($this.Tag -eq 'waiting') { [void]$queue.Remove("ki2013:$id"); Rest-Tile $id; return }
 if ($this.Tag -eq 'added' -and [Windows.Forms.MessageBox]::Show($form, "$($list.Names[$id]) is already on character select. Add another copy?", $form.Text, 'YesNo', 'Question') -ne 'Yes') { return }
 Set-Tile $id 'waiting'
 Add-Fighters @("ki2013:$id")
}
function Show-NoGame($text) {
 $listHint.Text = ''
 $tiles.Visible = $allLink.Visible = $false
 $noGame.Text = $text
 $noGame.Visible = $true
}
# asks for the fighters of the installed game (folder: where the player says it is)
function Start-List($folder) {
 if ($list.Process) { return }
 $node = Find-Node
 if (!$node) { Show-NoGame $noNode; return }
 $listHint.Text = 'Looking for the game...'
 $list.Late.Clear()
 Start-Tool $list $node ('--ki2013' + $(if ($folder) { ' ' + (Quote-Path $folder) }))
 $listTimer.Start()
}
$listTimer.Add_Tick({
 if (!$list.Process.HasExited) { return }
 $listTimer.Stop()
 $code = $list.Process.ExitCode
 $text = Read-Log $list.Stdout
 $errors = Read-Log $list.Stderr
 Stop-Tool $list
 if ($code -ne 0) { Show-NoGame $(if ($errors.Trim()) { Last-Line $errors } else { 'The fighters could not be read.' }); return }
 $found = (Last-Line $text) | ConvertFrom-Json
 if (!$found.game) {
  Show-NoGame "It was not found on this PC.`n`nIf you own it, install it with the Xbox app or Steam and open this window again. Its fighters show up here, and one click adds them.`n`nInstalled somewhere else? Select Find the game."
  return
 }
 $noGame.Visible = $false
 $list.Game = [string]$found.game
 $listHint.Text = 'Click a fighter to add them. Several at once are fine.'
 $tips.SetToolTip($listTitle, $list.Game)
 $tiles.SuspendLayout()
 $tiles.Controls.Clear()
 $list.Tiles.Clear()
 foreach ($fighter in $found.fighters) {
  $id = [string]$fighter.id
  $tile = New-Object Windows.Forms.Button
  $tile.Name = $id
  $tile.Size = [Drawing.Size]::new(116,29)
  $tile.Margin = [Windows.Forms.Padding]::new(3)
  $tile.FlatStyle = 'Flat'
  $tile.Cursor = 'Hand'
  $tile.UseMnemonic = $false
  $tile.Add_Click($pick)
  $list.Tiles[$id] = $tile
  $list.Names[$id] = [string]$fighter.name
  $list.Added[$id] = [bool]$fighter.added -or [bool]$list.Late[$id]
  $tiles.Controls.Add($tile)
  if ($job.Id -eq $id) { Set-Tile $id 'working' } elseif ($queue.Contains("ki2013:$id")) { Set-Tile $id 'waiting' } else { Rest-Tile $id }
 }
 $tiles.ResumeLayout()
 $tiles.Visible = $true
})

function Add-Fighters([string[]]$files) {
 if (!$job.Process -and !$queue.Count) { $job.Done = 0; $job.Added = @(); $job.Notes = @(); $job.Failed = @(); $job.Log = '' }
 # a fighter's PAKs (SPLIT_CHAR_JAGO, JAGO1, JAGO2) are one fighter
 $parts = @{}
 foreach ($file in $files) {
  if (!$file) { continue }
  if ($file -match '^(.*[\\/]SPLIT_CHAR_[A-Z_]+?)\d*\.pak$') { if ($parts[$Matches[1]]) { continue }; $parts[$Matches[1]] = $true }
  $queue.Add($file)
 }
 if (!$job.Process) { Start-Next }
}
function Start-Next {
 if (!$queue.Count) { Show-Result; return }
 $file = $queue[0]
 $queue.RemoveAt(0)
 $job.Id = $(if ($file -match '^ki2013:(\w+)$') { $Matches[1] } else { '' })
 $job.Name = $(if ($job.Id) { $list.Names[$job.Id] } else { Split-Path $file -Leaf })
 $node = Find-Node
 if (!$node) {
  $job.Failed += $noNode
  $queue.Clear(); Show-Result; return
 }
 if ($job.Id) { Set-Tile $job.Id 'working' }
 # more can be dropped or clicked meanwhile: they wait their turn
 $advancedLink.Enabled = $game.Enabled = $false
 $box.Text = $(if ($job.Done -or $queue.Count) { "Working on $($job.Done + 1) of $($job.Done + 1 + $queue.Count)" } else { 'Working...' }) + "`nYou can drop more here"
 $progress.Style = 'Marquee'
 $progress.Visible = $true
 Say "Adding $($job.Name)"
 $values = Quote-Path $file
 # Automatic: KI3 for a KI (2013) fighter, KIU for the rest
 $origin = ($game.Text -replace '[^\w .+-]','').Trim()
 if ($origin -and $origin -ne 'Automatic') { $values += ' --game "' + $origin + '"' }
 if ($job.Id) { $values += ' --from ' + (Quote-Path $list.Game) }
 Start-Tool $job $node $values
 $timer.Start()
}
# the tool's own progress lines, in plain words
function Show-Progress($text) {
 $draw = [regex]::Matches($text, 'Rendering (\d+) / (\d+) poses')
 $export = [regex]::Matches($text, '(?m)^EXPORT (\d+)')
 if ($text -match 'Writing playable') { $progress.Style = 'Marquee'; Say "Almost done with $($job.Name)" }
 elseif ($draw.Count) {
  $n = $draw[$draw.Count-1].Groups
  $percent = [int][Math]::Min(100,100*[double]$n[1].Value/[Math]::Max(1,[double]$n[2].Value))
  $progress.Style = 'Continuous'
  $progress.Value = $percent
  Say "Drawing every pose of $($job.Name): $percent%"
 }
 elseif ($text -match 'Loading model') { $progress.Style = 'Marquee'; Say "Loading the 3D model of $($job.Name)" }
 elseif ($text -match '(?m)^EXPORTED') { $progress.Style = 'Marquee'; Say "Working out the moves of $($job.Name)" }
 elseif ($export.Count) {
  $percent = [int][Math]::Min(100,[double]$export[$export.Count-1].Groups[1].Value)
  $progress.Style = 'Continuous'
  $progress.Value = $percent
  Say "Reading $($job.Name) from your Killer Instinct (2013): $percent%"
 }
 elseif ($text -match 'Unpacking') { Say "Unpacking $($job.Name)" }
}
function Show-Result {
 $advancedLink.Enabled = $game.Enabled = $true
 $box.Text = $idleText
 $progress.Visible = $false
 $job.Id = ''
 $text = ''
 if ($job.Added.Count -eq 1) { $text = "$($job.Added[0]) is ready! Find them on the bottom row of Ultimate character select. $($job.Notes[0])".Trim() }
 elseif ($job.Added.Count) { $text = "$($job.Added.Count) fighters are ready! Find them on the bottom row of Ultimate character select." }
 $failed = $(if ($job.Failed.Count -gt 1) { "$($job.Failed.Count) could not be added. Details shows why." } else { $job.Failed[0] })
 if ($job.Failed.Count) { Say (@($text) + $failed | Where-Object { $_ } | Out-String).Trim() $bad }
 else { Say $text $good; $box.Text = "Drop another fighter here`nor go back to the game" }
}
$timer.Add_Tick({
 $done = $job.Process.HasExited
 $text = Read-Log $job.Stdout
 if (!$done) { Show-Progress $text; return }
 $timer.Stop()
 $code = $job.Process.ExitCode
 $errors = (Read-Log $job.Stderr).Trim()
 $again = $text -match '(?m)^GAME\t'
 $job.Log += "== $($job.Name)`r`n" + ($text + $errors).Trim().Replace("`r",'').Replace("`n","`r`n") + "`r`n`r`n"
 foreach ($line in $text -split "`r?`n") {
  if (!$line.StartsWith("ADDED`t")) { continue }
  $part = $line.Split("`t")
  $job.Added += $part[1]
  $job.Notes += [string]$part[3]
  if ($part[4]) { Set-Added $part[4] }
 }
 if ($code -ne 0) { $job.Failed += $(if ($errors) { Last-Line $errors } else { "$($job.Name) could not be added. Details shows why." }) }
 if ($job.Id) { Rest-Tile $job.Id }
 Stop-Tool $job
 $job.Done++
 # the player dropped the installed game itself
 if ($again) { Start-List }
 Start-Next
})

$box.Add_Click({
 $dialog = New-Object Windows.Forms.OpenFileDialog
 try {
  $dialog.Title = 'Pick a fighter'
  $dialog.Multiselect = $true
  $dialog.Filter = 'Fighters|*.zip;*.rar;*.7z;*.def;*.glb;*.gltf;*.pak;pack.json|All files|*.*'
  if ($dialog.ShowDialog($form) -eq 'OK') { Add-Fighters $dialog.FileNames }
 } finally { $dialog.Dispose() }
})
$folderLink.Add_LinkClicked({
 $dialog = New-Object Windows.Forms.FolderBrowserDialog
 try {
  $dialog.Description = 'Pick the fighter''s folder'
  if ($dialog.ShowDialog($form) -eq 'OK') { Add-Fighters @($dialog.SelectedPath) }
 } finally { $dialog.Dispose() }
})
$allLink.Add_LinkClicked({
 $waiting = @($tiles.Controls | Where-Object { $_.Tag -eq 'waiting' })
 if ($waiting.Count -gt 1) { foreach ($tile in $waiting) { [void]$queue.Remove("ki2013:$($tile.Name)"); Rest-Tile $tile.Name }; return }
 $free = @($tiles.Controls | Where-Object { $_.Tag -eq 'free' })
 $time = $(if ($free.Count * $each.Minutes -lt 60) { "$([int]($free.Count * $each.Minutes)) minutes" } else { "$([math]::Round($free.Count * $each.Minutes / 60, 1)) hours" })
 $space = [math]::Max(0.1, [math]::Round($free.Count * $each.Megabytes / 1024, 1))
 $ask = "Add all $($free.Count) fighters? This takes about $time and $space GB of disk space.`n`nThey are added one by one, and you can play in the meantime."
 if ([Windows.Forms.MessageBox]::Show($form, $ask, $form.Text, 'YesNo', 'Question') -ne 'Yes') { return }
 foreach ($tile in $free) { Set-Tile $tile.Name 'waiting' }
 Add-Fighters @($free | ForEach-Object { "ki2013:$($_.Name)" })
})
$findLink.Add_LinkClicked({
 $dialog = New-Object Windows.Forms.FolderBrowserDialog
 try {
  $dialog.Description = 'Pick the folder Killer Instinct (2013) is installed in'
  if ($dialog.ShowDialog($form) -eq 'OK') { Start-List $dialog.SelectedPath }
 } finally { $dialog.Dispose() }
})
$packsLink.Add_LinkClicked({ [void][IO.Directory]::CreateDirectory($packs); Start-Process explorer.exe ('"' + $packs + '"') })
$detailsLink.Add_LinkClicked({
 $view = New-Object Windows.Forms.Form
 $view.Text = 'Details'
 $view.TopMost = $true
 $view.StartPosition = 'CenterParent'
 $view.ClientSize = [Drawing.Size]::new(640,360)
 $log = New-Object Windows.Forms.TextBox
 $log.Multiline = $true; $log.ReadOnly = $true; $log.ScrollBars = 'Both'; $log.WordWrap = $false; $log.Dock = 'Fill'
 $log.Text = $(if ($job.Log -or $job.Process) { $job.Log + (Read-Log $(if ($job.Process) { $job.Stdout })) } else { 'Nothing has been added yet.' })
 $log.Select(0,0)
 $view.Controls.Add($log)
 try { [void]$view.ShowDialog($form) } finally { $view.Dispose() }
})
$advancedLink.Add_LinkClicked({
 $powershell = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
 # CreateNoWindow hides only the console; -WindowStyle Hidden would hide the converter's own window too
 $start = New-Object Diagnostics.ProcessStartInfo $powershell, ('-NoProfile -STA -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'convert-custom-fighter.ps1') + '"')
 $start.UseShellExecute = $false
 $start.CreateNoWindow = $true
 [void][Diagnostics.Process]::Start($start)
 $form.Close()
})
$enter = { param($control,$drag) if ($drag.Data.GetDataPresent([Windows.Forms.DataFormats]::FileDrop)) { $drag.Effect = 'Copy'; $box.BackColor = [Drawing.Color]::FromArgb(58,52,34) } }
$leave = { $box.BackColor = $panel }
$drop = { param($control,$drag) $box.BackColor = $panel; Add-Fighters @($drag.Data.GetData([Windows.Forms.DataFormats]::FileDrop)) }
foreach ($target in @($form,$box)) { $target.Add_DragEnter($enter); $target.Add_DragLeave($leave); $target.Add_DragDrop($drop) }
$form.Add_FormClosing({ param($control,$closing)
 if ($job.Process -and !$job.Process.HasExited) { $closing.Cancel = $true; Say "Still adding $($job.Name). You can close this window when it is done." $gold }
})
$form.Add_Shown({ $form.WindowState = 'Normal'; $form.Activate(); Start-List; if ($Source) { Add-Fighters @($Source) } })
$box.Text = $idleText
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $listTimer.Dispose(); $form.Dispose() }
