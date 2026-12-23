<#
.SYNOPSIS
  Tests update-server.ps1 in the PowerShell it really runs in (Windows
  PowerShell 5.1). CI only: .github/workflows/node.js.yml, job "updater".

.DESCRIPTION
  Nothing here asks GitHub: update-server.test-helper.mjs stands in for it.
  The updater runs from copies in a temp folder. The scheduled task tests add,
  change and remove the real "RoomFortyRecorder Server Update" task (they never
  start it), so this must not run on the guild server's own PC. It needs an
  administrator and Node.js. Not installed by the updater.
#>
[CmdletBinding()]
param(
  # To run it on a Windows test machine outside GitHub Actions.
  [switch]$ThisIsNotTheServerPc
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -and -not $ThisIsNotTheServerPc) {
  throw 'This changes scheduled tasks. It is for CI; never run it on the guild server PC.'
}

$Updater = Join-Path $PSScriptRoot 'update-server.ps1'
$Helper = Join-Path $PSScriptRoot 'update-server.test-helper.mjs'
$TaskName = 'RoomFortyRecorder Server Update'
$SignedOutTask = 'RF CI guild server'
$SignedOutUser = 'rfcisignedout'
$PathPattern = '[A-Za-z]:[\\/]|\\\\'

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

# A folder like the server's: this updater, an old server.mjs and a version.
function New-ServerCopy([string]$Version = 'v1.0.0') {
  $dir = Join-Path $Root ('server ' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Path $dir | Out-Null
  Copy-Item -LiteralPath $Updater -Destination $dir
  [IO.File]::WriteAllText((Join-Path $dir 'server.mjs'), 'old server')
  [IO.File]::WriteAllText((Join-Path $dir 'SERVER_VERSION'), $Version)
  return $dir
}

# Runs the copy in its own powershell.exe, as the task and the .cmd file do.
# "Press Enter to close" reads the end of an empty file instead of waiting.
function Invoke-Updater([string]$Dir, [string[]]$More) {
  $nothing = Join-Path $Root 'nothing.txt'
  [IO.File]::WriteAllText($nothing, '')
  $out = Join-Path $Root 'out.txt'
  $err = Join-Path $Root 'err.txt'
  $arguments = @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f (Join-Path $Dir 'update-server.ps1')),
    '-ApiBase', $script:Api, '-RawBase', "$($script:Api)/raw"
  ) + $More
  Write-Host "  > update-server.ps1 $($More -join ' ')"
  $process = Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -PassThru -NoNewWindow `
    -RedirectStandardInput $nothing -RedirectStandardOutput $out -RedirectStandardError $err
  $null = $process.Handle  # without this ExitCode stays empty
  if (-not $process.WaitForExit(150000)) {
    Stop-Process -Id $process.Id -Force
    throw "update-server.ps1 $($More -join ' ') did not finish in 150 seconds."
  }
  $process.WaitForExit()
  foreach ($line in @(Get-Content -LiteralPath $out) + @(Get-Content -LiteralPath $err)) {
    if ($line) { Write-Host "    | $line" }
  }
  return $process.ExitCode
}

# update-result.json, after checking what must hold for every one of them.
function Read-UpdateResult([string]$Dir) {
  $file = Join-Path $Dir 'update-result.json'
  if (-not (Test-Path -LiteralPath $file)) {
    Assert-That $false 'update-result.json was written'
    return $null
  }
  $bytes = [IO.File]::ReadAllBytes($file)
  Assert-Same ('{0:X2}' -f $bytes[0]) '7B' 'update-result.json starts with {, not with a BOM'
  Assert-That (-not (Test-Path -LiteralPath "$file.tmp")) 'no temp file is left'
  $result = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
  Assert-Same ((@($result.PSObject.Properties | ForEach-Object { $_.Name }) | Sort-Object) -join ',') 'finishedAt,from,ok,reason,startedAt,to' 'its fields'
  Assert-That ($result.reason -is [string] -and $result.reason -notmatch $PathPattern) "no path in the reason: $($result.reason)"
  return $result
}

function Assert-NothingChanged([string]$Dir, [string]$Version = 'v1.0.0') {
  Assert-Same ([IO.File]::ReadAllText((Join-Path $Dir 'server.mjs'))) 'old server' 'server.mjs is untouched'
  Assert-Same ([IO.File]::ReadAllText((Join-Path $Dir 'SERVER_VERSION'))) $Version 'SERVER_VERSION is untouched'
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $Dir '.update'))) 'no staging folder is left'
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $Dir 'backup'))) 'no backup was started'
}

# What the guild server itself (Node, schtasks.exe) sees.
function Get-ServerView([string]$Dir) {
  $line = & node $Helper status $Dir $Root
  if ($LASTEXITCODE -ne 0) { throw 'The helper failed.' }
  return ($line | ConvertFrom-Json)
}

function Assert-TaskBasics([string]$ForScript) {
  $task = Get-ScheduledTask -TaskName $TaskName
  Assert-That ("$($task.Principal.UserId)" -match '(^|\\)SYSTEM$|^S-1-5-18$') "runs as SYSTEM [$($task.Principal.UserId)]"
  Assert-Same $task.Principal.LogonType 'ServiceAccount' 'logon type'
  Assert-Same $task.Principal.RunLevel 'Highest' 'run level'
  Assert-Same $task.Settings.ExecutionTimeLimit 'PT15M' 'time limit'
  Assert-Same $task.Settings.AllowDemandStart 'True' 'may be started on demand'
  Assert-Same (@($task.Actions).Count) 1 'one action'
  $action = @($task.Actions)[0]
  Assert-Same $action.Execute 'powershell.exe' 'program'
  Assert-Same $action.Arguments ('-NoProfile -ExecutionPolicy Bypass -File "{0}" -Quiet' -f $ForScript) 'arguments'
  Assert-Same $action.WorkingDirectory (Split-Path -Parent $ForScript) 'start in'
  return $task
}

function Get-TriggerCount($Task) {
  return @($Task.Triggers | Where-Object { $_ }).Count
}

function Remove-TestTask([string]$Name) {
  Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue |
    Unregister-ScheduledTask -Confirm:$false -ErrorAction SilentlyContinue
}

# Test-ServerSignedOut with Windows' answers made up.
function Test-SignedOutWith($StubPrincipal, [scriptblock]$StubProcesses, [scriptblock]$StubOwner) {
  function Get-ScheduledTask { [pscustomobject]@{ Principal = $StubPrincipal } }
  function Get-CimInstance { & $StubProcesses }
  function Invoke-CimMethod($InputObject, $MethodName) { & $StubOwner $InputObject }
  return Test-ServerSignedOut
}

$github = $null
$ownTasks = $false
try {
  Write-Section "Windows PowerShell $($PSVersionTable.PSVersion), node $(& node --version)"
  Assert-Same $PSVersionTable.PSVersion.Major 5 'this is Windows PowerShell 5'

  # ---- a) It parses -------------------------------------------------------------
  Write-Section 'update-server.ps1 parses'
  $tokens = $null
  $problems = $null
  $ast = [System.Management.Automation.Language.Parser]::ParseFile($Updater, [ref]$tokens, [ref]$problems)
  foreach ($problem in @($problems)) {
    if ($problem) { Write-Host "    line $($problem.Extent.StartLineNumber): $($problem.Message)" }
  }
  Assert-Same (@($problems | Where-Object { $_ }).Count) 0 'parse errors'

  # The updater's functions, without running the updater.
  $definitions = @($ast.EndBlock.Statements | Where-Object { $_ -is [System.Management.Automation.Language.FunctionDefinitionAst] })
  foreach ($definition in $definitions) { . ([scriptblock]::Create($definition.Extent.Text)) }
  $InstallDaily = $false
  $NoRestart = $false
  $Quiet = $false
  $UpdateTaskName = $TaskName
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

  # ---- b) Runs that end before any restart (-NoRestart, or nothing to do) --------
  $portFile = Join-Path $Root 'port.txt'
  $github = Start-Process -FilePath 'node' -ArgumentList @(('"{0}"' -f $Helper), 'github', ('"{0}"' -f $portFile)) -PassThru -NoNewWindow
  for ($i = 0; $i -lt 100 -and -not (Test-Path -LiteralPath $portFile); $i++) { Start-Sleep -Milliseconds 100 }
  Start-Sleep -Milliseconds 200
  $script:Api = "http://127.0.0.1:$([IO.File]::ReadAllText($portFile))"
  $test = @('-NoRestart', '-Quiet')

  Write-Section 'Refused releases'
  $refused = [ordered]@{
    'v0.9.0' = "v0.9.0 has no server-files.sha256, so its files can't be checked. Nothing was changed."
    'v1.0.2' = 'server.mjs does not match server-files.sha256. Nothing was changed.'
    'v1.0.3' = ''  # node --check fails; Windows PowerShell only passes on a line with a path
    'v1.0.4' = "server-files.sha256 on v1.0.4 was uploaded by 'someone', not by the Release workflow. Nothing was changed."
    'v1.0.5' = $null
  }
  foreach ($tag in $refused.Keys) {
    $dir = New-ServerCopy
    Assert-Same (Invoke-Updater $dir ($test + @('-Tag', $tag))) 1 "$tag exit code"
    $result = Read-UpdateResult $dir
    Assert-Same $result.ok 'False' 'ok'
    Assert-Same "$($result.from) $($result.to)" "v1.0.0 $tag" 'from and to'
    if ($refused[$tag]) { Assert-Same $result.reason $refused[$tag] 'reason' }
    Assert-That ($result.reason -like '?* Nothing was changed.') 'the reason ends by saying nothing was changed'
    Assert-NothingChanged $dir
  }

  Write-Section 'A tag that does not exist'
  $dir = New-ServerCopy
  Assert-Same (Invoke-Updater $dir ($test + @('-Tag', 'v9.9.9'))) 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same $result.ok 'False' 'ok'
  Assert-That ($result.reason -like 'Could not find the latest release. ?*') "reason: $($result.reason)"
  Assert-NothingChanged $dir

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
  Assert-NothingChanged $dir 'v2.0.0'

  Write-Section 'An install'
  $dir = New-ServerCopy
  Assert-Same (Invoke-Updater $dir $test) 0 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to) '$($result.reason)'" "True v1.0.0 v1.0.1 ''" 'ok, from, to and no reason'
  Assert-Same ([IO.File]::ReadAllText((Join-Path $dir 'SERVER_VERSION'))) 'v1.0.1' 'SERVER_VERSION'
  Assert-Same ([IO.File]::ReadAllText((Join-Path $dir 'server.mjs'))) "console.log('server v1.0.1');`n" 'server.mjs'
  $kept = @(Get-ChildItem -LiteralPath (Join-Path $dir 'backup') -Recurse -Filter 'server.mjs')
  Assert-Same $kept.Count 1 'one backup'
  Assert-Same ([IO.File]::ReadAllText($kept[0].FullName)) 'old server' 'the backup holds the old file'
  $view = Get-ServerView $dir
  Assert-Same "$($view.result.ok) $($view.result.from) $($view.result.to)" 'True v1.0.0 v1.0.1' 'the guild server reads the result'

  Write-Section 'An unexpected error'
  $dir = New-ServerCopy
  Remove-Item -LiteralPath (Join-Path $dir 'SERVER_VERSION')
  New-Item -ItemType Directory -Path (Join-Path $dir 'SERVER_VERSION') | Out-Null  # can't be read as a file
  Assert-Same (Invoke-Updater $dir $test) 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same $result.ok 'False' 'ok'
  Assert-Same $result.reason 'The updater stopped on an unexpected error. Details are in update-server.log on the server PC.' 'reason'

  # ---- c) The update task, for real (never started) ------------------------------
  Write-Section 'The update task'
  Assert-That (Test-Admin) 'this is an administrator'
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    throw "There already is a task '$TaskName' here. This is not a machine to test on."
  }
  $ownTasks = $true
  $dir = New-ServerCopy
  $ServerDir = $dir
  $ScriptPath = Join-Path $dir 'update-server.ps1'
  Assert-Same (Get-ServerView $dir).task 'missing' 'the guild server, without a task'

  foreach ($skip in 'Quiet', 'NoRestart') {
    Set-Variable -Name $skip -Value $true
    Confirm-UpdateTask
    Set-Variable -Name $skip -Value $false
    Assert-That (-not (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) "-$skip adds no task"
  }

  Confirm-UpdateTask
  $task = Assert-TaskBasics $ScriptPath
  Assert-Same (Get-TriggerCount $task) 0 'no schedule'
  Assert-Same (Get-ServerView $dir).task 'ready' 'the guild server finds it (schtasks /Query)'
  $before = Export-ScheduledTask -TaskName $TaskName
  Confirm-UpdateTask
  Assert-That ((Export-ScheduledTask -TaskName $TaskName) -ceq $before) 'a second time changes nothing'

  Write-Section '-InstallDaily replaces it'
  # Not a time that has just passed, so Windows has no missed start to make up.
  $dailyAt = '05:30'
  if ((Get-Date).Hour -lt 22) { $dailyAt = '{0:00}:30' -f ((Get-Date).Hour + 2) }
  Assert-Same (Invoke-Updater $dir @('-InstallDaily', '-Quiet', '-DailyAt', $dailyAt)) 0 'exit code'
  $task = Assert-TaskBasics $ScriptPath
  Assert-Same (Get-TriggerCount $task) 1 'one trigger'
  $trigger = @($task.Triggers)[0]
  Assert-Same $trigger.CimClass.CimClassName 'MSFT_TaskDailyTrigger' 'a daily one'
  Assert-Same $trigger.DaysInterval 1 'every day'
  Assert-That ("$($trigger.StartBoundary)" -like "*T${dailyAt}:00*") "at $dailyAt [$($trigger.StartBoundary)]"
  Assert-That (-not (Test-Path -LiteralPath (Join-Path $dir 'update-result.json'))) 'installing the task is not an update'

  Write-Section 'A run by hand leaves the daily one, and adds one when there is none'
  # No -Quiet and no -NoRestart, but nothing to update: it stops before the server.
  $before = Export-ScheduledTask -TaskName $TaskName
  Assert-Same (Invoke-Updater $dir @('-Tag', 'v1.0.0')) 0 'exit code'
  Assert-That ((Export-ScheduledTask -TaskName $TaskName) -ceq $before) 'the daily task is as it was'
  Assert-Same (Read-UpdateResult $dir).ok 'True' 'ok'

  Remove-TestTask $TaskName
  Assert-Same (Get-ServerView $dir).task 'missing' 'the guild server, after removing it'
  Assert-Same (Invoke-Updater $dir @('-Tag', 'v1.0.0')) 0 'exit code'
  $task = Assert-TaskBasics $ScriptPath
  Assert-Same (Get-TriggerCount $task) 0 'added although there was nothing to update, no schedule'
  # 267011: the task has not run yet.
  Assert-Same (Get-ScheduledTaskInfo -TaskName $TaskName).LastTaskResult 267011 'none of this started it'
  Remove-TestTask $TaskName

  function Confirm-WithBrokenTasks {
    function Get-ScheduledTask { }
    function Register-ScheduledTask { throw 'Windows says no.' }
    Confirm-UpdateTask
  }
  Confirm-WithBrokenTasks
  Assert-That ((Get-Content -LiteralPath $LogFile -Raw) -like '*Could not add the task*Windows says no.*') 'a task that cannot be added is only logged'

  # ---- d) A server that could not be started again -------------------------------
  Write-Section 'Is the server task''s user signed out? (made-up answers)'
  $me = [Security.Principal.WindowsIdentity]::GetCurrent()
  $mySid = $me.User.Value
  $script:ServerTask = $SignedOutTask
  $principal = { param($Type, $User) [pscustomobject]@{ LogonType = $Type; UserId = $User } }
  $none = { }
  $one = { 'explorer' }
  $mine = { [pscustomobject]@{ ReturnValue = 0; Sid = $mySid } }
  $others = { [pscustomobject]@{ ReturnValue = 0; Sid = 'S-1-5-21-1-2-3-1001' } }
  $silent = { [pscustomobject]@{ ReturnValue = 2; Sid = $null } }
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $me.Name) $none $mine) 'True' 'nobody signed in'
  Assert-Same (Test-SignedOutWith (& $principal 'InteractiveToken' $mySid) $one $others) 'True' 'someone else signed in'
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $me.Name) $one $mine) 'False' 'signed in, by name'
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $mySid) $one $mine) 'False' 'signed in, by SID'
  foreach ($type in 'Password', 'S4U', 'ServiceAccount', 'Group', 'InteractiveOrPassword', '') {
    Assert-Same (Test-SignedOutWith (& $principal $type $me.Name) $none $mine) 'False' "logon type '$type' needs nobody"
  }
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' 'no-such-user-here') $none $mine) 'False' 'unknown user: carry on'
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $me.Name) { throw 'no WMI' } $mine) 'False' 'processes unreadable: carry on'
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $me.Name) $one $silent) 'False' 'owner unreadable: carry on'
  $NoRestart = $true
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $me.Name) $none $mine) 'False' '-NoRestart: not asked'
  $NoRestart = $false
  $script:ServerTask = $null
  Assert-Same (Test-SignedOutWith (& $principal 'Interactive' $me.Name) $none $mine) 'False' 'no server task: not asked'

  Write-Section 'The same for real: a user who never signed in here'
  New-LocalUser -Name $SignedOutUser -NoPassword -Description 'update-server.test.ps1' | Out-Null
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c exit 0'
  Register-ScheduledTask -TaskName $SignedOutTask -Action $action `
    -Principal (New-ScheduledTaskPrincipal -UserId $SignedOutUser -LogonType Interactive) | Out-Null
  $dir = New-ServerCopy
  # Port 9: should the check fail to stop it, no server is found and it gives up.
  $code = Invoke-Updater $dir @('-Quiet', '-TaskName', ('"{0}"' -f $SignedOutTask), '-HealthUrl', 'http://127.0.0.1:9/health')
  Assert-Same $code 1 'exit code'
  $result = Read-UpdateResult $dir
  Assert-Same "$($result.ok) $($result.from) $($result.to)" 'False v1.0.0 v1.0.1' 'ok, from and to'
  Assert-Same $result.reason 'The server only runs while its Windows user is signed in on the server PC, and that user is signed out. Nothing was changed.' 'reason'
  Assert-NothingChanged $dir
  Assert-Same (Get-ScheduledTaskInfo -TaskName $SignedOutTask).LastTaskResult 267011 'the server task was not touched'
} catch {
  $script:Failed++
  Write-Host "::error file=guild-cloud-server/update-server.test.ps1::Stopped at line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.Message)"
  Write-Host $_.ScriptStackTrace
} finally {
  if ($ownTasks) { Remove-TestTask $TaskName }
  Remove-TestTask $SignedOutTask
  Remove-LocalUser -Name $SignedOutUser -ErrorAction SilentlyContinue
  if ($github) { Stop-Process -Id $github.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $Root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host "$($script:Passed) checks passed, $($script:Failed) failed."
if ($script:Failed -gt 0) { exit 1 }
exit 0
