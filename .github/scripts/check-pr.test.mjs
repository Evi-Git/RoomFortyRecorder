// Unit tests for check-pr.mjs: `node --test .github/scripts/`
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkPr,
  formatChurn,
  templateField,
  isReleaseTitle,
} from './check-pr.mjs';

const BODY = `## Contract

- **Contract:** decisions/specs/w6-personal-layer.md
- **Deviations:** none
- **Tier:** 2 (other side reviews)
`;
const CLEAN_COMMIT = { sha: 'abc1234def', message: 'Fix a thing\n\nCo-Authored-By: Claude' };

const pr = (over = {}) => ({
  title: 'Personal layer a: shapes and sync',
  body: BODY,
  headRef: 'w6/personal-layer-a',
  author: 'Evi-Git',
  files: [{ filename: 'src/main/x.ts', additions: 40, deletions: 3, patch: '+a' }],
  commits: [CLEAN_COMMIT],
  serverFiles: ['server.mjs', 'routes.mjs', 'addon-sync.mjs'],
  ...over,
});

test('a clean feature PR passes with no warnings', () => {
  const r = checkPr(pr());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.size, 40);
});

test('wave hygiene: version files, CHANGELOG and addon version only in release PRs', () => {
  const files = [
    { filename: 'release/app/package.json', additions: 1, deletions: 1, patch: '-"version": "1"\n+"version": "2"' },
    { filename: 'CHANGELOG.md', additions: 5, deletions: 0, patch: '+x' },
    { filename: 'docs/ADDON_CHANGELOG.md', additions: 5, deletions: 0, patch: '+x' },
    { filename: 'assets/addon/RoomForty/RoomForty.toc', additions: 1, deletions: 1, patch: '-## Version: 0.2.0\n+## Version: 0.2.1' },
    { filename: 'assets/addon/RoomForty/Init.lua', additions: 1, deletions: 1, patch: '-RF.VERSION = "0.2.0"\n+RF.VERSION = "0.2.1"' },
    { filename: 'assets/addon/RoomForty/Audio.lua', additions: 3, deletions: 1, patch: '-x\n+y' },
  ];
  const feature = checkPr(pr({ files }));
  assert.equal(feature.errors.length, 5, feature.errors.join('\n'));
  assert.ok(!feature.errors.some((e) => e.includes('Audio.lua')));

  const addonRelease = checkPr(pr({ title: 'Addon release 0.2.2', files }));
  assert.equal(addonRelease.errors.length, 2, 'app version + CHANGELOG still refused');

  const release = checkPr(pr({ title: 'Release 1.9.195', files, release: { newVersion: '1.9.195', serverChangedIn: '1.9.192', lastTag: 'v1.9.194', changedSinceLastRelease: [] } }));
  assert.deepEqual(release.errors, []);
});

test('manifest.json: refused in a normal PR, must be fresh in a release PR', () => {
  const files = [{ filename: 'assets/addon/manifest.json', additions: 2, deletions: 2, patch: '+x' }];
  assert.match(checkPr(pr({ files })).errors[0], /manifest\.json changed outside a release PR.*merge origin\/main, then git checkout.*Release X: refresh/);

  const release = { newVersion: '1.9.195', serverChangedIn: '1.9.192', lastTag: 'v1.9.194', changedSinceLastRelease: [] };
  const stale = 'assets/addon/manifest.json is out of date. Run: node tools/addon/build-manifest.mjs';
  for (const title of ['Release 1.9.195', 'Addon release 0.2.2']) {
    assert.deepEqual(checkPr(pr({ title, files, release })).errors, [], title);
    // Stale even when the release PR itself touches no addon file.
    for (const touched of [files, []]) {
      const errors = checkPr(pr({ title, files: touched, release, manifestError: stale })).errors;
      assert.equal(errors.length, 1, title);
      assert.match(errors[0], /out of date/);
    }
  }
});

test('server files: notice on feature PRs, SERVER_CHANGED_IN enforced on release PRs', () => {
  const files = [{ filename: 'guild-cloud-server/routes.mjs', additions: 10, deletions: 2, patch: '+x' }];
  const feature = checkPr(pr({ files }));
  assert.deepEqual(feature.errors, []);
  assert.match(feature.notices[0], /routes\.mjs.*SERVER_CHANGED_IN/);

  const bump = checkPr(pr({ files: [{ filename: 'src/renderer/serverVersion.ts', additions: 1, deletions: 1, patch: "-export const SERVER_CHANGED_IN = '1.9.192';\n+export const SERVER_CHANGED_IN = '1.9.195';" }] }));
  assert.match(bump.warnings[0], /outside a release PR/);

  const base = { newVersion: '1.9.195', lastTag: 'v1.9.194' };
  const missing = checkPr(pr({ title: 'Release 1.9.195', files: [], release: { ...base, serverChangedIn: '1.9.192', changedSinceLastRelease: ['guild-cloud-server/routes.mjs', 'src/a.ts'] } }));
  assert.match(missing.errors[0], /must be '1\.9\.195'/);

  const ok = checkPr(pr({ title: 'Release 1.9.195', files: [], release: { ...base, serverChangedIn: '1.9.195', changedSinceLastRelease: ['guild-cloud-server/routes.mjs'] } }));
  assert.deepEqual(ok.errors, []);

  const needless = checkPr(pr({ title: 'Release 1.9.195', files: [], release: { ...base, serverChangedIn: '1.9.195', changedSinceLastRelease: ['src/a.ts', 'guild-cloud-server/test/x.test.mjs'] } }));
  assert.match(needless.warnings[0], /for nothing/);
});

test('release PR: package-lock.json must carry the new version in both places', () => {
  const release = { newVersion: '1.9.195', serverChangedIn: '1.9.192', lastTag: 'v1.9.194', changedSinceLastRelease: [] };
  const check = (lockVersions) => checkPr(pr({ title: 'Release 1.9.195', files: [], release: { ...release, lockVersions } })).errors;
  assert.deepEqual(check(['1.9.195', '1.9.195']), []);
  assert.match(check(['1.9.195', '1.9.194'])[0], /package-lock\.json says 1\.9\.195 and 1\.9\.194/);
  assert.match(check(['1.9.195', undefined])[0], /says 1\.9\.195 and missing/);
});

test('Prettier churn in guild-cloud-server/*.mjs is refused; real edits are not', () => {
  const rows = Array.from({ length: 30 }, (_, i) => i);
  const reformat = [
    '@@ -1,30 +1,30 @@',
    ...rows.map((i) => `-const a${i} = foo("x", { b: ${i} })`),
    ...rows.map((i) => `+const a${i} = foo('x', { b: ${i} });`),
  ].join('\n');
  const churn = checkPr(pr({ files: [{ filename: 'guild-cloud-server/routes.mjs', additions: 30, deletions: 30, patch: reformat }] }));
  assert.match(churn.errors[0], /30 of 30 changed lines only differ in formatting/);

  const edit = [
    '@@ -1,30 +1,30 @@',
    ...rows.map((i) => `-const a${i} = foo('x', { b: ${i} });`),
    ...rows.map((i) => `+const a${i} = bar('x', { b: ${i + 1} });`),
  ].join('\n');
  assert.deepEqual(checkPr(pr({ files: [{ filename: 'guild-cloud-server/routes.mjs', additions: 30, deletions: 30, patch: edit }] })).errors, []);

  // Same reformat in the app is not this check's business (eslint/Prettier own it).
  assert.deepEqual(checkPr(pr({ files: [{ filename: 'src/main/routes.ts', additions: 30, deletions: 30, patch: reformat }] })).errors, []);
  assert.deepEqual(formatChurn('@@ -1 +1 @@\n-  x = 1\n+x = 1;'), { formatOnly: 1, reindent: 0, changed: 1 });
});

test('#292 A2: re-indenting a block (wrap in if/try, un-nest) is not Prettier churn', () => {
  const rows = Array.from({ length: 30 }, (_, i) => i);
  const wrap = [
    '@@ -1,30 +1,32 @@',
    ...rows.map((i) => `-  const a${i} = foo("x", { b: ${i} })`),
    '+  try {',
    ...rows.map((i) => `+    const a${i} = foo("x", { b: ${i} })`),
    '+  } catch (e) { log(e) }',
  ].join('\n');
  assert.deepEqual(formatChurn(wrap), { formatOnly: 0, reindent: 30, changed: 32 });
  assert.deepEqual(checkPr(pr({ files: [{ filename: 'guild-cloud-server/routes.mjs', additions: 32, deletions: 30, patch: wrap }] })).errors, []);

  // Re-indent plus a real Prettier pass on the same lines is still churn.
  const both = [
    '@@ -1,30 +1,30 @@',
    ...rows.map((i) => `-  const a${i} = foo("x", { b: ${i} })`),
    ...rows.map((i) => `+    const a${i} = foo('x', { b: ${i} });`),
  ].join('\n');
  assert.match(checkPr(pr({ files: [{ filename: 'guild-cloud-server/routes.mjs', additions: 30, deletions: 30, patch: both }] })).errors[0], /30 of 30/);
});

test('#292 A1: a new sub-addon .toc may carry the current suite version; a different one is a bump', () => {
  const toc = (v) => ({ filename: 'assets/addon/RoomForty_Loot/RoomForty_Loot.toc', status: 'added', additions: 6, deletions: 0, patch: `@@ -0,0 +1,6 @@\n+## Interface: 120107\n+## Title: Room Forty Loot\n+## Version: ${v}\n+## Dependencies: RoomForty` });
  assert.deepEqual(checkPr(pr({ addonVersion: '0.2.1', files: [toc('0.2.1')] })).errors, []);
  assert.match(checkPr(pr({ addonVersion: '0.2.1', files: [toc('0.3.0')] })).errors[0], /is new but sets version 0\.3\.0/);
  // Editing an existing .toc's version is still refused.
  const edited = { ...toc('0.2.2'), status: 'modified', patch: '-## Version: 0.2.1\n+## Version: 0.2.2' };
  assert.match(checkPr(pr({ addonVersion: '0.2.1', files: [edited] })).errors[0], /changes the addon version/);
});

test('#292 A4: merge commits skipped by parent count; trailers read from the last paragraph only', () => {
  const commits = [
    { sha: 'aaaaaaa11', message: 'Merge origin/main into w6/foo\n\nCo-Authored-By: Claude Opus 5.5', parentCount: 2 },
    { sha: 'bbbbbbb22', message: 'Explain trailers\n\nCo-Authored-By: lines name the family.\n\nCo-Authored-By: Claude' },
    { sha: 'ccccccc33', message: 'Still caught\n\nCo-Authored-By: Claude\nCo-Authored-By: Antigravity', parentCount: 1 },
  ];
  const r = checkPr(pr({ commits }));
  assert.equal(r.errors.length, 1, r.errors.join('\n'));
  assert.ok(r.errors[0].startsWith('Commit ccccccc'));
});

test('#292 A5: SERVER_CHANGED_IN comment edits are not bumps; Gemini chat links are refused', () => {
  const doc = { filename: 'src/renderer/serverVersion.ts', additions: 1, deletions: 1, patch: '- * SERVER_CHANGED_IN is the last app release\n+ * SERVER_CHANGED_IN is the last Toolkit release' };
  assert.deepEqual(checkPr(pr({ files: [doc] })).warnings, []);
  const bump = { ...doc, patch: "-export const SERVER_CHANGED_IN = '1.9.192';\n+export const SERVER_CHANGED_IN = '1.9.195';" };
  assert.match(checkPr(pr({ files: [bump] })).warnings[0], /SERVER_CHANGED_IN changed outside a release PR/);
  assert.match(checkPr(pr({ body: `${BODY}\nhttps://gemini.google.com/share/abc123` })).errors[0], /session link/);
  assert.match(checkPr(pr({ body: `${BODY}\nhttps://gemini.google.com/app/abc123` })).errors[0], /session link/);
  assert.deepEqual(checkPr(pr({ body: `${BODY}\nhttps://gemini.google.com/` })).errors, []);
});

test('template fields: Contract, Tier and Deviations must be filled in', () => {
  const old = '## Summary\n- stuff\n## Cross-Model Handoff\n- **Model:** Claude';
  const r = checkPr(pr({ body: old }));
  assert.equal(r.errors.length, 3);

  const placeholders = `- **Contract:** <!-- decisions/specs/<slice>.md -->\n- **Deviations:** <!-- none -->\n- **Tier:** <!-- 0 | 1 | 2 -->`;
  assert.equal(checkPr(pr({ body: placeholders })).errors.length, 3);

  assert.equal(templateField(BODY, 'Tier'), '2 (other side reviews)');
  assert.equal(templateField('- **Tier:** 3', 'tier'), '3');
  assert.match(checkPr(pr({ body: BODY.replace('**Tier:** 2', '**Tier:** 3') })).errors[0], /Tier/);
});

test('commit trailers: exactly one, naming the family; session links refused anywhere', () => {
  const commits = [
    { sha: '1111111aa', message: 'a\n\nCo-Authored-By: Claude <noreply@anthropic.com>' },
    { sha: '2222222bb', message: 'b\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>' },
    { sha: '3333333cc', message: 'c\n\nCo-Authored-By: Claude\nCo-Authored-By: Antigravity' },
    { sha: '4444444dd', message: 'd\n\nCo-authored-by: Gemini (Neon)' },
    { sha: '5555555ee', message: 'e (Evi, no trailer)' },
    { sha: '6666666ff', message: 'f\n\nhttps://claude.ai/code/session_01ABC\nCo-Authored-By: Antigravity' },
    { sha: '7777777aa', message: "Merge branch 'main' into w6/x" },
  ];
  const r = checkPr(pr({ commits }));
  assert.equal(r.errors.length, 4, r.errors.join('\n'));
  assert.ok(r.errors.some((e) => e.startsWith('Commit 2222222') && /family only/.test(e)));
  assert.ok(r.errors.some((e) => e.startsWith('Commit 3333333') && /2 Co-Authored-By/.test(e)));
  assert.ok(r.errors.some((e) => e.startsWith('Commit 4444444')));
  assert.ok(r.errors.some((e) => e.startsWith('Commit 6666666') && /session link/.test(e)));

  const body = checkPr(pr({ body: `${BODY}\nSee https://claude.ai/chat/abc-123` }));
  assert.match(body.errors[0], /session link/);

  // The generic footer GitHub PRs get is not a session link.
  const footer = checkPr(pr({ body: `${BODY}\n---\n_Generated by [Claude Code](https://claude.ai/code)_` }));
  assert.deepEqual(footer.errors, []);
});

test('template fields may use indented sub-bullets; a new ADDON_CHANGELOG.md is not a version edit', () => {
  const body = `- **Contract:** chore\n- **Deviations:**\n  - D1: moved X because Y\n  - D2: also Z\n- **Tier:** 2`;
  assert.equal(templateField(body, 'Deviations'), 'D1: moved X because Y; D2: also Z');
  assert.deepEqual(checkPr(pr({ body })).errors, []);
  const created = checkPr(pr({ files: [{ filename: 'docs/ADDON_CHANGELOG.md', status: 'added', additions: 20, deletions: 0, patch: '+x' }] }));
  assert.deepEqual(created.errors, []);
});

test('size: soft cap warns only, and skips lockfiles, generated files, fixtures and docs', () => {
  const files = [
    { filename: 'src/renderer/Big.tsx', additions: 900, deletions: 0 },
    { filename: 'src/__tests__/renderer/Big.test.tsx', additions: 200, deletions: 0 },
    { filename: 'package-lock.json', additions: 5000, deletions: 0 },
    { filename: 'assets/addon/manifest.json', additions: 40, deletions: 40 },
    { filename: 'tools/addon/fixture_data.lua', additions: 800, deletions: 0 },
    { filename: 'assets/addon-sounds/manifest.json', additions: 800, deletions: 0 },
    { filename: 'assets/addon-sounds/RoomForty_Sounds/Index.lua', additions: 800, deletions: 0 },
    { filename: 'tools/addon/sounds/voice.json', additions: 4000, deletions: 0 },
    { filename: 'src/renderer/plans/toolkitSounds.ts', additions: 200, deletions: 0 },
    { filename: 'src/__tests__/fixtures/pull.json', additions: 3000, deletions: 0 },
    { filename: 'docs/PersonalLayer.md', additions: 300, deletions: 0 },
  ];
  // A release title, since only those may change the addon manifest.
  const r = checkPr(pr({ title: 'Addon release 0.2.2', files }));
  assert.equal(r.size, 1100);
  assert.deepEqual(r.errors, []);
  assert.match(r.warnings[0], /1100 added code lines/);
});

test('upstream sync PRs only get the session-link check', () => {
  const r = checkPr(pr({
    title: 'Merge upstream warcraft-recorder v10.2.0',
    author: 'github-actions[bot]',
    body: 'upstream changes',
    files: [{ filename: 'CHANGELOG.md', additions: 900, deletions: 0, patch: '+x' }],
    commits: [{ sha: '8888888', message: 'x\n\nCo-authored-by: Someone <a@b.c>\nCo-authored-by: Other <c@d.e>' }],
  }));
  assert.deepEqual(r.errors, []);
  assert.match(r.notices[0], /Upstream sync/);
});

test('release titles', () => {
  assert.ok(isReleaseTitle('Release 1.9.194 (Wave 6.1d)'));
  assert.ok(isReleaseTitle('Release v1.9.191 (Wave 7)'));
  assert.ok(!isReleaseTitle('Releases page cleanup'));
  assert.ok(!isReleaseTitle('Fix release workflow'));
});
