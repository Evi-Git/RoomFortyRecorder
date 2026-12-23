<#
.SYNOPSIS
  Updates the Room Forty guild server files to the latest published release.

.DESCRIPTION
  1. Finds the latest *published* RoomFortyRecorder release on GitHub. Drafts
     are ignored, so publishing a release is what approves a server update.
  2. Reads the release's checksum list (server-files.sha256, which only the
     Release workflow uploads), checks that the release's tag points at the
     commit the list was made from, downloads the files listed in
     server-files.txt from that commit into a staging folder, and refuses to
     go on unless every file matches its SHA-256. Each .mjs file is also
     checked with `node --check`.
  3. Backs up the current files, stops the Node scheduled task, copies the
     new files in and starts the task again.
  4. Waits for /health. If the server doesn't come back, it restores the
     backup and starts the old version.

  .env is never touched. New settings in .env.example are listed at the end.

  Double-click update-server.cmd to run it, or run with -InstallDaily once to
  have Windows run it every morning.

  A run by hand also adds the scheduled task that the app's "Update server"
  button starts ("RoomFortyRecorder Server Update", as SYSTEM, no schedule),
  or points the one that is there at this folder. What each run did is written
  to update-result.json, which the guild server shows in the app. Only one
  updater runs at a time.

.PARAMETER InstallDaily
  Register a daily scheduled task ("RoomFortyRecorder Server Update") that
  runs this script at -DailyAt (default 06:00) and exits.

.PARAMETER Tag
  Install this release (for example v1.9.170) instead of the latest one,
  even if it is older. Only releases with a checksum list (v1.9.170 and
  later) can be installed. The daily task installs the latest release again
  on its next run, so disable it first if you mean to stay on this one.

.PARAMETER Force
  Reinstall even if the server is already on the latest release.
#>
[CmdletBinding()]
param(
  [string]$TaskName = 'RoomFortyRecorder Guild Cloud',
  [string]$Repo = 'Evi-Git/RoomFortyRecorder',
  [string]$Tag = '',
  [switch]$Force,
  [switch]$Quiet,
  [switch]$InstallDaily,
  [string]$DailyAt = '06:00',
  [string]$ServerDir = '',
  [string]$HealthUrl = 'http://127.0.0.1:8787/health',
  [string]$ApiBase = 'https://api.github.com',
  [string]$RawBase = 'https://raw.githubusercontent.com',
  # For testing: skip stopping/starting the scheduled task.
  [switch]$NoRestart
)

$ErrorActionPreference = 'Stop'

# Windows PowerShell 5.1 doesn't always set $PSScriptRoot in param()
# defaults, so work out the script's folder here.
if (-not $ServerDir) { $ServerDir = $PSScriptRoot }
if (-not $ServerDir -and $MyInvocation.MyCommand.Path) {
  $ServerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}
if (-not $ServerDir) { $ServerDir = (Get-Location).Path }
$ScriptPath = $PSCommandPath
if (-not $ScriptPath) { $ScriptPath = $MyInvocation.MyCommand.Path }

# What this run did, for the guild server to show in the app (the "Update
# server" button). A short plain reason, never a path: the details stay in
# update-server.log. UTF-8 without a BOM (Set-Content -Encoding UTF8 adds one
# in Windows PowerShell 5.1, and Node's JSON.parse refuses it), written to a
# temp file and renamed. Only the first call of a run counts, and a failure
# here never fails the update.
$ResultFile = Join-Path $ServerDir 'update-result.json'
$ResultStarted = [DateTime]::UtcNow.ToString('o')
$script:ResultWritten = $false
function Write-UpdateResult([bool]$Ok, [string]$From, [string]$To, [string]$Reason) {
  if ($script:ResultWritten -or $InstallDaily) { return }
  $script:ResultWritten = $true
  try {
    # "$x" makes plain strings: ConvertTo-Json writes a string that came from
    # Get-Content as an object.
    $result = [ordered]@{
      from       = "$From"
      to         = "$To"
      ok         = $Ok
      reason     = "$Reason"
      startedAt  = $ResultStarted
      finishedAt = [DateTime]::UtcNow.ToString('o')
    }
    $json = ConvertTo-Json -InputObject $result -Compress
    $temp = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath("$ResultFile.tmp")
    [IO.File]::WriteAllText($temp, $json, (New-Object Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $temp -Destination $ResultFile -Force
  } catch { }
}

# The first sentence of an error message without the parts in brackets, or
# $Fallback when it is long or names a path or web address.
function Get-PlainReason([string]$Message, [string]$Fallback) {
  $text = $Message -replace '(?s)(failed node --check).*$', '$1.'
  $text = ($text -replace '\s+', ' ' -replace ' \([^)]*\)', '').Trim()
  $text = @($text -split '(?<=[.!?]) ')[0]
  if (-not $text -or $text.Length -gt 200 -or $text -match '[A-Za-z]:[\\/]|\\\\') { return $Fallback }
  if ($text -notmatch '[.!?]$') { $text = "$text." }
  return $text
}

# Any error nobody caught: log it and keep the window open so it can be read.
trap {
  $message = "Unexpected error: $($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))"
  Write-Host $message -ForegroundColor Red
  try {
    Add-Content -Path (Join-Path $ServerDir 'update-server.log') -Value ('{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message)
  } catch { }
  try {
    Write-UpdateResult $false "$current" "$Tag" 'The updater stopped on an unexpected error. Details are in update-server.log on the server PC.'
  } catch { }
  try { Exit-UpdateLock } catch { }
  if (-not $Quiet) { Read-Host 'Press Enter to close' | Out-Null }
  exit 1
}
$UpdateTaskName = 'RoomFortyRecorder Server Update'
$VersionFile = Join-Path $ServerDir 'SERVER_VERSION'
$LogFile = Join-Path $ServerDir 'update-server.log'
$KeepBackups = 5

# Windows PowerShell 5.1 defaults to old TLS versions that GitHub refuses.
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { }

function Write-Log([string]$Message, [string]$Color = 'Gray') {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Write-Host $Message -ForegroundColor $Color
  try { Add-Content -Path $LogFile -Value $line } catch { }
}

# One updater at a time on this PC, whoever starts it: the app's button (as
# SYSTEM), the daily task or an administrator, and also a -NoRestart test. Two
# at once would stop the server and swap files under each other. Windows frees
# the lock when its process ends, so a killed run can't block the next one.
$UpdateLockName = 'Global\RoomFortyRecorder Server Update'
$script:UpdateLock = $null

function Get-InnermostError($Problem) {
  while ($Problem.InnerException) { $Problem = $Problem.InnerException }
  return $Problem
}

# $false: another updater has it.
function Enter-UpdateLock {
  $mutex = $null
  try {
    # Without these rights a lock made by SYSTEM is closed to administrators.
    $rights = New-Object Security.AccessControl.MutexSecurity
    foreach ($sid in @('S-1-5-18', 'S-1-5-32-544')) {
      $who = New-Object Security.Principal.SecurityIdentifier($sid)
      $rights.AddAccessRule((New-Object Security.AccessControl.MutexAccessRule($who, 'FullControl', 'Allow')))
    }
    $created = $false
    $mutex = New-Object Threading.Mutex($false, $UpdateLockName, [ref]$created, $rights)
    if (-not $mutex.WaitOne(0)) {
      $mutex.Close()
      return $false
    }
  } catch {
    $problem = Get-InnermostError $_.Exception
    # Not allowed to open it: someone with other rights holds it.
    if ($problem -is [UnauthorizedAccessException]) { return $false }
    # Its last holder was killed: it is ours now.
    if ($problem -isnot [Threading.AbandonedMutexException]) {
      Write-Log "Could not check for another running update ($($problem.Message)); going on." 'Yellow'
      if ($mutex) { $mutex.Close() }
      return $true
    }
  }
  $script:UpdateLock = $mutex
  return $true
}

function Exit-UpdateLock {
  if (-not $script:UpdateLock) { return }
  $mutex = $script:UpdateLock
  $script:UpdateLock = $null
  $mutex.ReleaseMutex()
  $mutex.Close()
}

function Finish([int]$Code) {
  # Before waiting for Enter: a window left open must not block the next run.
  try { Exit-UpdateLock } catch { }
  if (-not $Quiet) {
    Write-Host ''
    Read-Host 'Press Enter to close' | Out-Null
  }
  exit $Code
}

function Test-Admin {
  if ($PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows) { return $true }
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-Text([string]$Url, [string]$Accept = '') {
  $headers = @{ 'User-Agent' = 'RoomFortyRecorder-server-updater' }
  if ($Accept) { $headers['Accept'] = $Accept }
  $content = (Invoke-WebRequest -Uri $Url -Headers $headers -UseBasicParsing -TimeoutSec 30).Content
  # Some responses come back as bytes depending on content type and version.
  if ($content -is [byte[]]) { $content = [Text.Encoding]::UTF8.GetString($content) }
  return [string]$content
}

function Get-Json([string]$Url) {
  return (Get-Text $Url | ConvertFrom-Json)
}

# The release's checksum list, and who may have uploaded it: the Release
# workflow's GITHUB_TOKEN. Someone uploading a file by hand shows up as
# themselves, so a hand-made list is refused.
$ManifestName = 'server-files.sha256'
$TrustedUploader = 'github-actions[bot]'
$TagPattern = '^v\d+\.\d+\.\d+$'

# The commit a tag points at (following an annotated tag to its commit).
function Get-TagCommit([string]$TagName) {
  $ref = Get-Json "$ApiBase/repos/$Repo/git/ref/tags/$TagName"
  if ($ref -is [array]) { throw "Tag $TagName matched more than one ref." }
  $object = $ref.object
  $hops = 0
  while ($object -and $object.type -eq 'tag' -and $hops -lt 5) {
    $object = (Get-Json "$ApiBase/repos/$Repo/git/tags/$($object.sha)").object
    $hops++
  }
  if (-not $object -or $object.type -ne 'commit' -or [string]$object.sha -notmatch '^[0-9a-fA-F]{40}$') {
    throw "Tag $TagName does not point at a commit."
  }
  return ([string]$object.sha).ToLowerInvariant()
}

# Reads server-files.sha256: "version vX.Y.Z", "commit <sha>" and one
# "sha256 <hash> <file>" line per file. Anything else is refused.
function Read-Manifest([string]$Text) {
  $result = @{ Version = ''; Commit = ''; Files = [ordered]@{} }
  foreach ($raw in ($Text -split "`r?`n")) {
    $line = $raw.Trim()
    if (-not $line -or $line.StartsWith('#')) { continue }
    $parts = @($line -split ' ')
    if ($parts.Count -eq 2 -and $parts[0] -ceq 'version') {
      $result.Version = $parts[1]
    } elseif ($parts.Count -eq 2 -and $parts[0] -ceq 'commit' -and $parts[1] -cmatch '^[0-9a-f]{40}$') {
      $result.Commit = $parts[1]
    } elseif ($parts.Count -eq 3 -and $parts[0] -ceq 'sha256' -and $parts[1] -cmatch '^[0-9a-f]{64}$') {
      if ($result.Files.Contains($parts[2])) { throw "$ManifestName lists $($parts[2]) twice." }
      $result.Files[$parts[2]] = $parts[1]
    } else {
      throw "$ManifestName has a line the updater doesn't understand: '$line'"
    }
  }
  if (-not $result.Commit) { throw "$ManifestName names no commit." }
  if ($result.Files.Count -eq 0) { throw "$ManifestName lists no files." }
  return $result
}

# Accounts other than administrators and SYSTEM that can change what runs with
# full rights here: this folder, this script (the daily task runs it as
# SYSTEM), server.mjs and node_modules (the Node task runs with highest
# privileges). Returns "<account> on <path>" for each one found.
function Get-LooseWriteAccess {
  if ($PSVersionTable.PSEdition -eq 'Core' -and -not $IsWindows) { return @() }
  # Everyone, Authenticated Users, Users, INTERACTIVE
  $looseSids = @('S-1-1-0', 'S-1-5-11', 'S-1-5-32-545', 'S-1-5-4')
  $writeRights = [int]([Security.AccessControl.FileSystemRights]'WriteData, AppendData, WriteExtendedAttributes, WriteAttributes, Delete, DeleteSubdirectoriesAndFiles, ChangePermissions, TakeOwnership')
  $writeRights = $writeRights -bor 0x40000000 -bor 0x10000000  # GENERIC_WRITE, GENERIC_ALL
  $found = @()
  $paths = @($ServerDir, $ScriptPath, (Join-Path $ServerDir 'server.mjs'), (Join-Path $ServerDir 'node_modules'))
  foreach ($path in $paths) {
    if (-not $path -or -not (Test-Path -LiteralPath $path)) { continue }
    try { $acl = Get-Acl -LiteralPath $path } catch { continue }
    foreach ($rule in $acl.Access) {
      if ($rule.AccessControlType -ne 'Allow') { continue }
      if (($rule.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0) { continue }
      try { $sid = $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { continue }
      if ($looseSids -notcontains $sid) { continue }
      if (([int]$rule.FileSystemRights -band $writeRights) -ne 0) {
        $found += "$($rule.IdentityReference.Value) on $path"
        break
      }
    }
  }
  return $found
}

function Write-LooseAccessWarning {
  try { $loose = @(Get-LooseWriteAccess) } catch { return }
  if ($loose.Count -eq 0) { return }
  Write-Log ('Other accounts on this PC can change files that run with full rights: ' + ($loose -join '; ') + '.') 'Yellow'
  Write-Log '  To let only administrators and SYSTEM change this folder (everyone else can still read it), run once in an administrator PowerShell:' 'Yellow'
  Write-Log ("  icacls `"$ServerDir`" /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX'") 'Yellow'
  $envPath = Join-Path $ServerDir '.env'
  if (Test-Path -LiteralPath $envPath) {
    Write-Log '  and, so only administrators can read the secrets in .env:' 'Yellow'
    Write-Log ("  icacls `"$envPath`" /inheritance:r /grant:r '*S-1-5-18:F' '*S-1-5-32-544:F'") 'Yellow'
  }
}

function Get-NodePath {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $default = 'C:\Program Files\nodejs\node.exe'
  if (Test-Path $default) { return $default }
  throw 'Node.js was not found. Install it or add it to PATH.'
}

# Waits for /health. With $ExpectedVersion (the release just installed) the
# server only counts as up when it answers 200 with ok: true AND reports that
# version: an old copy still running, or a copy that started half-broken
# (/health answers 503), is not accepted. Without it (checking the version we
# rolled back to) any healthy answer will do. What it sees is written to the
# log, once per change.
function Wait-Healthy([int]$Seconds, [string]$ExpectedVersion = '') {
  $deadline = (Get-Date).AddSeconds($Seconds)
  $lastSeen = ''
  while ((Get-Date) -lt $deadline) {
    $seen = ''
    try {
      $response = Invoke-WebRequest -Uri $HealthUrl -UseBasicParsing -TimeoutSec 3
      $health = $null
      try { $health = [string]$response.Content | ConvertFrom-Json } catch { }
      if ($response.StatusCode -ne 200) {
        $seen = "status $($response.StatusCode)"
      } elseif (-not $health) {
        $seen = 'status 200 but the answer is not JSON'
      } elseif ($health.ok -ne $true) {
        $seen = 'status 200 but ok is not true'
      } else {
        $running = [string]$health.version
        if (-not $ExpectedVersion) { return $true }
        if ($running.TrimStart('v') -ieq $ExpectedVersion.TrimStart('v')) { return $true }
        $seen = "ok, but it is running version '$running', not '$ExpectedVersion'"
      }
    } catch {
      $seen = "no answer ($($_.Exception.Message))"
      if ($_.Exception.Response) {
        $seen = "status $([int]$_.Exception.Response.StatusCode)"
        try {
          $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
          $seen = "$seen $($reader.ReadToEnd())"
        } catch { }
      }
    }
    if ($seen -ne $lastSeen) {
      Write-Log "  /health: $seen"
      $lastSeen = $seen
    }
    Start-Sleep -Seconds 1
  }
  return $false
}

# How the server is run here: a scheduled task (found by name, or by its
# action pointing at server.mjs), or else a Node process started by hand.
$script:ServerTask = $null

function Find-ServerTask {
  if ($NoRestart) { return }
  try {
    $byName = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($byName) { $script:ServerTask = $byName.TaskName; return }

    $all = @(Get-ScheduledTask -ErrorAction SilentlyContinue)
    foreach ($task in $all) {
      foreach ($action in @($task.Actions)) {
        $text = '{0} {1} {2}' -f $action.Execute, $action.Arguments, $action.WorkingDirectory
        if ($text -like '*server.mjs*' -or ($action.Execute -like '*node*' -and $action.WorkingDirectory -and ($action.WorkingDirectory.TrimEnd('\') -eq $ServerDir.TrimEnd('\')))) {
          if ($task.TaskName -ne $UpdateTaskName) {
            $script:ServerTask = $task.TaskName
            return
          }
        }
      }
    }
  } catch { }
}

# True only when the server's task could not be started again: it is set to
# "Run only when user is logged on" and that user is certainly signed out (none
# of a desktop's own processes are theirs). Only reads. When something can't be
# read the answer is $false, so the update goes on as it did before this check.
function Test-ServerSignedOut {
  if ($NoRestart -or -not $script:ServerTask) { return $false }
  try {
    $principal = @(Get-ScheduledTask -TaskName $script:ServerTask)[0].Principal
    if (@('Interactive', 'InteractiveToken') -notcontains "$($principal.LogonType)") { return $false }
    $sid = "$($principal.UserId)"
    if ($sid -notmatch '^S-1-') {
      $sid = (New-Object Security.Principal.NTAccount($sid)).Translate([Security.Principal.SecurityIdentifier]).Value
    }
    $filter = "SessionId <> 0 AND (Name = 'explorer.exe' OR Name = 'sihost.exe' OR Name = 'taskhostw.exe')"
    foreach ($process in @(Get-CimInstance Win32_Process -Filter $filter)) {
      $owner = Invoke-CimMethod -InputObject $process -MethodName GetOwnerSid
      if ($owner.ReturnValue -ne 0 -or -not $owner.Sid) { throw 'a process does not say whose it is' }
      if ($owner.Sid -eq $sid) { return $false }
    }
    return $true
  } catch {
    Write-Log "  couldn't check whether the server task's user is signed in ($($_.Exception.Message)); going on"
    return $false
  }
}

function Get-ServerProcesses {
  try {
    return @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine -like '*server.mjs*' })
  } catch {
    return @()
  }
}

function Stop-Server {
  if ($NoRestart) { return }
  if ($script:ServerTask) {
    Stop-ScheduledTask -TaskName $script:ServerTask -ErrorAction SilentlyContinue
  }
  # Also stop any Node running server.mjs by hand (or left over by the task).
  foreach ($process in (Get-ServerProcesses)) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
  }
  # Give Node a moment to exit and release the port.
  Start-Sleep -Seconds 3
}

# Asks the running server to write what it holds in memory (documents, audit
# lines, presence) before it is stopped. Never fails the update.
function Save-ServerWork {
  if ($NoRestart) { return }
  try {
    $flushUrl = ([Uri]$HealthUrl).GetLeftPart([UriPartial]::Authority) + '/internal/flush'
    $response = Invoke-WebRequest -Uri $flushUrl -Method Post -UseBasicParsing -TimeoutSec 15
    $answer = [string]$response.Content | ConvertFrom-Json
    if ($answer.ok) {
      Write-Log "  saved the server's open work ($($answer.ms) ms)"
    } else {
      Write-Log "  the server couldn't save all of its open work ($($answer.failed -join ', ')); stopping it anyway" 'Yellow'
    }
  } catch {
    $failure = $_.Exception
    $statusCode = 0
    if ($failure.Response) {
      try { $statusCode = [int]$failure.Response.StatusCode } catch { $statusCode = 0 }
    }
    if ($statusCode -eq 404) {
      Write-Log "  this server version doesn't save on request; stopping it"
    } else {
      Write-Log "  couldn't ask the server to save first ($($failure.Message)); stopping it anyway" 'Yellow'
    }
  }
}

function Start-Server {
  if ($NoRestart) { return }
  if ($script:ServerTask) {
    Start-ScheduledTask -TaskName $script:ServerTask
    return
  }
  # No task: start Node in its own window, like running it by hand.
  $node = Get-NodePath
  Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $ServerDir | Out-Null
}

# ---- Relaunch elevated if needed -------------------------------------------
# The Node task runs with highest privileges, so stopping and starting it, and
# registering the daily task, need an administrator.
if (-not $NoRestart -and -not (Test-Admin)) {
  Write-Host 'Asking for administrator rights to restart the server...'
  $forward = @()
  foreach ($entry in $PSBoundParameters.GetEnumerator()) {
    if ($entry.Value -is [switch]) {
      if ($entry.Value.IsPresent) { $forward += "-$($entry.Key)" }
    } else {
      $forward += "-$($entry.Key)"
      $forward += ('"{0}"' -f $entry.Value)
    }
  }
  $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"{0}"' -f $ScriptPath)) + $forward
  try {
    Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $arguments | Out-Null
  } catch {
    Write-Host 'The update needs administrator rights. Run it again and choose Yes.' -ForegroundColor Red
    Finish 1
  }
  exit 0
}

# ---- Update task ------------------------------------------------------------
# One task runs this script as SYSTEM: on a schedule (-InstallDaily), or only
# when the guild server starts it (the app's "Update server" button). $More:
# Trigger and Force for the daily one.
function New-UpdateTaskAction {
  return New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}" -Quiet' -f $ScriptPath) `
    -WorkingDirectory $ServerDir
}

function Register-UpdateTask([hashtable]$More = @{}) {
  $action = New-UpdateTaskAction
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  Register-ScheduledTask -TaskName $UpdateTaskName -Action $action `
    -Principal $principal -Settings $settings @More | Out-Null
}

# Is this the folder the server runs from? Yes when its scheduled task starts
# here, or when no task runs a server on this PC. No for a copy somewhere else.
function Test-ServerFolder {
  Find-ServerTask
  if (-not $script:ServerTask) { return $true }
  $here = $ServerDir.TrimEnd('\')
  foreach ($action in @(@(Get-ScheduledTask -TaskName $script:ServerTask)[0].Actions)) {
    $folder = [Environment]::ExpandEnvironmentVariables("$($action.WorkingDirectory)").Trim('"').TrimEnd('\')
    if ($folder -eq $here) { return $true }
    $command = [Environment]::ExpandEnvironmentVariables("$($action.Execute) $($action.Arguments)")
    if ($command.IndexOf("$here\server.mjs", [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
  }
  return $false
}

# The script a task runs: what follows -File in its only action, or ''.
function Get-TaskScript($Task) {
  $actions = @($Task.Actions)
  if ($actions.Count -eq 1 -and "$($actions[0].Arguments)" -match '-File\s+(?:"([^"]+)"|(\S+))') {
    return "$($Matches[1])$($Matches[2])"
  }
  return ''
}

# A run by hand (not -Quiet, which is how the task itself runs) in the server's
# own folder makes sure the task exists and runs this script. A new one has no
# schedule; one that points at another folder (the server was moved) gets only
# its action changed. Never fails the update.
function Confirm-UpdateTask {
  if ($Quiet -or $NoRestart -or -not (Test-Admin)) { return }
  try {
    $task = @(Get-ScheduledTask -TaskName $UpdateTaskName -ErrorAction SilentlyContinue)[0]
    $runs = ''
    if ($task) {
      $runs = Get-TaskScript $task
      # This one already, or a task this script didn't make.
      if (-not $runs -or $runs -eq $ScriptPath) { return }
    }
    if (-not (Test-ServerFolder)) {
      Write-Log "The task '$($script:ServerTask)' runs the server from another folder, so the task '$UpdateTaskName' is left alone." 'Yellow'
      return
    }
    if ($task) {
      Set-ScheduledTask -TaskName $UpdateTaskName -Action (New-UpdateTaskAction) | Out-Null
      Write-Log "The task '$UpdateTaskName' ran $runs. It runs $ScriptPath now; its schedule is as it was." 'Green'
      Write-LooseAccessWarning
      return
    }
    Register-UpdateTask
    Write-Log "Added the task '$UpdateTaskName' (no schedule). The Update server button in the app can use it now." 'Green'
    Write-LooseAccessWarning
  } catch {
    Write-Log "Could not set up the task '$UpdateTaskName', so the app can't update this server yet: $($_.Exception.Message)" 'Yellow'
  }
}

if ($InstallDaily) {
  $time = [datetime]::ParseExact($DailyAt, 'HH:mm', $null)
  $trigger = New-ScheduledTaskTrigger -Daily -At $time
  # -Force also replaces the task without a schedule.
  Register-UpdateTask @{ Trigger = $trigger; Force = $true }
  Write-Log "Daily update task installed: '$UpdateTaskName' at $DailyAt. It only installs releases you have published." 'Green'
  Write-Log "To remove it: Unregister-ScheduledTask -TaskName '$UpdateTaskName'"
  Write-LooseAccessWarning
  Finish 0
}

# The other run writes its own result, so this one leaves no trace but the log.
if (-not (Enter-UpdateLock)) {
  Write-Log 'An update is already running.' 'Yellow'
  Finish 0
}
Confirm-UpdateTask

# ---- Find the release ---------------------------------------------------------
# -Tag picks a release on purpose (also an older one); otherwise only newer.
$PinnedTag = [bool]$Tag
try {
  if ($Tag) {
    if ($Tag -notmatch $TagPattern) { throw "'$Tag' is not a release tag like v1.9.170." }
    $release = Get-Json "$ApiBase/repos/$Repo/releases/tags/$Tag"
  } else {
    $release = Get-Json "$ApiBase/repos/$Repo/releases/latest"
  }
  $Tag = [string]$release.tag_name
  if (-not $Tag) { throw 'No published release found.' }
  if ($Tag -notmatch $TagPattern) { throw "The release's tag '$Tag' is not like v1.9.170." }
  if ($release.draft -eq $true) { throw "$Tag is still a draft. Publish it first." }
} catch {
  Write-Log "Could not find the latest release: $($_.Exception.Message)" 'Red'
  $why = Get-PlainReason $_.Exception.Message 'GitHub gave no usable answer.'
  Write-UpdateResult $false '' "$Tag" "Could not find the latest release. $why"
  Finish 1
}

$current = ''
if (Test-Path $VersionFile) { $current = (Get-Content $VersionFile -Raw).Trim() }

if ($current -eq $Tag -and -not $Force) {
  Write-Log "Server is already on $Tag. Nothing to do." 'Green'
  Write-UpdateResult $true $current $current "$Tag is the latest published release, and the server is already on it."
  Finish 0
}

# The release marked "latest" can be an older one (Set as latest ticked by
# mistake). The daily task must not roll the server back on its own.
if (-not $PinnedTag -and -not $Force -and $current -match $TagPattern -and
    ([version]($Tag.TrimStart('vV')) -lt [version]($current.TrimStart('vV')))) {
  Write-Log "The latest release ($Tag) is older than this server ($current). Not going back; use -Tag $Tag to do that on purpose." 'Yellow'
  Write-UpdateResult $true $current $current "The latest published release is $Tag, which is older than this server."
  Finish 0
}

$fromLabel = $current
if (-not $fromLabel) { $fromLabel = 'unknown version' }
Write-Log "Updating server from $fromLabel to $Tag..." 'Cyan'

# ---- Download and check -------------------------------------------------------
$staging = Join-Path $ServerDir '.update'
if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path $staging | Out-Null

try {
  # The checksum list must be on the release and come from the Release workflow.
  $assets = @($release.assets | Where-Object { $_.name -eq $ManifestName })
  if ($assets.Count -ne 1) {
    throw "$Tag has no $ManifestName, so its files can't be checked (releases before v1.9.170 don't have one). To go back to an older version, copy its files from a folder in backup\."
  }
  $asset = $assets[0]
  if ([string]$asset.uploader.login -ne $TrustedUploader) {
    throw "$ManifestName on $Tag was uploaded by '$($asset.uploader.login)', not by the Release workflow."
  }
  if ([string]$asset.state -ne 'uploaded' -or [string]$asset.id -notmatch '^\d+$') {
    throw "$ManifestName on $Tag is not a finished upload."
  }
  $sums = Read-Manifest (Get-Text "$ApiBase/repos/$Repo/releases/assets/$($asset.id)" 'application/octet-stream')
  if ($sums.Version -cne $Tag) { throw "$ManifestName is for '$($sums.Version)', not $Tag." }

  # Download from the commit itself, not the tag name: a commit can't change.
  $commit = Get-TagCommit $Tag
  if ($commit -ne $sums.Commit) {
    throw "Tag $Tag points at commit $($commit.Substring(0, 7)), but $ManifestName was made for $($sums.Commit.Substring(0, 7))."
  }

  $base = "$RawBase/$Repo/$commit/guild-cloud-server"
  $manifest = Get-Text "$base/server-files.txt"
  $files = @(
    $manifest -split "`r?`n" |
      ForEach-Object { $_.Trim() } |
      Where-Object { $_ -and -not $_.StartsWith('#') }
  )

  foreach ($file in $files) {
    # Plain file names only, and never the secrets file.
    if ($file -notmatch '^[A-Za-z0-9._-]+$' -or $file -eq '.env' -or $file -eq '.' -or $file -eq '..') {
      throw "Refusing to install '$file' from server-files.txt."
    }
  }
  if ($files.Count -eq 0) { throw 'server-files.txt is empty.' }
  $listed = @($files | Sort-Object) -join '|'
  $hashed = @($sums.Files.Keys | Sort-Object) -join '|'
  if ($listed -cne $hashed) { throw "server-files.txt and $ManifestName don't name the same files." }

  foreach ($file in $files) {
    $target = Join-Path $staging $file
    $headers = @{ 'User-Agent' = 'RoomFortyRecorder-server-updater' }
    Invoke-WebRequest -Uri "$base/$file" -Headers $headers -UseBasicParsing -TimeoutSec 60 -OutFile $target
    $actual = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
    if ($actual -ine $sums.Files[$file]) {
      throw "$file does not match $ManifestName (expected $($sums.Files[$file]), got $($actual.ToLowerInvariant()))."
    }
    Write-Log "  downloaded $file"
  }
  Write-Log "  all $($files.Count) files match the release's checksum list (commit $($commit.Substring(0, 7)))" 'Green'

  $node = Get-NodePath
  foreach ($file in ($files | Where-Object { $_ -like '*.mjs' })) {
    $output = & $node --check (Join-Path $staging $file) 2>&1
    if ($LASTEXITCODE -ne 0) { throw "$file failed node --check: $output" }
  }
  Write-Log '  files check out' 'Green'
} catch {
  Write-Log "Download or check failed, nothing changed: $($_.Exception.Message)" 'Red'
  $why = Get-PlainReason $_.Exception.Message 'The download or a check of its files failed.'
  Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
  Write-UpdateResult $false $current $Tag "$why Nothing was changed."
  Finish 1
}

# ---- Back up, swap, restart -----------------------------------------------------
Find-ServerTask
if ($NoRestart) {
  Write-Log '  (test mode: not restarting the server)'
} elseif ($script:ServerTask) {
  Write-Log "  server runs as scheduled task '$($script:ServerTask)'"
} else {
  Write-Log '  no scheduled task found; Node will be restarted in its own window'
}

if (Test-ServerSignedOut) {
  Write-Log "The task '$($script:ServerTask)' only runs while its Windows user is signed in, and that user is signed out: the server could not be started again. Nothing was changed." 'Red'
  Write-Log '  Sign in as that user and try again, or choose "Run whether user is logged on or not" for the task in Task Scheduler.' 'Yellow'
  Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
  Write-UpdateResult $false $current $Tag 'The server only runs while its Windows user is signed in on the server PC, and that user is signed out. Nothing was changed.'
  Finish 1
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupName = $stamp
if ($current) { $backupName = "$stamp-$current" }
$backup = Join-Path (Join-Path $ServerDir 'backup') $backupName
New-Item -ItemType Directory -Path $backup -Force | Out-Null
foreach ($file in ($files + 'SERVER_VERSION')) {
  $existing = Join-Path $ServerDir $file
  if (Test-Path $existing) { Copy-Item $existing $backup -Force }
}
Write-Log "  backed up current files to backup\$backupName"

# Makes one file what it was before the update. $false: it couldn't, after a few
# tries, because something else (antivirus, a backup tool) keeps it open.
function Restore-File([string]$Name) {
  $saved = Join-Path $backup $Name
  $live = Join-Path $ServerDir $Name
  $problem = ''
  for ($try = 1; $try -le 5; $try++) {
    if ($try -gt 1) { Start-Sleep -Seconds 1 }
    try {
      if (-not (Test-Path -LiteralPath $saved)) {
        if (Test-Path -LiteralPath $live) { Remove-Item -LiteralPath $live -Force }
      } elseif (-not (Test-Path -LiteralPath $live) -or
        (Get-FileHash -LiteralPath $live -ErrorAction Stop).Hash -ne (Get-FileHash -LiteralPath $saved -ErrorAction Stop).Hash) {
        Copy-Item -LiteralPath $saved -Destination $live -Force
      }
      return $true
    } catch {
      $problem = $_.Exception.Message
    }
  }
  Write-Log "  couldn't put $Name back: $problem" 'Red'
  return $false
}

# Never throws, and always gets to Start-Server: while the server is off, the app
# can't say what went wrong either.
$script:NotRestored = @()
function Restore-Backup {
  Write-Log 'Restoring the previous version...' 'Yellow'
  $script:NotRestored = @()
  try { Stop-Server } catch { Write-Log "  couldn't stop the server: $($_.Exception.Message)" 'Red' }
  foreach ($file in (@($files) + 'SERVER_VERSION')) {
    if (-not (Restore-File $file)) { $script:NotRestored += $file }
  }
  try { Start-Server } catch { Write-Log "  couldn't start the server: $($_.Exception.Message)" 'Red' }
}

# $What went wrong with the new version. Ends the run.
function Undo-Update([string]$What) {
  Restore-Backup
  if (-not $NoRestart -and -not (Wait-Healthy 45)) {
    Write-Log 'The previous version is not answering either. Check Task Scheduler.' 'Red'
    $outcome = 'and the old version is not answering either. Check the server PC.'
  } elseif ($script:NotRestored.Count -gt 0) {
    Write-Log "The server runs, but these files are not the old ones: $($script:NotRestored -join ', '). Copy them from backup\$backupName." 'Red'
    $outcome = 'and not every old file could be put back. The server runs, but check the server PC.'
  } else {
    Write-Log "Back on $fromLabel. Check the server window or Task Scheduler for the error." 'Yellow'
    $outcome = 'so the old version is back.'
  }
  Write-UpdateResult $false $current $Tag "$Tag $What, $outcome"
  Finish 1
}

try {
  Save-ServerWork
  Stop-Server
  foreach ($file in $files) {
    Copy-Item (Join-Path $staging $file) (Join-Path $ServerDir $file) -Force
  }
  Set-Content -Path $VersionFile -Value $Tag -NoNewline
  Start-Server
} catch {
  Write-Log "Install failed: $($_.Exception.Message)" 'Red'
  Undo-Update 'could not be installed'
}

Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue

if (-not $NoRestart) {
  Write-Log '  waiting for the server to answer /health...'
  if (-not (Wait-Healthy 45 $Tag)) {
    Write-Log "The server didn't come back healthy on $Tag (it has to answer /health with ok and report $Tag)." 'Red'
    Undo-Update 'did not start properly'
  }
}

Write-Log "Server updated to $Tag." 'Green'
Write-UpdateResult $true $current $Tag ''
Write-LooseAccessWarning

# ---- Housekeeping ----------------------------------------------------------------
$backupRoot = Join-Path $ServerDir 'backup'
Get-ChildItem $backupRoot -Directory | Sort-Object Name -Descending |
  Select-Object -Skip $KeepBackups | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

# New settings in .env.example that .env doesn't mention yet.
$envFile = Join-Path $ServerDir '.env'
$exampleFile = Join-Path $ServerDir '.env.example'
if ((Test-Path $envFile) -and (Test-Path $exampleFile)) {
  $keyPattern = '^\s*#?\s*(GUILD_CLOUD_[A-Z0-9_]+)\s*='
  $known = @{}
  foreach ($line in Get-Content $envFile) {
    if ($line -match $keyPattern) { $known[$Matches[1]] = $true }
  }
  $new = @()
  foreach ($line in Get-Content $exampleFile) {
    if ($line -match $keyPattern -and -not $known.ContainsKey($Matches[1]) -and $new -notcontains $Matches[1]) {
      $new += $Matches[1]
    }
  }
  if ($new.Count -gt 0) {
    Write-Log ('New optional settings in .env.example: ' + ($new -join ', ')) 'Yellow'
  }
}

Finish 0
