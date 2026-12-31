// Unit tests for check-addon-release.mjs: `node --test .github/scripts/check-addon-release.test.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';
import { change, runOn } from './release-fixture.mjs';

// addon-v0.2.5 is out, then Toolkit v1.0.1 carried addon 0.2.6.
const run = (t, next) =>
  runOn(
    t,
    'check-addon-release.mjs',
    [{ tag: 'addon-v0.2.5' }, { version: '1.0.1', addon: '0.2.6', lua: 'b', tag: 'v1.0.1' }, { version: '1.0.1', ...next }],
    ['notes.md'],
  );

test('a higher version passes', (t) => {
  const res = run(t, { addon: '0.2.7', lua: 'c' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /releasing addon-v0\.2\.7/);
});

test('the very addon of the last Toolkit release passes', (t) => {
  const res = run(t, { addon: '0.2.6', lua: 'b' });
  assert.equal(res.status, 0, res.stderr);
});

test('other files under the version of the last Toolkit release are refused', (t) => {
  const res = run(t, { addon: '0.2.6', lua: 'c' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Toolkit v1\.0\.1 already carries addon 0\.2\.6 with different files/);
});

test('a version already released on its own is refused', (t) => {
  const res = run(t, { addon: '0.2.5' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /addon-v0\.2\.5 is (already released|older)/);
});

test('a version older than the addon in the last Toolkit release is refused', (t) => {
  const res = runOn(
    t,
    'check-addon-release.mjs',
    [{ addon: '0.2.7', tag: 'v1.0.1' }, { addon: '0.2.6' }],
    ['notes.md'],
  );
  assert.equal(res.status, 1);
  assert.match(res.stderr, /older than addon 0\.2\.7 in v1\.0\.1\. Addon versions only move up/);
});

test('a .toc left on the old version is refused', (t) => {
  const res = run(t, { addon: '0.2.7', edit: change('assets/addon/RoomForty_Loot/RoomForty_Loot.toc', '0.2.7', '0.2.6') });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /RoomForty_Loot\.toc says ## Version 0\.2\.6/);
});
