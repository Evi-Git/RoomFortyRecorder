import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MANIFEST_NAME,
  buildManifest,
  parseServerFiles,
  sha256,
} from '../.github/scripts/server-manifest.mjs';

// The Release workflow writes server-files.sha256 and update-server.ps1
// checks every file against it. These tests keep the two sides in step.

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const script = path.join(root, '.github', 'scripts', 'server-manifest.mjs');
const updater = fs.readFileSync(path.join(dir, 'update-server.ps1'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8');

// Every line update-server.ps1's Read-Manifest accepts, and nothing else.
const UPDATER_LINE =
  /^(#.*|version v\d+\.\d+\.\d+|commit [0-9a-f]{40}|sha256 [0-9a-f]{64} [A-Za-z0-9._-]+)$/;

test('buildManifest writes lines the updater reads', () => {
  const text = buildManifest({
    version: 'v1.9.170',
    commit: 'a'.repeat(40),
    files: [
      { name: 'server.mjs', bytes: Buffer.from('console.log(1)\n') },
      { name: 'update-server.cmd', bytes: Buffer.from('@echo off\r\n') },
    ],
  });
  const lines = text.trimEnd().split('\n');
  for (const line of lines) assert.match(line, UPDATER_LINE);
  assert.ok(lines.includes('version v1.9.170'));
  assert.ok(lines.includes(`commit ${'a'.repeat(40)}`));
  assert.ok(lines.includes(`sha256 ${sha256(Buffer.from('@echo off\r\n'))} update-server.cmd`));
  assert.ok(text.endsWith('\n') && !text.includes('\r'));
});

test('buildManifest refuses a bad version or commit', () => {
  assert.throws(() => buildManifest({ version: '1.9.170', commit: 'a'.repeat(40), files: [] }));
  assert.throws(() => buildManifest({ version: 'v1.9.170', commit: 'abc', files: [] }));
  assert.throws(() => buildManifest({ version: 'v1.9.170', commit: 'A'.repeat(40), files: [] }));
});

test('parseServerFiles refuses what the updater refuses', () => {
  assert.deepEqual(parseServerFiles('# c\nserver.mjs\r\n\n .env.example \n'), ['server.mjs', '.env.example']);
  assert.throws(() => parseServerFiles('# only a comment\n'), /empty/);
  assert.throws(() => parseServerFiles('.env\n'), /refuses/);
  assert.throws(() => parseServerFiles('..\n'), /refuses/);
  assert.throws(() => parseServerFiles('sub/dir.mjs\n'), /refuses/);
  assert.throws(() => parseServerFiles('a b.mjs\n'), /refuses/);
  assert.throws(() => parseServerFiles('a.mjs\na.mjs\n'), /twice/);
});

test('the real server-files.txt makes a list for HEAD', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rf-sums-')), MANIFEST_NAME);
  const env = { ...process.env };
  delete env.GITHUB_SHA;
  execFileSync(process.execPath, [script, out], { cwd: root, env, stdio: 'pipe' });
  const text = fs.readFileSync(out, 'utf8');
  const listed = parseServerFiles(fs.readFileSync(path.join(dir, 'server-files.txt'), 'utf8'));
  const named = text
    .split('\n')
    .filter((l) => l.startsWith('sha256 '))
    .map((l) => l.split(' ')[2]);
  assert.deepEqual(named, listed);
  for (const line of text.trimEnd().split('\n')) assert.match(line, UPDATER_LINE);
});

test('update-server.ps1 and release.yml agree on the list', () => {
  assert.ok(updater.includes(`$ManifestName = '${MANIFEST_NAME}'`));
  assert.ok(updater.includes("$TrustedUploader = 'github-actions[bot]'"));
  // Same file-name rule on both sides.
  assert.ok(updater.includes("$file -notmatch '^[A-Za-z0-9._-]+$'"));
  assert.ok(workflow.includes(`node .github/scripts/server-manifest.mjs release/build/${MANIFEST_NAME}`));
  // One release, never changed afterwards: a test version (pre-release, not
  // latest) with the list attached, tagged at the commit being built.
  assert.equal(workflow.match(/gh release \w+/g)?.join(), 'gh release create');
  const create = workflow.match(/gh release create (?:[^\n]*\\\n)*[^\n]*/)?.[0] ?? '';
  for (const part of ['latest.yml "$sums"', '--target "${{ github.sha }}"', '--prerelease', '--latest=false']) {
    assert.ok(create.includes(part), `gh release create is missing ${part}`);
  }
  // Windows PowerShell 5.1 reads a BOM-less script as the ANSI code page.
  assert.ok(!/[^\x00-\x7f]/.test(updater), 'update-server.ps1 must stay plain ASCII');
});

// ---- The update task and update-result.json ----------------------------------------
// There is no Windows in CI, so these read the script as text.

// The script without comment lines, and one of its functions.
const code = updater
  .replace(/<#[\s\S]*?#>/g, '')
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n');
const functionBody = (name) => {
  const match = new RegExp(`\\nfunction ${name}\\b[^\\n]*\\{\\n([\\s\\S]*?)\\n\\}\\n`).exec(code);
  assert.ok(match, `function ${name}`);
  return match[1];
};

test('a run by hand adds the update task without a schedule, or only corrects where it points', () => {
  assert.equal(code.match(/\bRegister-ScheduledTask\b/g).length, 1, 'one place registers it');
  const register = functionBody('Register-UpdateTask');
  assert.ok(!/Trigger|-Force/.test(register), 'the shared part names no schedule and overwrites nothing');
  assert.ok(register.includes("-UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest"));
  assert.ok(register.includes('-ExecutionTimeLimit (New-TimeSpan -Minutes 15)'));
  assert.ok(functionBody('New-UpdateTaskAction').includes(`'-NoProfile -ExecutionPolicy Bypass -File "{0}" -Quiet' -f $ScriptPath`));

  const confirm = functionBody('Confirm-UpdateTask').split('\n').map((line) => line.trim());
  // By hand only: the task itself runs with -Quiet, tests with -NoRestart.
  assert.equal(confirm[0], 'if ($Quiet -or $NoRestart -or -not (Test-Admin)) { return }');
  assert.equal(confirm[1], 'try {');
  assert.ok(confirm.includes('if (-not $runs -or $runs -eq $ScriptPath) { return }'), 'one that runs this script stays as it is');
  assert.ok(confirm.includes('Register-UpdateTask'), 'nothing passed: no trigger, no -Force');
  assert.ok(confirm.includes('Set-ScheduledTask -TaskName $UpdateTaskName -Action (New-UpdateTaskAction) | Out-Null'), 'only the action: triggers and settings stay');
  // A copy in another folder may do neither.
  const guard = confirm.indexOf('if (-not (Test-ServerFolder)) {');
  assert.equal(confirm[guard + 2], 'return');
  for (const change of ['Register-UpdateTask', 'Set-ScheduledTask']) {
    assert.ok(guard > 0 && guard < confirm.findIndex((line) => line.startsWith(change)), `${change} comes after the folder check`);
  }
  const caught = confirm.slice(confirm.indexOf('} catch {') + 1).join('\n');
  assert.ok(caught.startsWith('Write-Log ') && !/throw|Finish|exit/.test(caught), 'a failure is only logged');

  // Before the release is looked up, so also when there is nothing to update.
  const at = code.indexOf('\nConfirm-UpdateTask\n');
  assert.ok(at > code.indexOf('\nif ($InstallDaily) {') && at < code.indexOf('/releases/latest'));
});

test('one updater at a time: the lock comes first and is given back on every way out', () => {
  assert.match(code, /\n\$UpdateLockName = 'Global\\[^'\\]+'\n/, 'Global: SYSTEM and an administrator are in different sessions');
  // Before anything a second run could spoil, and after the branch that only installs the task.
  const order = ['\nif ($InstallDaily) {', '\nif (-not (Enter-UpdateLock)) {', '\nConfirm-UpdateTask\n', '/releases/latest', "Join-Path $ServerDir '.update'"].map((text) => code.indexOf(text));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), order.join(', '));
  const second = /\nif \(-not \(Enter-UpdateLock\)\) \{\n([\s\S]*?)\n\}\n/.exec(code)[1];
  assert.deepEqual(second.split('\n').map((line) => line.trim()), ["Write-Log 'An update is already running.' 'Yellow'", 'Finish 0'], 'no result, no staging folder');

  const enter = functionBody('Enter-UpdateLock');
  for (const sid of ['S-1-5-18', 'S-1-5-32-544']) assert.ok(enter.includes(`'${sid}'`), sid);
  assert.ok(enter.includes('if ($problem -is [UnauthorizedAccessException]) { return $false }'));
  assert.ok(enter.includes('AbandonedMutexException'));
  assert.ok(functionBody('Exit-UpdateLock').includes('$mutex.ReleaseMutex()'));
  // Both ways out give it back before they wait for Enter.
  for (const body of [functionBody('Finish'), /\ntrap \{\n([\s\S]*?)\n\}\n/.exec(code)[1]]) {
    assert.ok(body.includes('Exit-UpdateLock') && body.indexOf('Exit-UpdateLock') < body.indexOf('Read-Host'), body);
  }
});

test('-InstallDaily still sets a daily trigger and replaces whatever task is there', () => {
  const daily = /\nif \(\$InstallDaily\) \{\n([\s\S]*?)\n\}\n/.exec(code)[1];
  assert.ok(daily.includes('$trigger = New-ScheduledTaskTrigger -Daily -At $time'));
  assert.ok(daily.includes('Register-UpdateTask @{ Trigger = $trigger; Force = $true }'));
  assert.ok(/\n {2}Finish 0$/.test(daily));
  assert.ok(functionBody('Register-UpdateTask').includes('-Settings $settings @More'));
});

test('a server that could not be started again is not stopped', () => {
  const check = functionBody('Test-ServerSignedOut');
  assert.ok(!/Stop-|Start-|Set-|Remove-|Register-/.test(check), 'it only reads');
  assert.match(check, /\} catch \{\n[^\n]*Write-Log [^\n]*\n\s+return \$false\n/, 'a check that fails changes nothing');
  // Asked after the server's task is known and before anything is touched.
  const order = ['\nFind-ServerTask\n', '\nif (Test-ServerSignedOut) {', "Join-Path $ServerDir 'backup'", '\n  Save-ServerWork\n'].map((text) => code.indexOf(text));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), order.join(', '));
});

test('update-server.test.ps1 runs in Windows CI and is not installed on the server PC', () => {
  const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'node.js.yml'), 'utf8');
  assert.match(ci, /shell: powershell\n\s+run: powershell\.exe [^\n]*-File guild-cloud-server\\update-server\.test\.ps1\n/);
  const files = parseServerFiles(fs.readFileSync(path.join(dir, 'server-files.txt'), 'utf8'));
  assert.ok(!files.some((name) => name.includes('.test')));
  const script = fs.readFileSync(path.join(dir, 'update-server.test.ps1'), 'utf8');
  assert.ok(!/[^\x00-\x7f]/.test(script), 'plain ASCII, like the updater');
  // It starts a made-up server's task, never the update task.
  assert.ok(script.includes("$TaskName = 'RF CI guild server'"));
  assert.deepEqual(script.match(/Start-ScheduledTask.*|\/Run\b.*/gi), ['Start-ScheduledTask -TaskName $TaskName']);
});

test('update-result.json: no BOM, temp file then rename, never throws', () => {
  const write = functionBody('Write-UpdateResult');
  assert.ok(write.includes('(New-Object Text.UTF8Encoding($false))'));
  assert.ok(!/-Encoding\s+UTF8|Out-File|Set-Content/i.test(write), 'those add a BOM in Windows PowerShell 5.1');
  assert.ok(write.indexOf('WriteAllText($temp') < write.indexOf('Move-Item -LiteralPath $temp -Destination $ResultFile -Force'));
  assert.ok(/\n {2}\} catch \{ \}$/.test(write));
  for (const field of ['from', 'to', 'ok', 'reason', 'startedAt', 'finishedAt']) assert.match(write, new RegExp(`\\n {6}${field} +=`));
  // The server looks for it in the same folder under the same name.
  assert.ok(code.includes("$ResultFile = Join-Path $ServerDir 'update-result.json'"));
  assert.ok(fs.readFileSync(path.join(dir, 'server-update.mjs'), 'utf8').includes("path.join(serverDir, 'update-result.json')"));
});

test('every way an update can end writes a result, also an unexpected error', () => {
  const trap = /\ntrap \{\n([\s\S]*?)\n\}\n/.exec(code)[1];
  assert.match(trap, /try \{\n\s+Write-UpdateResult \$false [^\n]+\n\s+\} catch \{ \}/);
  assert.ok(trap.indexOf('Write-UpdateResult') < trap.indexOf('Read-Host'), 'before it waits for Enter');
  assert.ok(code.indexOf('\nfunction Write-UpdateResult') < code.indexOf('\ntrap {'));

  const run = code.slice(code.indexOf('\nConfirm-UpdateTask\n')).split('\n');
  const ends = run.flatMap((line, i) => (/^\s+Finish \d$/.test(line) ? [i] : []));
  assert.equal(ends.length, 6);
  for (const i of ends) {
    const before = run.slice(Math.max(0, i - 4), i).join('\n');
    assert.match(before, /Write-UpdateResult/, `line before "${run[i].trim()}": ${before}`);
  }
  assert.match(run.join('\n'), /Write-Log "Server updated to \$Tag\." 'Green'\nWrite-UpdateResult \$true \$current \$Tag ''\n/);
  // Raw error texts (they can hold paths) only go through Get-PlainReason.
  for (const line of run.filter((l) => l.includes('Write-UpdateResult'))) assert.ok(!line.includes('Exception'), line);
});
