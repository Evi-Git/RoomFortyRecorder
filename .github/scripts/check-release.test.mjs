// Unit tests for check-release.mjs: `node --test .github/scripts/check-release.test.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';
import { change, runOn } from './release-fixture.mjs';

// v1.0.0 is out with addon 0.2.5; `next` is what the Release workflow builds.
const run = (t, next, ...between) =>
  runOn(t, 'check-release.mjs', [{ tag: 'v1.0.0' }, ...between, { version: '1.0.1', ...next }]);

test('unchanged addon files pass', (t) => {
  const res = run(t, {});
  assert.equal(res.status, 0, res.stderr);
});

test('changed addon files under the released version are refused', (t) => {
  const res = run(t, { lua: 'b' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /since v1\.0\.0.*Bump the addon version first/);
});

test('a bumped addon version passes', (t) => {
  const res = run(t, { addon: '0.2.6', lua: 'b' });
  assert.equal(res.status, 0, res.stderr);
});

test('an addon-only release tag counts too', (t) => {
  const res = run(t, { addon: '0.2.6', lua: 'c' }, { addon: '0.2.6', lua: 'b', tag: 'addon-v0.2.6' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /since addon-v0\.2\.6/);
});

test('a stale manifest.json is refused', (t) => {
  const res = run(t, { addon: '0.2.6', edit: change('assets/addon/RoomForty/Init.lua', '-- a', '-- b') });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /not ready to ship.*manifest\.json is out of date/);
});

test('a .toc or Init.lua left on the old version is refused', (t) => {
  for (const [file, from] of [
    ['assets/addon/RoomForty_Loot/RoomForty_Loot.toc', 'Version: 0.2.6'],
    ['assets/addon/RoomForty/Init.lua', 'VERSION = "0.2.6"'],
  ]) {
    const res = run(t, { addon: '0.2.6', edit: change(file, from, from.replace('0.2.6', '0.2.5')) });
    assert.equal(res.status, 1, file);
    assert.match(res.stderr, new RegExp(`RoomForty\\.toc says 0\\.2\\.6, but ${file} has version 0\\.2\\.5`));
  }
});

test('a package-lock.json left on the old version is refused', (t) => {
  const res = run(t, { lock: '1.0.0' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /package-lock\.json says 1\.0\.1 and 1\.0\.0/);
});

test('a package-lock.json without one of its versions says which is missing', (t) => {
  const res = run(t, { lock: null });
  assert.match(res.stderr, /package-lock\.json says 1\.0\.1 and missing/);
});

test('a version that is already out is refused', (t) => {
  const res = run(t, { version: '1.0.0' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /v1\.0\.0 is already released/);
});
