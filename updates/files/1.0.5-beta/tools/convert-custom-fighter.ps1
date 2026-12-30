# Local GUI for baking original fighter art into an Ultimate-compatible KI2 pack.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'custom-fighter-builders.ps1')
$builderWorkspace = Join-Path ([IO.Path]::GetTempPath()) ('ki-fighter-builder-' + [guid]::NewGuid().ToString('N'))
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object Windows.Forms.Form
$form.Text = 'KI Ultimate Fighter Importer'
$form.StartPosition = 'CenterScreen'
$form.AllowDrop = $true
$form.ClientSize = [Drawing.Size]::new(690, 700)
$form.MinimumSize = [Drawing.Size]::new(706, 739)
$form.Font = [Drawing.Font]::new('Segoe UI', 10)

$inputs = [ordered]@{
 'Config (optional)' = 'JSON files (*.json)|*.json'
 'Model' = 'GLB model (*.glb)|*.glb'
 'Animation map' = 'JSON files (*.json)|*.json'
 'Portrait' = 'Images (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp'
 'Move data' = 'JSON files (*.json)|*.json'
 'Collision data' = 'JSON files (*.json)|*.json'
 'Audio cue map' = 'JSON files (*.json)|*.json'
}
$fields = [ordered]@{}
$nameLabel = New-Object Windows.Forms.Label
$nameLabel.Text = 'Fighter name'
$nameLabel.SetBounds(16,22,116,28)
$fighterName = New-Object Windows.Forms.TextBox
$fighterName.SetBounds(136,18,220,28)
$baseLabel = New-Object Windows.Forms.Label
$baseLabel.Text = 'KI2 base'
$baseLabel.SetBounds(382,22,74,28)
$base = New-Object Windows.Forms.ComboBox
$base.DropDownStyle = 'DropDownList'
$base.SetBounds(459,18,215,28)
$base.Anchor = 'Top, Left, Right'
$bases = [ordered]@{ 'Combo'='combo'; 'Fulgore'='fulgore'; 'Gargos'='gargos'; 'Glacius'='glacius'; 'Jago'='jago'; 'Kim Wu'='kimwu'; 'Maya'='maya'; 'Orchid'='orchid'; 'Sabrewulf'='sabrewulf'; 'Spinal'='spinal'; 'Tusk'='tusk' }
[void]$base.Items.AddRange([object[]]@($bases.Keys))
$form.Controls.AddRange(@($nameLabel,$fighterName,$baseLabel,$base))
$useConfigFile = New-Object Windows.Forms.CheckBox
$useConfigFile.Text = 'Use config file'
$useConfigFile.SetBounds(16,65,119,30)
$form.Controls.Add($useConfigFile)
function Read-FighterConfig($filename) {
 $data = Get-Content -LiteralPath $filename -Raw -Encoding UTF8 | ConvertFrom-Json
 if ($data.fighter) { $identity = $data.fighter }
 elseif ($data.id -or $data.gameplayId) { $identity = $data }
 elseif ($null -ne $data.entries) { throw 'This is an animation map. Select it under Animation map.' }
 elseif ($null -ne $data.moves) { throw 'This is move data. Select it under Move data.' }
 elseif ($null -ne $data.frames) { throw 'This is collision data. Select it under Collision data.' }
 elseif ($null -ne $data.cues) { throw 'This is an audio cue map. Select it under Audio cue map.' }
 else { throw 'Choose a fighter config containing name, id and gameplayId, or turn off Use config file.' }
 if ($identity.name -isnot [string] -or !$identity.name.Trim()) { throw 'The fighter config needs a display name.' }
 if ($identity.id -cnotmatch '^ultimate_[a-z0-9_]+$') { throw 'The fighter config ID must look like ultimate_my_fighter.' }
 if ($identity.gameplayId -cnotin @($bases.Values | ForEach-Object { 'ki2_' + $_ })) { throw 'Choose a valid KI2 base ID in the config, such as ki2_jago.' }
}
function Confirm-AnimationMap($filename) {
 $data = Get-Content -LiteralPath $filename -Raw -Encoding UTF8 | ConvertFrom-Json
 $rows = if ($data.entries) { $data.entries } else { $data }
 $first = @($rows)[0]
 if ($first.key -cnotmatch '^(main|custom|[0-9]+):[0-9]+:[0-9]+$') {
  if ($first.move -or $first.frame_data) {
   throw 'This JSON contains move or frame data. Use Clear Map to bake a preview from embedded GLB clips.'
  }
  throw 'An Ultimate animation map needs entries with key, action and pose_times. Use Clear Map for an automatic preview.'
 }
}
$y = 66
foreach ($entry in $inputs.GetEnumerator()) {
 $label = New-Object Windows.Forms.Label
 $label.Text = $entry.Key
 $label.SetBounds(16,$y+4,116,28)
 $box = New-Object Windows.Forms.TextBox
 $box.SetBounds(136,$y,393,28)
 $box.Anchor = 'Top, Left, Right'
 $fields[$entry.Key] = $box
 $button = New-Object Windows.Forms.Button
 $button.Text = if ($entry.Key -eq 'Config (optional)') { 'Locate Config' } else { 'Locate ' + $entry.Key }
 $button.SetBounds(537,$y,137,29)
 $button.Anchor = 'Top, Right'
 $isConfig = $entry.Key -eq 'Config (optional)'
 if ($isConfig) {
  $label.Visible = $false
  $box.ReadOnly = $true
  $configPicker = $button
 }
 if ($entry.Key -eq 'Animation map') {
  $box.Width = 286
  $clearMap = New-Object Windows.Forms.Button
  $clearMap.Text = 'Clear Map'
  $clearMap.SetBounds(430,$y,99,29)
  $clearMap.Anchor = 'Top, Right'
  $clearMap.Add_Click({ $fields['Animation map'].Clear() })
  $form.Controls.Add($clearMap)
 }
 if ($entry.Key -in @('Move data','Audio cue map')) {
  $box.Width = 286
  $builder = New-Object Windows.Forms.Button
  $builder.Text = if ($entry.Key -eq 'Move data') { 'Build Moves' } else { 'Build Cues' }
  $builder.Tag = $entry.Key -eq 'Audio cue map'
  $builder.SetBounds(430,$y,99,29)
  $builder.Anchor = 'Top, Right'
  $builder.Add_Click({ param($sender,$eventArgs) Show-FighterBuilder $sender.Tag })
  $form.Controls.Add($builder)
 }
 $button.Tag = @{ Box=$box; Filter=$entry.Value; IsConfig=$isConfig; Field=$entry.Key }
 $button.Add_Click({
  param($sender,$eventArgs)
  $dialog = New-Object Windows.Forms.OpenFileDialog
  try {
   $dialog.Filter = $sender.Tag.Filter
   if ($dialog.ShowDialog($form) -eq 'OK') {
    if ($sender.Tag.IsConfig) { Read-FighterConfig $dialog.FileName }
    if ($sender.Tag.Field -eq 'Animation map') { Confirm-AnimationMap $dialog.FileName }
    if ($sender.Tag.Field -eq 'Move data') {
     $data = Get-Content -LiteralPath $dialog.FileName -Raw -Encoding UTF8 | ConvertFrom-Json
     if ($data.version -ne 1 -or $data.moves -isnot [array] -or !$data.moves.Count) {
      throw 'Move data must be an Ultimate JSON object with version 1 and a non-empty moves array. Use Bake Preview to skip optional data.'
     }
    }
    $sender.Tag.Box.Text = $dialog.FileName
   }
  } catch {
   [void][Windows.Forms.MessageBox]::Show($form, $_.Exception.Message, ('Choose ' + $sender.Tag.Field))
  } finally { $dialog.Dispose() }
 })
 $form.Controls.AddRange(@($label,$box,$button))
 $y += 40
}
$label = New-Object Windows.Forms.Label
$label.Text = 'New pack folder'
$label.SetBounds(16,350,118,28)
$folder = New-Object Windows.Forms.TextBox
$folder.SetBounds(136,346,282,28)
$folder.Anchor = 'Top, Left, Right'
$run = New-Object Windows.Forms.Button
$run.Text = 'Run'
$run.SetBounds(537,345,137,30)
$preview = New-Object Windows.Forms.Button
$preview.Text = 'Bake Preview'
$preview.SetBounds(426,345,103,30)
$preview.Anchor = 'Top, Right'
$run.Anchor = 'Top, Right'
$hint = New-Object Windows.Forms.Label
$hint.Text = 'Bake Preview uses embedded GLB clips. Run also validates and imports any optional files you selected.'
$hint.SetBounds(16,386,370,48)
$hint.Anchor = 'Top, Left, Right'
$progress = New-Object Windows.Forms.ProgressBar
$progress.SetBounds(16,480,658,17)
$progress.Anchor = 'Top, Left, Right'
$log = New-Object Windows.Forms.TextBox
$log.Multiline = $true
$log.ReadOnly = $true
$log.ScrollBars = 'Vertical'
$log.SetBounds(16,509,658,163)
$log.Anchor = 'Top, Bottom, Left, Right'
$mugen = New-Object Windows.Forms.Button
$mugen.Text = 'Import MUGEN'
$mugen.SetBounds(537,386,137,30)
$mugen.Anchor = 'Top, Right'
$mugen.Add_Click({ Show-MugenImporter })
$ki2013 = New-Object Windows.Forms.Button
$ki2013.Text = 'Import KI 2013'
$ki2013.SetBounds(394,386,137,30)
$ki2013.Anchor = 'Top, Right'
# Fills every field from a KI (2013) export folder: <name>.glb, <name>.json, <name>.png and Char_<name>.bnk with its _wav folder.
$ki2013.Add_Click({
 $picker = New-Object Windows.Forms.FolderBrowserDialog
 try {
  $picker.Description = 'Choose the KI (2013) export folder containing the GLB, move export JSON and sound bank'
  if ($picker.ShowDialog($form) -ne 'OK') { return }
  $source = $picker.SelectedPath
  $out = Join-Path $source 'ultimate-import'
  $node = (Get-Command node -ErrorAction Stop).Source
  $ErrorActionPreference = 'Continue'
  $message = (& $node (Join-Path $PSScriptRoot 'import-ki2013-fighter.js') $source --out $out 2>&1) -join "`r`n"
  $ErrorActionPreference = 'Stop'
  $log.Text = $message
  if ($LASTEXITCODE -ne 0) { return }
  $glb = @(Get-ChildItem -LiteralPath $source -Filter *.glb)[0]
  $name = $glb.BaseName
  $useConfigFile.Checked = $true
  $fields['Config (optional)'].Text = Join-Path $out 'fighter.json'
  $fields['Model'].Text = $glb.FullName
  $fields['Animation map'].Text = Join-Path $out 'animations.json'
  $fields['Move data'].Text = if (Test-Path -LiteralPath (Join-Path $out 'moves.json')) { Join-Path $out 'moves.json' } else { '' }
  $fields['Audio cue map'].Text = if (Test-Path -LiteralPath (Join-Path $out 'audio-cues.json')) { Join-Path $out 'audio-cues.json' } else { '' }
  $portrait = @(Get-ChildItem -LiteralPath $source | Where-Object { $_.BaseName -eq $name -and $_.Extension -match '^\.(png|jpe?g|webp)$' })[0]
  if ($portrait) { $fields['Portrait'].Text = $portrait.FullName }
  $folder.Text = [regex]::Replace($name.ToLowerInvariant(), '[^a-z0-9 _-]+', '_')
  $log.AppendText("`r`nFields filled. Select Run to bake the pack.")
 } catch { $log.Text = $_.Exception.Message }
 finally { $picker.Dispose() }
})
$quick = New-Object Windows.Forms.Button
$quick.Text = 'Quick Import File'
$quick.SetBounds(16,437,174,32)
$quickFolder = New-Object Windows.Forms.Button
$quickFolder.Text = 'Quick Import Folder'
$quickFolder.SetBounds(198,437,176,32)
$extractPak = New-Object Windows.Forms.Button
$extractPak.Text = 'Extract KI 2013 PAK'
$extractPak.SetBounds(382,437,176,32)
$extractPak.Add_Click({
 try {
  $source = Open-BuilderFile $form 'Choose a KI 2013 PAK' 'KI 2013 archive (*.pak)|*.pak'
  if (!$source) { return }
  $program = (Get-Command node -CommandType Application -ErrorAction Stop).Source
  $target = Join-Path ([IO.Path]::GetDirectoryName($source)) ([IO.Path]::GetFileNameWithoutExtension($source) + '-extracted')
  Start-ConverterProcess $program @((Join-Path $PSScriptRoot 'ki2013/extract-pak.js'), $source, $target)
 } catch { $log.Text = $_.Exception.Message }
})
function Start-QuickImport([string]$source) {
 if (!$source) { return }
 try {
  $program = (Get-Command node -CommandType Application -ErrorAction Stop).Source
  $argsForImport = @((Join-Path $PSScriptRoot 'import-character.js'), $source)
  if ($folder.Text.Trim()) { $argsForImport += @('--folder', $folder.Text.Trim()) }
  if ($fighterName.Text.Trim()) { $argsForImport += @('--name', $fighterName.Text.Trim()) }
  if ($base.SelectedIndex -ge 0) { $argsForImport += @('--base', $bases[$base.SelectedItem]) }
  if ($fields['Portrait'].Text.Trim()) { $argsForImport += @('--portrait', $fields['Portrait'].Text.Trim()) }
  Start-ConverterProcess $program $argsForImport
 } catch { $log.Text = $_.Exception.Message }
}
$quick.Add_Click({
 $source = Open-BuilderFile $form 'Choose a fighter file' 'Fighter files (*.def;*.zip;*.pak;*.glb;*.gltf)|*.def;*.zip;*.pak;*.glb;*.gltf'
 Start-QuickImport $source
})
$quickFolder.Add_Click({
 $picker = New-Object Windows.Forms.FolderBrowserDialog
 try {
  $picker.Description = 'Choose one character folder'
  if ($picker.ShowDialog($form) -eq 'OK') { Start-QuickImport $picker.SelectedPath }
 } finally { $picker.Dispose() }
})
$dropHint = New-Object Windows.Forms.Label
$dropHint.Text = 'Drop a fighter file or folder here to import.'
$dropHint.SetBounds(16,675,640,21)
$dropHint.Anchor = 'Bottom, Left, Right'
$form.Add_DragEnter({
 param($sender,$eventArgs)
 if (!$job.Process -and $eventArgs.Data.GetDataPresent([Windows.Forms.DataFormats]::FileDrop)) {
  $eventArgs.Effect = [Windows.Forms.DragDropEffects]::Copy
 }
})
$form.Add_DragDrop({
 param($sender,$eventArgs)
 if ($job.Process) { return }
 $sources = @($eventArgs.Data.GetData([Windows.Forms.DataFormats]::FileDrop))
 if ($sources.Count -eq 1) { Start-QuickImport $sources[0] }
 else { $log.Text = 'Drop one fighter file or folder at a time.' }
})
$form.Controls.AddRange(@($quick,$quickFolder,$extractPak,$dropHint))
$form.Controls.AddRange(@($label,$folder,$preview,$run,$hint,$progress,$log,$mugen,$ki2013))

$optionalInputs = @('Config (optional)','Animation map','Move data','Collision data','Audio cue map')
$job = @{ Process=$null; Stdout=$null; Stderr=$null; Config=$null }
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 400
function Update-Run {
 $useConfig = $useConfigFile.Checked
 $fields['Config (optional)'].Enabled = $useConfig
 $configPicker.Enabled = $useConfig
 $fighterName.Enabled = !$useConfig
 $base.Enabled = !$useConfig
 $mugen.Enabled = !$job.Process
 $ki2013.Enabled = !$job.Process
 $quick.Enabled = $quickFolder.Enabled = $extractPak.Enabled = !$job.Process
 $preview.Enabled = !$job.Process -and ((!$useConfig -and $fighterName.Text.Trim() -and $base.SelectedIndex -ge 0) -or ($useConfig -and [IO.File]::Exists($fields['Config (optional)'].Text))) -and ($folder.Text.Trim() -match '^[a-z0-9][a-z0-9 _-]{0,63}$') -and
  [IO.File]::Exists($fields['Model'].Text.Trim()) -and [IO.File]::Exists($fields['Portrait'].Text.Trim())
 $run.Enabled = $preview.Enabled -and
  @($optionalInputs | Where-Object { $_ -ne 'Config (optional)' -and $fields[$_].Text.Trim() -and ![IO.File]::Exists($fields[$_].Text.Trim()) }).Count -eq 0
}
foreach ($field in $fields.Values) { $field.Add_TextChanged({ Update-Run }) }
$folder.Add_TextChanged({ Update-Run })
$fighterName.Add_TextChanged({ Update-Run })
$base.Add_SelectedIndexChanged({ Update-Run })
$useConfigFile.Add_CheckedChanged({ Update-Run })
function Start-Bake([bool]$previewOnly) {
 try {
  $node = (Get-Command node -ErrorAction Stop).Source
  $script = Join-Path $PSScriptRoot 'bake-santa-jago-sprites.js'
  if ($useConfigFile.Checked) {
   $config = $fields['Config (optional)'].Text
   Read-FighterConfig $config
  } else {
   $id = [regex]::Replace($folder.Text.Trim().ToLowerInvariant(), '[^a-z0-9]+', '_').TrimEnd('_')
   $identity = @{ fighter = @{ id = 'ultimate_' + $id; name = $fighterName.Text.Trim(); gameplayId = 'ki2_' + $bases[$base.SelectedItem] } }
   $config = $job.Config = [IO.Path]::GetTempFileName()
   [IO.File]::WriteAllText($config, ($identity | ConvertTo-Json -Depth 4))
  }
  $animations = $fields['Animation map'].Text.Trim()
  if ($previewOnly -or !$animations) { $animations = '--auto' }
  $values = @($script,'--custom',$config,$fields['Model'].Text.Trim(),$animations,$fields['Portrait'].Text.Trim(),$folder.Text.Trim())
  if (!$previewOnly) {
   if ($fields['Move data'].Text.Trim()) { $values += $fields['Move data'].Text.Trim() }
   if ($fields['Collision data'].Text.Trim()) { $values += @('--collision',$fields['Collision data'].Text.Trim()) }
   if ($fields['Audio cue map'].Text.Trim()) { $values += @('--audio-cues',$fields['Audio cue map'].Text.Trim()) }
  }
  Start-ConverterProcess $node $values
 } catch {
  $log.Text = $_.Exception.Message
  if (!$job.Process) { Clear-JobFiles }
 }
}
function Start-ConverterProcess([string]$program,[string[]]$values) {
  $arguments = ($values | ForEach-Object { '"' + $_ + '"' }) -join ' '
  $log.Text = 'Starting converter…'
  $job.Stdout = [IO.Path]::GetTempFileName()
  $job.Stderr = [IO.Path]::GetTempFileName()
  $job.Process = Start-Process -FilePath $program -ArgumentList $arguments -RedirectStandardOutput $job.Stdout -RedirectStandardError $job.Stderr -WindowStyle Hidden -PassThru
  $progress.Style = 'Marquee'
  $timer.Start()
  Update-Run
}
$run.Add_Click({ Start-Bake $false })
$preview.Add_Click({ Start-Bake $true })
function Clear-JobFiles {
 foreach ($key in @('Stdout','Stderr','Config')) {
  if ($job[$key]) { Remove-Item -LiteralPath $job[$key] -ErrorAction SilentlyContinue; $job[$key] = $null }
 }
}
$timer.Add_Tick({
 $finished = $job.Process.HasExited
 $message = Get-Content -LiteralPath $job.Stdout -Raw -ErrorAction SilentlyContinue
 if ($finished) {
  $timer.Stop()
  $progress.Style = 'Continuous'
  if ($job.Process.ExitCode -eq 0) { $progress.Value = 100 }
  else { $progress.Value = 0; $message += Get-Content -LiteralPath $job.Stderr -Raw -ErrorAction SilentlyContinue }
  Clear-JobFiles
  $job.Process.Dispose()
  $job.Process = $null
  Update-Run
 }
 if ($message -and $message -ne $log.Text) {
  $log.Text = $message
  $log.SelectionStart = $log.TextLength
  $log.ScrollToCaret()
 }
})
$form.Add_FormClosing({ param($sender,$eventArgs) if ($job.Process -and !$job.Process.HasExited) { $eventArgs.Cancel = $true } })
Update-Run
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }
