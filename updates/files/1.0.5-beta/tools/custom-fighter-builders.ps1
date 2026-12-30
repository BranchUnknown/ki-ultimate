# Importer dialogs for generating validated metadata from normal file pickers.
function Open-BuilderFile($owner,$title,$filter,[bool]$multiple=$false) {
 $dialog = New-Object Windows.Forms.OpenFileDialog
 try {
  $dialog.Title=$title
  $dialog.Filter=$filter
  $dialog.Multiselect=$multiple
  if ($dialog.ShowDialog($owner) -eq 'OK') { $dialog.FileNames }
 } finally { $dialog.Dispose() }
}
function Invoke-Builder([string[]]$arguments) {
 $node=(Get-Command node -ErrorAction Stop).Source
 $ErrorActionPreference='Continue'
 $message=(& $node (Join-Path $PSScriptRoot 'custom-fighter-builder.js') @arguments 2>&1) -join "`n"
 if ($LASTEXITCODE -ne 0) { throw $message }
 ConvertFrom-Json -InputObject $message
}
function New-BuilderJob($data) {
 $directory=Join-Path $builderWorkspace ([guid]::NewGuid().ToString('N'))
 [void][IO.Directory]::CreateDirectory($directory)
 $request=Join-Path $directory 'request.json'
 [IO.File]::WriteAllText($request,(ConvertTo-Json -InputObject $data -Depth 10))
 $request
}
function Add-BuilderColumn($grid,$title,$width,$choices=$null) {
 if ($choices) {
  $column=New-Object Windows.Forms.DataGridViewComboBoxColumn
  # Bind plain .NET strings so committing the displayed choice always resolves to a cell value.
  $options=New-Object System.Data.DataTable
  [void]$options.Columns.Add('Text',[string])
  $seen=New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
  foreach ($choice in $choices) {
   $label=[string]$choice
   if ($seen.Add($label)) { [void]$options.Rows.Add([object[]]@($label)) }
  }
  $column.DisplayMember='Text'
  $column.ValueMember='Text'
  $column.ValueType=[string]
  $column.DataSource=$options
 } else { $column=New-Object Windows.Forms.DataGridViewTextBoxColumn }
 $column.HeaderText=$title
 $column.Width=$width
 $column.SortMode='NotSortable'
 [void]$grid.Columns.Add($column)
}
function Show-FighterBuilder([bool]$audio) {
 try {
  $model=$fields['Model'].Text.Trim()
  if (!$audio) {
   if (![IO.File]::Exists($model)) { throw 'Choose your GLB in the main converter first.' }
   $source=Open-BuilderFile $form 'Choose your exported move JSON' 'JSON files (*.json)|*.json'
   if (!$source) { return }
   $rows=Get-Content -LiteralPath $source -Raw -Encoding UTF8 | ConvertFrom-Json
   $rows=@($rows)
   if (!$rows.Count -or !$rows[0].move) { throw 'Choose a move export containing named move records.' }
   $clips=@(Invoke-Builder @('clips',$model))
   if (!$clips.Count) { throw 'The GLB has no embedded clips.' }
   $moves=for ($i=0;$i -lt $rows.Count;$i++) { "$($i+1) - $($rows[$i].move)" }
  }
  $window=New-Object Windows.Forms.Form
  $window.Text=if ($audio) { 'Build Audio Cues' } else { 'Convert Exported Moves' }
  $window.StartPosition='CenterParent'
  $window.ClientSize=[Drawing.Size]::new(934,490)
  $window.MinimumSize=$window.Size
  $window.Font=$form.Font
  $hint=New-Object Windows.Forms.Label
  $hint.SetBounds(16,12,902,48)
  $hint.Text=if ($audio) {
   'Add WAV or OGG clips. Enter the KI2 base Move number from the Dojo readout and choose when each clip plays. Frame cues also use the Animation and Frame numbers.'
  } else {
   'Choose an idle clip. For each move, match the export and GLB clip to the KI2 base Animation number shown in Dojo. Type the command with spaces, for example D DF F QP.'
  }
  $grid=New-Object Windows.Forms.DataGridView
  $grid.SetBounds(16,100,902,314)
  $grid.Anchor='Top, Bottom, Left, Right'
  $grid.AllowUserToAddRows=$false
  $grid.RowHeadersVisible=$false
  $grid.MultiSelect=$false
  $add=New-Object Windows.Forms.Button
  $add.SetBounds(16,64,120,28)
  $remove=New-Object Windows.Forms.Button
  $remove.Text='Remove Row'
  $remove.SetBounds(146,64,120,28)
  $remove.Add_Click({ if ($grid.CurrentRow) { $grid.Rows.Remove($grid.CurrentRow) } })
  $apply=New-Object Windows.Forms.Button
  $apply.Text='Use in Converter'
  $apply.SetBounds(763,432,155,34)
  $apply.Anchor='Bottom, Right'
  $status=New-Object Windows.Forms.Label
  $status.SetBounds(16,425,730,58)
  $status.Anchor='Bottom, Left, Right'
  $window.Controls.AddRange(@($hint,$grid,$add,$remove,$apply,$status))
  $grid.Add_DataError({
   param($sender,$eventArgs)
   $eventArgs.ThrowException=$false
   $eventArgs.Cancel=$true
   if ($eventArgs.RowIndex -ge 0 -and $eventArgs.ColumnIndex -ge 0) {
    $columnName=$sender.Columns[$eventArgs.ColumnIndex].HeaderText
    $status.Text="Row $($eventArgs.RowIndex+1): choose a valid value for $columnName."
   }
  })
  if ($audio) {
   $add.Text='Add Audio Files'
   Add-BuilderColumn $grid 'Audio clip' 403
   $grid.Columns[0].ReadOnly=$true
   Add-BuilderColumn $grid 'Move #' 85
   Add-BuilderColumn $grid 'Play on' 150 @('Move Start','Frame','Hit','Block','Hit or Block')
   Add-BuilderColumn $grid 'Animation #' 105
   Add-BuilderColumn $grid 'Frame #' 85
   $add.Add_Click({
    foreach ($file in (Open-BuilderFile $window 'Choose WAV, OGG or FLAC clips' 'Audio clips (*.wav;*.ogg;*.flac)|*.wav;*.ogg;*.flac' $true)) {
     $index=$grid.Rows.Add()
     $row=$grid.Rows[$index]
     $row.Tag=$file
     $row.Cells[0].Value=[IO.Path]::GetFileName($file)
     $row.Cells[2].Value='Move Start'
    }
   })
  } else {
   $add.Text='Add Move'
   $idleLabel=New-Object Windows.Forms.Label
   $idleLabel.Text='Idle clip'
   $idleLabel.SetBounds(296,69,65,24)
   $idle=New-Object Windows.Forms.ComboBox
   $idle.DropDownStyle='DropDownList'
   $idle.SetBounds(363,64,350,28)
   [void]$idle.Items.AddRange([object[]]$clips)
   $idle.SelectedItem=$clips | Where-Object { $_ -match '^(Idle|main:0:0)$' } | Select-Object -First 1
   $window.Controls.AddRange(@($idleLabel,$idle))
   Add-BuilderColumn $grid 'Exported move' 180 $moves
   Add-BuilderColumn $grid 'GLB clip' 140 $clips
   Add-BuilderColumn $grid 'Animation #' 85
   Add-BuilderColumn $grid 'Command' 110
   Add-BuilderColumn $grid 'Role' 85 @('normal','opener','auto-double','linker','manual','ender','special')
   Add-BuilderColumn $grid 'Startup' 65
   Add-BuilderColumn $grid 'Active ranges' 92
   Add-BuilderColumn $grid 'Recovery' 69
   Add-BuilderColumn $grid 'Damage' 65
   $grid.Columns[5].ToolTipText='Optional export override. Number of frames before the first active frame.'
   $grid.Columns[6].ToolTipText='Optional export override. Use ranges like 6-8,11-12.'
   $grid.Columns[7].ToolTipText='Optional export override. Whole recovery frames.'
   $grid.Columns[8].ToolTipText='Optional export override. Damage in Ultimate life points.'
   $add.Add_Click({ $index=$grid.Rows.Add(); $grid.Rows[$index].Cells[4].Value='normal' })
   $first=$grid.Rows.Add()
   $grid.Rows[$first].Cells[4].Value='normal'
  }
  $apply.Add_Click({
   try {
    if (!$grid.EndEdit()) { return }
    if (!$grid.Rows.Count) { throw 'Add at least one row.' }
    $entries=@(for ($i=0;$i -lt $grid.Rows.Count;$i++) {
     $row=$grid.Rows[$i]
     $v=@($row.Cells | ForEach-Object { [string]$_.Value })
     if ($audio) {
      if ($v[1] -notmatch '^\d+$') { throw "Row $($i+1) needs a Move number." }
      $cue=@{file=$row.Tag; move=[int]$v[1]; event='start'}
      switch ($v[2]) {
       'Frame' {
        if ($v[3] -notmatch '^\d+$' -or $v[4] -notmatch '^\d+$') { throw "Row $($i+1) needs Animation and Frame numbers." }
        $cue.event='frame'; $cue.animation='main:'+[int]$v[3]+':0'; $cue.frame=[int]$v[4]
       }
       'Hit' { $cue.event='contact'; $cue.contact='hit' }
       'Block' { $cue.event='contact'; $cue.contact='block' }
       'Hit or Block' { $cue.event='contact'; $cue.contact='either' }
      }
      $cue
     } else {
      if (!$v[0] -or !$v[1] -or $v[2] -notmatch '^\d+$' -or !$v[3].Trim() -or !$v[4]) {
       throw "Row $($i+1) needs an exported move, a clip, an Animation number, a command and a role."
      }
      $binding=@{sourceRow=[int]($v[0] -split ' ',2)[0]; id="move_$($i+1)"; clip=$v[1]; animation='main:'+[int]$v[2]+':0'; input=@($v[3].Trim() -split '\s+'); role=$v[4]}
      if ($v[5]) { if ($v[5] -notmatch '^\d+$') { throw 'Startup needs a whole frame count.' }; $binding.startup=[int]$v[5] }
      if ($v[6]) {
       $binding.active=@(foreach ($range in ($v[6] -split ',')) {
        if ($range -notmatch '^\s*(\d+)\s*-\s*(\d+)\s*$') { throw "Row $($i+1) needs active ranges like 6-8,11-12." }
        ,@([int]$Matches[1],[int]$Matches[2])
       })
      }
      if ($v[7]) { if ($v[7] -notmatch '^\d+$') { throw 'Recovery needs a whole frame count.' }; $binding.recovery=[int]$v[7] }
      if ($v[8]) { $binding.damage=[double]$v[8] }
      $binding
     }
    })
    if ($audio) {
     $request=New-BuilderJob $entries
     $directory=Split-Path -Parent $request
     $map=$fields['Animation map'].Text.Trim()
     if (!$map) { $map='--auto' }
     if (!$model) { $model='--no-model' }
     [void](Invoke-Builder @('audio',$request,$model,$map,$directory))
     $fields['Audio cue map'].Text=Join-Path $directory 'audio-cues.json'
    } else {
     if (!$idle.SelectedItem) { throw 'Choose the idle clip first.' }
     $request=New-BuilderJob @{version=1; idle=@{clip=$idle.SelectedItem}; moves=$entries}
     $directory=Split-Path -Parent $request
     [void](Invoke-Builder @('moves',$source,$request,$model,$directory))
     $fields['Animation map'].Text=Join-Path $directory 'animations.json'
     $fields['Move data'].Text=Join-Path $directory 'moves.json'
    }
    $window.Close()
   } catch { $status.Text=$_.Exception.Message }
  })
  try { [void]$window.ShowDialog($form) } finally { $window.Dispose() }
 } catch { [void][Windows.Forms.MessageBox]::Show($form,$_.Exception.Message,'Custom Fighter Builder') }
}
function Show-MugenImporter {
 $dialog=New-Object Windows.Forms.Form
 $dialog.Text='Import MUGEN Fighter'
 $dialog.StartPosition='CenterParent'
 $dialog.ClientSize=[Drawing.Size]::new(610,496)
 $dialog.FormBorderStyle='FixedDialog'
 $dialog.Font=$form.Font
 $mugenFields=@{}
 $labels=@('Character DEF','Pack folder','Fighter mode','Idle action','Sprite scale','Moves JSON','ACT palettes','Extra animations')
 for ($i=0;$i -lt $labels.Count;$i++) {
  $label=New-Object Windows.Forms.Label
  $label.Text=$labels[$i]
  $label.SetBounds(16,22+41*$i,130,26)
  $control=if ($i -in 2,3) { New-Object Windows.Forms.ComboBox } else { New-Object Windows.Forms.TextBox }
  $control.SetBounds(153,18+41*$i,441,28)
  $mugenFields[$labels[$i]]=$control
  $dialog.Controls.AddRange(@($label,$control))
 }
 $definition=$mugenFields['Character DEF']
 $definition.ReadOnly=$true
 $definition.Width=326
 $browse=New-Object Windows.Forms.Button
 $browse.Text='Choose DEF'
 $browse.SetBounds(490,18,104,30)
 $dialog.Controls.Add($browse)
 $baseChoice=$mugenFields['Fighter mode']
 $baseChoice.DropDownStyle='DropDownList'
 [void]$baseChoice.Items.Add('Standalone')
 [void]$baseChoice.Items.AddRange([object[]]@($bases.Keys))
 $baseChoice.SelectedIndex=0
 $idle=$mugenFields['Idle action']
 $idle.DropDownStyle='DropDownList'
 $mugenFields['Sprite scale'].Text='1'
 $moves=$mugenFields['Moves JSON']
 $moves.Width=326
 $chooseMoves=New-Object Windows.Forms.Button
 $chooseMoves.Text='Choose JSON'
 $chooseMoves.SetBounds(490,223,104,30)
 $chooseMoves.Add_Click({
  $file=Open-BuilderFile $dialog 'Choose standalone moves JSON' 'JSON (*.json)|*.json'
  if ($file) { $moves.Text=$file }
 })
 $dialog.Controls.Add($chooseMoves)
 $palette=$mugenFields['ACT palettes']
 $palette.Width=326
 $palette.ReadOnly=$true
 $choosePalette=New-Object Windows.Forms.Button
 $choosePalette.Text='Choose ACTs'
 $choosePalette.SetBounds(490,264,104,30)
 $choosePalette.Add_Click({
  $files=@(Open-BuilderFile $dialog 'Choose one or more WinMUGEN palettes' 'MUGEN palette (*.act)|*.act' $true)
  if ($files.Count) { $palette.Tag=$files; $palette.Text=($files | ForEach-Object { [IO.Path]::GetFileName($_) }) -join ', ' }
 })
 $dialog.Controls.Add($choosePalette)
 $mugenFields['Extra animations'].Multiline=$true
 $mugenFields['Extra animations'].Height=68
 $mugenFields['Extra animations'].ScrollBars='Vertical'
 $help=New-Object Windows.Forms.Label
 $help.SetBounds(16,384,578,45)
 $syncMode={
  $standalone=$baseChoice.SelectedIndex -eq 0
  $moves.Enabled=$chooseMoves.Enabled=$standalone
  $mugenFields['Extra animations'].Enabled=!$standalone
  $help.Text=if ($standalone) {'Leave Moves JSON blank to import attack inputs from the character files automatically.'} else {'KI2 base imports appear on the Ultimate row. Only idle is mapped by default. Add one slot=action per line, for example 30=200.'}
 }
 $baseChoice.Add_SelectedIndexChanged($syncMode)
 & $syncMode
 $dialog.Controls.Add($help)
 $status=New-Object Windows.Forms.Label
 $status.SetBounds(16,436,440,52)
 $dialog.Controls.Add($status)
 $import=New-Object Windows.Forms.Button
 $import.Text='Import Fighter'
 $import.SetBounds(460,437,134,34)
 $dialog.Controls.Add($import)
 $import.Enabled=$false
 $browse.Add_Click({
  try {
   $file=Open-BuilderFile $dialog 'Choose the character DEF in its chars folder' 'MUGEN fighter DEF (*.def)|*.def'
   if (!$file) { return }
   $python=(Get-Command python -CommandType Application -ErrorAction Stop).Source
   $script=Join-Path $PSScriptRoot 'import-mugen-fighter.py'
   $result=& $python $script $file --list
   if ($LASTEXITCODE -ne 0) { throw 'Could not read the DEF and linked AIR. Check that you picked a fighter DEF.' }
   $info=ConvertFrom-Json -InputObject ($result -join "`n")
   $definition.Text=$file
   $palette.Tag=$null
   $palette.Text=if ($info.palettes.Count) { ($info.palettes | ForEach-Object { [IO.Path]::GetFileName($_) }) -join ', ' } else {'Embedded palette'}
   $mugenFields['Pack folder'].Text=(([string]$info.name -replace '[^a-zA-Z0-9 _-]+','').Trim(' ','_','-'))
   $idle.Items.Clear()
   foreach ($number in $info.actions) { [void]$idle.Items.Add([string]$number) }
   $idle.SelectedItem='0'
   $status.Text=''
   $import.Enabled=$idle.Items.Count -gt 0
  } catch { $status.Text=$_.Exception.Message }
 })
 $import.Add_Click({
  try {
   $pack=$mugenFields['Pack folder'].Text.Trim()
   if ($pack -notmatch '^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,63}$') { throw 'Enter a new pack folder name.' }
   if ($null -eq $idle.SelectedItem) { throw 'Choose an idle action.' }
   $python=(Get-Command python -CommandType Application -ErrorAction Stop).Source
   $arguments=@((Join-Path $PSScriptRoot 'import-mugen-fighter.py'),$definition.Text,$pack,'--idle',$idle.SelectedItem,'--scale',$mugenFields['Sprite scale'].Text.Trim())
   if (!$mugenFields['Sprite scale'].Text.Trim()) { throw 'Enter a sprite scale, such as 1.' }
   if ($palette.Tag) { foreach ($file in $palette.Tag) { $arguments+=@('--palette',$file) } }
   if ($baseChoice.SelectedIndex -eq 0) {
    if ($moves.Text.Trim()) { $arguments+=@('--moves',$moves.Text.Trim()) }
   } else {
    $arguments+=@('--base',$bases[$baseChoice.SelectedItem])
    foreach ($line in $mugenFields['Extra animations'].Lines) {
     if (!$line.Trim()) { continue }
     if ($line -notmatch '^\s*(\d+)\s*=\s*(-?\d+)\s*$') { throw 'Use one KI2 slot=MUGEN action per line, such as 30=200.' }
     $arguments+=@('--map',($Matches[1]+'='+$Matches[2]))
    }
   }
   Start-ConverterProcess $python $arguments
   $dialog.Close()
  } catch {
   if (!$job.Process) { Clear-JobFiles }
   $status.Text=$_.Exception.Message
  }
 })
 try { [void]$dialog.ShowDialog($form) } finally { $dialog.Dispose() }
}
