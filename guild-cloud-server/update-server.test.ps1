<#
.SYNOPSIS
  Tests update-server.ps1 in the PowerShell it really runs in (Windows
  PowerShell 5.1). CI only: .github/workflows/node.js.yml, job "server-updater".

.DESCRIPTION
  Nothing here asks GitHub: update-server.test-helper.mjs stands in for it.
  The updater runs from copies in a temp folder. The tests add, change and
  remove real scheduled tasks: "RoomFortyRecorder Server Update" (never
  started) and a made-up server's "RF CI guild server", and the updater kills
  every Node process that runs a server.mjs. So this must not run on the guild
  server's own PC. It needs an administrator and Node.js. Not installed by the
  updater.

  Not covered: declining the administrator prompt, and a rollback after which
  the old version doesn't answer either.
#>
[CmdletBinding()]
param(
  # To run it on a Windows test machine outside GitHub Actions.
  [switch]$ThisIsNotTheServerPc
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -and -not $ThisIsNotTheServerPc) {
  throw 'This changes scheduled tasks and stops servers. It is for CI; never run it on the guild server PC.'
}

$Updater = Join-Path $PSScriptRoot 'update-server.ps1'
$Helper = Join-Path $PSScriptRoot 'update-server.test-helper.mjs'
$UpdateTask = 'RoomFortyRecorder Server Update'
$TaskName = 'RF CI guild server'
$QuotedTaskName = '"{0}"' -f $TaskName
$SignedOutUser = 'rfcisignedout'
$PathPattern = '[A-Za-z]:[\\/]|\\\\'
$NeverRan = 267011  # LastTaskResult of a task that has not run yet

$temp = $env:RUNNER_TEMP
if (-not $temp) { $temp = [IO.Path]::GetTempPath() }
# With a space, so quoting mistakes show.
$Root = Join-Path $temp ('rf updater ' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $Root | Out-Null

# ---- Helpers ------------------------------------------------------------------
$script:Failed = 0
$script:Passed = 0

function Assert-That([bool]$Ok, [string]$What) {
  if ($Ok) {
    $script:Passed++
    Write-Host "  ok    $What"
  } else {
    $script:Failed++
    Write-Host "  FAIL  $What"
    Write-Host "::error file=guild-cloud-server/update-server.ps1::$What"
  }
}

function Assert-Same($Actual, $Expected, [string]$What) {
  Assert-That ("$Actual" -ceq "$Expected") "$What [is '$Actual', should be '$Expected']"
}

function Write-Section([string]$Title) {
  Write-Host ''
  Write-Host "== $Title"
}

function Wait-Until([scriptblock]$Test, [int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    if (& $Test) { return $true }
    Start-Sleep -Milliseconds 200
  }
  return $false
}

function Read-Text([string]$Dir, [string]$Name) {
  return [IO.File]::ReadAllText((Join-Path $Dir $Name))
}

# A folder like the server's: this updater, an old server.mjs and a version.
function New-ServerCopy([string]$Version = 'v1.0.0') {
  $dir = Join-Path $Root ('server ' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Path $dir | Out-Null
  Copy-Item -LiteralPath $Updater -Destination $dir
  [IO.File]::WriteAllText((Join-Path $dir 'server.mjs'), 'old server')
  [IO.File]::WriteAllText((Join-Path $dir 'SERVER_VERSION'), $Version)
  return $dir
}

# Starts the copy in its own powershell.exe, as the task and the .cmd file do.
# "Press Enter to close" reads the end of an empty file instead of waiting.
function Start-Updater([string]$Dir, [string[]]$More) {
  $files = Join-Path $Root ([guid]::NewGuid().ToString('N'))
  [IO.File]::WriteAllText("$files.in", '')
  $arguments = @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f (Join-Path $Dir 'update-server.ps1')),
    '-ApiBase', $script:Api, '-RawBase', "$($script:Api)/raw"
  ) + $More
  $process = Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -PassThru -NoNewWindow `
    -RedirectStandardInput "$files.in" -RedirectStandardOutput "$files.out" -RedirectStandardError "$files.err"
  $null = $process.Handle  # without this ExitCode stays empty
  return [pscustomobject]@{ Process = $process; Files = $files; What = "update-server.ps1 $($More -join ' ')" }
}

function Wait-Updater($Run) {
  Write-Host "  > $($Run.What)"
  if (-not $Run.Process.WaitForExit(150000)) {
    Stop-Process -Id $Run.Process.Id -Force
    throw "$($Run.What) did not finish in 150 seconds."
  }
  $Run.Process.WaitForExit()
  foreach ($line in @(Get-Content -LiteralPath "$($Run.Files).out") + @(Get-Content -LiteralPath "$($Run.Files).err")) {
    if ($line) { Write-Host "    | $line" }
  }
  return $Run.Process.ExitCode
}

function Invoke-Updater([string]$Dir, [string[]]$More) {
  return Wait-Updater (Start-Updater $Dir $More)
}

function Test-HasResult([string]$Dir) {
  return Test-Path -LiteralPath (Join-Path $Dir 'update-result.json')
}

# update-result.json, after checking what must hold for every one of them.
function Read-UpdateResult([string]$Dir) {
  $file = Join-Path $Dir 'update-result.json'
  if (-not (Test-HasResult $Dir)) {
    Assert-That $false 'update-result.json was written'
    return $null
  }
  $bytes = [IO.File]::ReadAllBytes($file)
  Assert-Same ('{0:X2}' -f $bytes[0]) '7B' 'update-result.json starts with {, not with a BOM'
  Assert-That (-not (Test-Path -LiteralPath "$file.tmp")) 'no temp file is left'
  $result = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  $fields = @($result.PSObject.Properties | ForEach-Object { $_.Name } | Sort-Object)
  Assert-Same ($fields -join ',') 'finishedAt,from,ok,reason,startedAt,to' 'its fields'
  Assert-That ($result.reason -is [string] -and $result.reason -notmatch $PathPattern) "no path in the reason: $($result.reason)"
  return $result
}

function Assert-NothingChanged([string]$Dir, [string]$Version = 'v1.0.0') {
  Assert-Same (Read-Text $Dir 'server.mjs') 'old server' 'server.mjs is untouched'
  Assert-Same (Read-Text $Dir 'SERVER_VERSION') $Version 'SERVER_VERSION is untouched'
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $Dir '.update'))) 'no staging folder is left'
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $Dir 'backup'))) 'no backup was started'
}

# What the guild server itself (Node, schtasks.exe) sees.
function Get-ServerView([string]$Dir) {
  $line = & node $Helper status $Dir $Root
  if ($LASTEXITCODE -ne 0) { throw 'The helper failed.' }
  return ($line | ConvertFrom-Json)
}

function Find-Task([string]$Name) {
  return @(Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue)[0]
}

function Remove-TestTask([string]$Name) {
  if (Find-Task $Name) {
    Stop-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $Name -Confirm:$false -ErrorAction SilentlyContinue
  }
}

# The update task as it must always be; it runs the updater in $Dir.
function Assert-UpdateTask([string]$Dir, [int]$Triggers) {
  $task = Find-Task $UpdateTask
  Assert-That ($null -ne $task) 'the update task is there'
  Assert-That ("$($task.Principal.UserId)" -match '(^|\\)SYSTEM$|^S-1-5-18$') "runs as SYSTEM [$($task.Principal.UserId)]"
  Assert-Same $task.Principal.LogonType 'ServiceAccount' 'logon type'
  Assert-Same $task.Principal.RunLevel 'Highest' 'run level'
  Assert-Same $task.Settings.ExecutionTimeLimit 'PT15M' 'time limit'
  Assert-Same $task.Settings.StartWhenAvailable 'True' 'starts when available'
  Assert-Same $task.Settings.AllowDemandStart 'True' 'may be started on demand'
  $actions = @($task.Actions)
  Assert-Same $actions.Count 1 'one action'
  Assert-Same $actions[0].Execute 'powershell.exe' 'program'
  $file = Join-Path $Dir 'update-server.ps1'
  Assert-Same $actions[0].Arguments ('-NoProfile -ExecutionPolicy Bypass -File "{0}" -Quiet' -f $file) 'arguments'
  Assert-Same $actions[0].WorkingDirectory $Dir 'start in'
  $found = @($task.Triggers | Where-Object { $_ })
  Assert-Same $found.Count $Triggers 'triggers'
  if ($Triggers -eq 1) {
    Assert-Same $found[0].CimClass.CimClassName 'MSFT_TaskDailyTrigger' 'a daily one'
    Assert-Same $found[0].DaysInterval 1 'every day'
    Assert-That ("$($found[0].StartBoundary)" -like "*T${DailyAt}:00*") "at $DailyAt [$($found[0].StartBoundary)]"
  }
}

# The made-up guild server's task.
function Set-ServerTask($Action, $Principal) {
  Remove-TestTask $TaskName
  Register-ScheduledTask -TaskName $TaskName -Action $Action -Principal $Principal | Out-Null
}

# Functions of the updater, with Windows' answers made up.
function Test-SignedOutWith($StubPrincipal, [scriptblock]$StubProcesses, [scriptblock]$StubOwner) {
  function Get-ScheduledTask { [pscustomobject]@{ Principal = $StubPrincipal } }
  function Get-CimInstance { & $StubProcesses }
  function Invoke-CimMethod($InputObject, $MethodName) { & $StubOwner $InputObject }
  return Test-ServerSignedOut
}

function Test-FolderWith($StubTask) {
  function Get-ScheduledTask { if ($StubTask) { $StubTask } }
  $script:ServerTask = $null
  return Test-ServerFolder
}

function Confirm-WithBrokenTasks {
  function Get-ScheduledTask { }
  function Register-ScheduledTask { throw 'Windows says no.' }
  Confirm-UpdateTask
}

# The updater's rollback with a server that can't be stopped. Returns what it called.
function Restore-WithBrokenStop {
  $calls = New-Object Collections.ArrayList
  function Stop-Server { [void]$calls.Add('stop'); throw 'Windows says no.' }
  function Start-Server { [void]$calls.Add('start') }
  Restore-Backup
  return $calls
}

# The updater's last words when a file could not be put back.
function Undo-WithFileLeft {
  $said = New-Object Collections.ArrayList
  $NoRestart = $true
  $Tag = 'v1.0.1'
  $current = 'v1.0.0'
  $backupName = 'test'
  function Restore-Backup { $script:NotRestored = @('server.mjs') }
  function Write-UpdateResult($Ok, $From, $To, $Reason) { [void]$said.Add("$Ok $From $To"); [void]$said.Add($Reason) }
  function Finish($Code) { [void]$said.Add("exit $Code") }
  Undo-Update 'did not start properly'
  return $said
}

function New-StubTask([string]$Execute, [string]$Arguments, [string]$WorkingDirectory) {
  $action = [pscustomobject]@{ Execute = $Execute; Arguments = $Arguments; WorkingDirectory = $WorkingDirectory }
  return [pscustomobject]@{ TaskName = 'Node'; Actions = @($action) }
}

$github = $null
$holder = $null
$ownTasks = $false
try {
  Write-Section "Windows PowerShell $($PSVersionTable.PSVersion), node $(& node --version)"
  Assert-Same $PSVersionTable.PSVersion.Major 5 'this is Windows PowerShell 5'

  # ---- a) It parses -------------------------------------------------------------
  Write-Section 'update-server.ps1 parses'
  $tokens = $null
  $problems = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseFile($Updater, [ref]$tokens, [ref]$problems)
  $problems = @($problems | Where-Object { $_ })
  foreach ($problem in $problems) { Write-Host "    line $($problem.Extent.StartLineNumber): $($problem.Message)" }
  Assert-Same $problems.Count 0 'parse errors'

  # The updater's functions and two of its names, without running the updater.
  $definitions = @($ast.EndBlock.Statements | Where-Object {
      $_ -is [System.Management.Automation.Language.FunctionDefinitionAst] -or
      $_.Extent.Text -like '$UpdateTaskName = *' -or $_.Extent.Text -like '$UpdateLockName = *'
    })
  foreach ($definition in $definitions) { . ([scriptblock]::Create($definition.Extent.Text)) }
  Assert-Same $UpdateTaskName $UpdateTask 'the update task''s name'
  Assert-That ($UpdateLockName -like 'Global\?*') "the lock's name: $UpdateLockName"
  $script:UpdateLock = $null
  $script:ServerTask = $null
  $InstallDaily = $false
  $NoRestart = $false
  $Quiet = $false
  $LogFile = Join-Path $Root 'functions.log'

  Write-Section 'Get-PlainReason'
  $fallback = 'Something general.'
  Assert-Same (Get-PlainReason 'server.mjs does not match server-files.sha256 (expected aa, got bb).' $fallback) 'server.mjs does not match server-files.sha256.' 'brackets go'
  Assert-Same (Get-PlainReason 'It has no list, so it can not be checked (old ones). Copy it from backup\.' $fallback) 'It has no list, so it can not be checked.' 'only the first sentence'
  Assert-Same (Get-PlainReason "The remote name could not be resolved: 'api.github.com'" $fallback) "The remote name could not be resolved: 'api.github.com'." 'gets a full stop'
  Assert-Same (Get-PlainReason "server.mjs failed node --check: C:\x\server.mjs:1`nconst = 1" $fallback) 'server.mjs failed node --check.' 'node output goes'
  Assert-Same (Get-PlainReason "Access to the path 'C:\Users\x\server.mjs' is denied." $fallback) $fallback 'a path'
  Assert-Same (Get-PlainReason '\\nas\share is gone.' $fallback) $fallback 'a network path'
  Assert-Same (Get-PlainReason ('x' * 201) $fallback) $fallback 'too long'
  Assert-Same (Get-PlainReason '' $fallback) $fallback 'empty'

  # ---- b) Every way a run ends before a restart (-NoRestart) ---------------------
  $portFile = Join-Path $Root 'port.txt'
  $github = Start-Process -FilePath 'node' -ArgumentList @(('"{0}"' -f $Helper), 'github', ('"{0}"' -f $portFile)) -PassThru -NoNewWindow
  if (-not (Wait-Until { Test-Path -LiteralPath $portFile } 20)) { throw 'The stand-in for GitHub did not start.' }
  Start-Sleep -Milliseconds 300
  $script:Api = "http://127.0.0.1:$([IO.File]::ReadAllText($portFile))"
  $test = @('-NoRestart', '-Quiet')

  Write-Section 'Releases that fail a check'
  $refused = [ordered]@{
    'v0.9.0' = "v0.9.0 has no server-files.sha256, so its files can't be checked. Nothing was changed."
    'v1.0.2' = 'server.mjs does not match server-files.sha256. Nothing was changed.'
    'v1.0.3' = ''  # node --check fails; Windows PowerShell only passes on a line with a path
    'v1.0.4' = "server-files.sha256 on v1.0.4 was uploaded by 'someone', not by the Release workflow. Nothing was changed."
    'v1.0.5' = ''  # the tag was moved; the reason names two commits
    'v1.0.9' = ''  # a file is missing; the reason is Windows' own
    'v1.1.0' = "Refusing to install '.env' from server-files.txt. Nothing was changed."
  }
  foreach ($tag in @($refused.Keys)) {
    $dir = New-ServerCopy
    Assert-Same (Invoke-Updater $dir ($test + @('-Tag', $tag))) 1 "$tag exit code"
    $result = Read-UpdateResult $dir
    Assert-Same "$($result.ok) $($result.from) $($result.to)" "False v1.0.0 $tag" 'ok, from and to'
    if ($refused[$tag]) { Assert-Same $result.reason $refused[$tag] 'reason' }
    Assert-That ($result.reason -like '?* Nothing was changed.') 'the reason ends by saying nothing was changed'
    Assert-NothingChanged $dir
  }

  Write-Section 'Releases that cannot be found or used'
  $unusable = [ordered]@{
    'v9.9.9'   = 'Could not find the latest release. ?*'
    'nonsense' = "Could not find the latest release. 'nonsense' is not a release tag like v1.9.170."
    'v1.0.7'   = 'Could not find the latest release. v1.0.7 is still a draft.'
  }
  foreach ($tag in @($unusable.Keys)) {
    $dir = New-ServerCopy
    Assert-Same (Invoke-Updater $dir ($test + @('-Tag', $tag))) 1 "$tag exit code"
    $result = Read-UpdateResult $dir
    Assert-Same $result.ok 'False' 'ok'
    Assert-That ($result.reason -like $unusable[$tag]) "reason: $($result.reason)"
    Assert-NothingChanged $dir
  }

  Write-Section 'Nothing to do'
  $dir = New-ServerCopy
  Assert-Same (Invoke-Updater $dir ($test + @('-Tag', 'v1.0.0'))) 0 'pinned to its own version: exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'True v1.0.0 v1.0.0' 'ok, from and to'
  Assert-Same $result.reason 'v1.0.0 is the latest published release, and the server is already on it.' 'reason'
  Assert-NothingChanged $dir

  $dir = New-ServerCopy 'v2.0.0'
  Assert-Same (Invoke-Updater $dir $test) 0 'the latest release is older: exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'True v2.0.0 v2.0.0' 'ok, from and to'
  Assert-Same $result.reason 'The latest published release is v1.0.1, which is older than this server.' 'reason'
  Assert-NothingChanged $dir 'v2.0.0'

  Write-Section 'An install'
  $dir = New-ServerCopy
  Assert-Same (Invoke-Updater $dir $test) 0 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to) '$($result.reason)'" "True v1.0.0 v1.0.1 ''" 'ok, from, to and no reason'
  Assert-Same (Read-Text $dir 'SERVER_VERSION') 'v1.0.1' 'SERVER_VERSION'
  Assert-Same (Read-Text $dir 'extra.txt') "extra v1.0.1`n" 'the new file'
  $kept = @(Get-ChildItem -LiteralPath (Join-Path $dir 'backup') -Recurse -Filter 'server.mjs')
  Assert-Same $kept.Count 1 'one backup'
  Assert-Same ([IO.File]::ReadAllText($kept[0].FullName)) 'old server' 'the backup holds the old file'
  $view = Get-ServerView $dir
  Assert-Same "$($view.result.ok) $($view.result.from) $($view.result.to)" 'True v1.0.0 v1.0.1' 'the guild server reads the result'

  Write-Section 'An install that breaks off'
  $dir = New-ServerCopy
  # The files go in, then the version can't be written.
  Set-ItemProperty -LiteralPath (Join-Path $dir 'SERVER_VERSION') -Name IsReadOnly -Value $true
  Assert-Same (Invoke-Updater $dir $test) 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'False v1.0.0 v1.0.1' 'ok, from and to'
  Assert-Same $result.reason 'v1.0.1 could not be installed, so the old version is back.' 'reason'
  Assert-Same (Read-Text $dir 'server.mjs') 'old server' 'server.mjs is back'
  Assert-Same (Read-Text $dir 'SERVER_VERSION') 'v1.0.0' 'SERVER_VERSION is back'
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $dir 'extra.txt'))) 'the new file is gone'

  Write-Section 'A file that something else keeps open'
  $dir = New-ServerCopy
  $open = [IO.File]::Open((Join-Path $dir 'server.mjs'), 'Open', 'Read', 'Read')  # others may read, not write
  try { Assert-Same (Invoke-Updater $dir $test) 1 'exit code' } finally { $open.Close() }
  Assert-Same (Read-UpdateResult $dir).reason 'v1.0.1 could not be installed, so the old version is back.' 'reason'
  Assert-Same (Read-Text $dir 'server.mjs') 'old server' 'server.mjs is the old one'

  Write-Section 'A rollback that can not put every file back'
  $ServerDir = New-ServerCopy 'v1.0.1'
  $backup = Join-Path $ServerDir 'backup'
  New-Item -ItemType Directory -Path $backup | Out-Null
  $files = @('server.mjs', 'other.mjs', 'extra.txt')
  foreach ($name in 'server.mjs', 'other.mjs') { [IO.File]::WriteAllText((Join-Path $backup $name), "saved $name") }
  [IO.File]::WriteAllText((Join-Path $backup 'SERVER_VERSION'), 'v1.0.0')
  foreach ($name in 'other.mjs', 'extra.txt') { [IO.File]::WriteAllText((Join-Path $ServerDir $name), 'new') }
  $open = [IO.File]::Open((Join-Path $ServerDir 'server.mjs'), 'Open', 'Read', 'None')
  try { $calls = Restore-WithBrokenStop } finally { $open.Close() }
  Assert-Same ($calls -join ',') 'stop,start' 'the server is started, whatever failed before'
  Assert-Same ($script:NotRestored -join ',') 'server.mjs' 'it knows which file is not back'
  Assert-Same (Read-Text $ServerDir 'other.mjs') 'saved other.mjs' 'the files after it are back'
  Assert-Same (Read-Text $ServerDir 'SERVER_VERSION') 'v1.0.0' 'SERVER_VERSION is back'
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $ServerDir 'extra.txt'))) 'the new file is gone'

  $said = Undo-WithFileLeft
  Assert-Same ($said -join '|') 'False v1.0.0 v1.0.1|v1.0.1 did not start properly, and not every old file could be put back. The server runs, but check the server PC.|exit 1' 'the result says so'

  Write-Section 'An unexpected error'
  $dir = New-ServerCopy
  Remove-Item -LiteralPath (Join-Path $dir 'SERVER_VERSION')
  New-Item -ItemType Directory -Path (Join-Path $dir 'SERVER_VERSION') | Out-Null  # can't be read as a file
  Assert-Same (Invoke-Updater $dir $test) 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same $result.ok 'False' 'ok'
  Assert-Same $result.reason 'The updater stopped on an unexpected error. Details are in update-server.log on the server PC.' 'reason'

  # ---- One updater at a time -----------------------------------------------------
  Write-Section 'While another updater holds the lock'
  Assert-Same (Enter-UpdateLock) 'True' 'it is free: every run above gave it back'
  $rules = @($script:UpdateLock.GetAccessControl().GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]))
  foreach ($sid in 'S-1-5-18', 'S-1-5-32-544') {
    $full = @($rules | Where-Object { $_.IdentityReference.Value -eq $sid -and "$($_.MutexRights)" -eq 'FullControl' -and "$($_.AccessControlType)" -eq 'Allow' })
    Assert-Same $full.Count 1 "$sid may use it"
  }
  $dir = New-ServerCopy
  $staging = Join-Path $dir '.update'
  New-Item -ItemType Directory -Path $staging | Out-Null
  [IO.File]::WriteAllText((Join-Path $staging 'half.txt'), 'the other run''s download')
  Assert-Same (Invoke-Updater $dir $test) 0 'exit code'
  Assert-That (-not (Test-HasResult $dir)) 'no result: the other run writes one'
  Assert-That (Test-Path -LiteralPath (Join-Path $staging 'half.txt')) 'the staging folder is untouched'
  Assert-Same (Read-Text $dir 'SERVER_VERSION') 'v1.0.0' 'nothing was installed'
  Assert-That ((Read-Text $dir 'update-server.log') -like '*An update is already running.*') 'the log says why'
  Exit-UpdateLock
  Assert-Same (Invoke-Updater $dir $test) 0 'after it is given back: exit code'
  Assert-Same (Read-UpdateResult $dir).to 'v1.0.1' 'and the update runs'

  Write-Section 'Two at once in one folder'
  $dir = New-ServerCopy
  $first = Start-Updater $dir ($test + @('-Tag', 'v1.0.8'))  # its download takes 8 seconds
  Assert-That (Wait-Until { Test-Path -LiteralPath (Join-Path $dir '.update') } 60) 'the first is downloading'
  Assert-Same (Invoke-Updater $dir $test) 0 'the second: exit code'
  Assert-That (-not $first.Process.HasExited) 'the first is still at it'
  Assert-That (-not (Test-HasResult $dir)) 'the second wrote no result'
  Assert-Same (Wait-Updater $first) 0 'the first: exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'True v1.0.0 v1.0.8' 'the first finished its own update'
  Assert-Same (Read-Text $dir 'SERVER_VERSION') 'v1.0.8' 'SERVER_VERSION'

  Write-Section 'After an updater was killed'
  $keep = New-Object Threading.Mutex($false, $UpdateLockName)  # so the lock outlives its owner
  $ready = Join-Path $Root 'ready.txt'
  # WaitOne: "initially owned" does nothing for a lock that is already there.
  $hold = "`$lock = New-Object Threading.Mutex(`$false, '$UpdateLockName'); [void]`$lock.WaitOne(); [IO.File]::WriteAllText('$ready', 'x'); Start-Sleep -Seconds 120"
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($hold))
  $holder = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-EncodedCommand', $encoded) -PassThru -NoNewWindow
  Assert-That (Wait-Until { Test-Path -LiteralPath $ready } 60) 'another process has the lock'
  Assert-Same (Enter-UpdateLock) 'False' 'so it is taken'
  Stop-Process -Id $holder.Id -Force
  $holder.WaitForExit()
  Assert-Same (Enter-UpdateLock) 'True' 'killed: it is free again'
  Exit-UpdateLock
  $keep.Close()

  # ---- c) The update task, for real (never started) ------------------------------
  Write-Section 'Which folder is the server''s? (made-up answers)'
  $ServerDir = 'C:\Fake Server'
  Assert-Same (Test-FolderWith $null) 'True' 'no server task'
  Assert-Same (Test-FolderWith (New-StubTask 'node.exe' 'server.mjs' 'C:\Fake Server')) 'True' 'started here'
  Assert-Same (Test-FolderWith (New-StubTask 'node.exe' 'server.mjs' '"c:\fake server\"')) 'True' 'quotes, case and a last backslash'
  Assert-Same (Test-FolderWith (New-StubTask 'node.exe' '"C:\Fake Server\server.mjs"' '')) 'True' 'by the path of server.mjs'
  Assert-Same (Test-FolderWith (New-StubTask 'node.exe' 'server.mjs' 'C:\Fake Server\copy')) 'False' 'started in a folder below'
  Assert-Same (Test-FolderWith (New-StubTask 'node.exe' '"C:\Other\server.mjs"' 'C:\Other')) 'False' 'started elsewhere'
  $script:ServerTask = $null
  Assert-Same (Get-TaskScript (New-StubTask 'powershell.exe' '-NoProfile -File "C:\a b\update-server.ps1" -Quiet' '')) 'C:\a b\update-server.ps1' 'a task''s script, in quotes'
  Assert-Same (Get-TaskScript (New-StubTask 'powershell.exe' '-File C:\a\update-server.ps1 -Quiet' '')) 'C:\a\update-server.ps1' 'a task''s script, without'
  Assert-Same (Get-TaskScript (New-StubTask 'cmd.exe' '/c backup.cmd' '')) '' 'no script'

  Write-Section 'The update task'
  Assert-That (Test-Admin) 'this is an administrator'
  if ((Find-Task $UpdateTask) -or (Find-Task $TaskName)) { throw 'There already is such a task here. This is not a machine to test on.' }
  $ownTasks = $true
  $dir = New-ServerCopy
  $ServerDir = $dir
  $ScriptPath = Join-Path $dir 'update-server.ps1'
  Assert-Same (Get-ServerView $dir).task 'missing' 'the guild server, without a task'
  foreach ($skip in 'Quiet', 'NoRestart') {
    Set-Variable -Name $skip -Value $true
    Confirm-UpdateTask
    Set-Variable -Name $skip -Value $false
    Assert-That (-not (Find-Task $UpdateTask)) "-$skip adds no task"
  }
  Confirm-WithBrokenTasks
  Assert-That ([IO.File]::ReadAllText($LogFile) -like '*Could not set up the task*Windows says no.*') 'a task that cannot be added is only logged'

  Confirm-UpdateTask
  Assert-UpdateTask $dir 0
  Assert-Same (Get-ServerView $dir).task 'ready' 'the guild server finds it (schtasks /Query)'
  $before = Export-ScheduledTask -TaskName $UpdateTask
  Confirm-UpdateTask
  Assert-That ((Export-ScheduledTask -TaskName $UpdateTask) -ceq $before) 'a second time changes nothing'

  Write-Section '-InstallDaily replaces it'
  # Not a time that has just passed, so Windows has no missed start to make up.
  $DailyAt = '05:30'
  if ((Get-Date).Hour -lt 22) { $DailyAt = '{0:00}:30' -f ((Get-Date).Hour + 2) }
  $installDailyArguments = @('-InstallDaily', '-Quiet', '-DailyAt', $DailyAt)
  Assert-Same (Invoke-Updater $dir $installDailyArguments) 0 'exit code'
  Assert-UpdateTask $dir 1
  Assert-That (-not (Test-HasResult $dir)) 'installing the task is not an update'

  Write-Section 'A run by hand leaves the daily one, and adds one when there is none'
  # No -Quiet and no -NoRestart, but nothing to update: it stops before the server.
  $byHand = @('-Tag', 'v1.0.0', '-TaskName', $QuotedTaskName)
  $before = Export-ScheduledTask -TaskName $UpdateTask
  Assert-Same (Invoke-Updater $dir $byHand) 0 'exit code'
  Assert-That ((Export-ScheduledTask -TaskName $UpdateTask) -ceq $before) 'the daily task is as it was'
  Assert-Same (Read-UpdateResult $dir).ok 'True' 'ok'
  Remove-TestTask $UpdateTask
  Assert-Same (Get-ServerView $dir).task 'missing' 'the guild server, after removing it'
  Assert-Same (Invoke-Updater $dir $byHand) 0 'exit code'
  Assert-UpdateTask $dir 0  # although there was nothing to update

  Write-Section 'A copy does not take the task; the server''s own folder takes it back'
  $node = (Get-Command node).Source
  $system = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  Set-ServerTask (New-ScheduledTaskAction -Execute $node -Argument 'server.mjs' -WorkingDirectory $dir) $system
  $copy = New-ServerCopy
  $before = Export-ScheduledTask -TaskName $UpdateTask
  Assert-Same (Invoke-Updater $copy $byHand) 0 'by hand in a copy: exit code'
  Assert-That ((Export-ScheduledTask -TaskName $UpdateTask) -ceq $before) 'the task still runs the server''s updater'
  Assert-That ((Read-Text $copy 'update-server.log') -like "*'$UpdateTask' is left alone*") 'the log says so'
  Remove-TestTask $UpdateTask
  Assert-Same (Invoke-Updater $copy $byHand) 0 'without a task: exit code'
  Assert-That (-not (Find-Task $UpdateTask)) 'a copy adds none either'

  # As after moving the server: the (daily) task still runs the old folder.
  Assert-Same (Invoke-Updater $copy $installDailyArguments) 0 'exit code'
  Assert-UpdateTask $copy 1
  Assert-Same (Invoke-Updater $dir $byHand) 0 'by hand in the server folder: exit code'
  Assert-UpdateTask $dir 1
  Assert-That ((Read-Text $dir 'update-server.log') -like '*its schedule is as it was*') 'the log says so'
  Assert-Same (Get-ScheduledTaskInfo -TaskName $UpdateTask).LastTaskResult $NeverRan 'none of this started it'
  Remove-TestTask $UpdateTask

  # ---- d) A server that could not be started again -------------------------------
  Write-Section 'Is the server task''s user signed out? (made-up answers)'
  $me = [Security.Principal.WindowsIdentity]::GetCurrent()
  $mySid = $me.User.Value
  $script:ServerTask = $TaskName
  $as = { param($Type, $User) [pscustomobject]@{ LogonType = $Type; UserId = $User } }
  $none = { }
  $one = { 'explorer' }
  $mine = { [pscustomobject]@{ ReturnValue = 0; Sid = $mySid } }
  $others = { [pscustomobject]@{ ReturnValue = 0; Sid = 'S-1-5-21-1-2-3-1001' } }
  $silent = { [pscustomobject]@{ ReturnValue = 2; Sid = $null } }
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $me.Name) $none $mine) 'True' 'nobody signed in'
  Assert-Same (Test-SignedOutWith (& $as 'InteractiveToken' $mySid) $one $others) 'True' 'someone else signed in'
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $me.Name) $one $mine) 'False' 'signed in, by name'
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $mySid) $one $mine) 'False' 'signed in, by SID'
  foreach ($type in 'Password', 'S4U', 'ServiceAccount', 'Group', 'InteractiveOrPassword', '') {
    Assert-Same (Test-SignedOutWith (& $as $type $me.Name) $none $mine) 'False' "logon type '$type' needs nobody"
  }
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' 'no-such-user-here') $none $mine) 'False' 'unknown user: carry on'
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $me.Name) { throw 'no WMI' } $mine) 'False' 'processes unreadable: carry on'
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $me.Name) $one $silent) 'False' 'owner unreadable: carry on'
  $NoRestart = $true
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $me.Name) $none $mine) 'False' '-NoRestart: not asked'
  $NoRestart = $false
  $script:ServerTask = $null
  Assert-Same (Test-SignedOutWith (& $as 'Interactive' $me.Name) $none $mine) 'False' 'no server task: not asked'

  Write-Section 'The same for real: a user who never signed in here'
  New-LocalUser -Name $SignedOutUser -NoPassword -Description 'update-server.test.ps1' | Out-Null
  $dir = New-ServerCopy
  Set-ServerTask (New-ScheduledTaskAction -Execute $node -Argument 'server.mjs' -WorkingDirectory $dir) `
    (New-ScheduledTaskPrincipal -UserId $SignedOutUser -LogonType Interactive)
  # Port 9: should the check fail to stop it, no server is found and it gives up.
  Assert-Same (Invoke-Updater $dir @('-Quiet', '-TaskName', $QuotedTaskName, '-HealthUrl', 'http://127.0.0.1:9/health')) 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'False v1.0.0 v1.0.1' 'ok, from and to'
  Assert-Same $result.reason 'The server only runs while its Windows user is signed in on the server PC, and that user is signed out. Nothing was changed.' 'reason'
  Assert-NothingChanged $dir
  Assert-Same (Get-ScheduledTaskInfo -TaskName $TaskName).LastTaskResult $NeverRan 'the server task was not touched'

  # ---- With a made-up server that really restarts ---------------------------------
  Write-Section 'An update with a restart'
  $listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0)
  $listener.Start()
  $port = $listener.LocalEndpoint.Port
  $listener.Stop()
  $health = "http://127.0.0.1:$port/health"
  $running = {
    try { ((Invoke-WebRequest -Uri $health -UseBasicParsing -TimeoutSec 3).Content | ConvertFrom-Json).version } catch { '' }
  }
  $dir = New-ServerCopy
  [IO.File]::WriteAllText((Join-Path $dir 'PORT'), "$port")
  Assert-Same (Invoke-Updater $dir ($test + @('-Force', '-Tag', 'v1.0.0'))) 0 '-Force puts in the old server: exit code'
  Set-ServerTask (New-ScheduledTaskAction -Execute $node -Argument 'server.mjs' -WorkingDirectory $dir) $system
  Start-ScheduledTask -TaskName $TaskName
  Assert-That (Wait-Until { (& $running) -eq 'v1.0.0' } 30) 'the old server runs'
  $asTheTaskDoes = @('-Quiet', '-TaskName', $QuotedTaskName, '-HealthUrl', $health)
  Assert-Same (Invoke-Updater $dir $asTheTaskDoes) 0 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'True v1.0.0 v1.0.1' 'ok, from and to'
  Assert-Same (& $running) 'v1.0.1' 'the new server runs'

  Write-Section 'A release that does not start is rolled back'
  Assert-Same (Invoke-Updater $dir ($asTheTaskDoes + @('-Tag', 'v1.0.6'))) 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'False v1.0.1 v1.0.6' 'ok, from and to'
  Assert-Same $result.reason 'v1.0.6 did not start properly, so the old version is back.' 'reason'
  Assert-Same (Read-Text $dir 'SERVER_VERSION') 'v1.0.1' 'SERVER_VERSION is back'
  Assert-Same (& $running) 'v1.0.1' 'the old server runs again'

  Write-Section 'A file in use: the server is not left off'
  $open = [IO.File]::Open((Join-Path $dir 'server.mjs'), 'Open', 'Read', 'Read')
  try { Assert-Same (Invoke-Updater $dir ($asTheTaskDoes + @('-Tag', 'v1.0.0'))) 1 'exit code' } finally { $open.Close() }
  Assert-Same (Read-UpdateResult $dir).reason 'v1.0.0 could not be installed, so the old version is back.' 'reason'
  Assert-Same (& $running) 'v1.0.1' 'the old server runs again'
} catch {
  $script:Failed++
  Write-Host "::error file=guild-cloud-server/update-server.test.ps1::Stopped at line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.Message)"
  Write-Host $_.ScriptStackTrace
} finally {
  if ($ownTasks) {
    Remove-TestTask $UpdateTask
    Remove-TestTask $TaskName
  }
  Remove-LocalUser -Name $SignedOutUser -ErrorAction SilentlyContinue
  foreach ($process in @($github, $holder)) {
    if ($process -and -not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
  }
  Remove-Item -LiteralPath $Root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host "$($script:Passed) checks passed, $($script:Failed) failed."
if ($script:Failed -gt 0) { exit 1 }
exit 0
