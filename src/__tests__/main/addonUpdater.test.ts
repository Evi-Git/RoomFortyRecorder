import fs from 'fs';
import os from 'os';
import path from 'path';
import { sha256Hex } from '../../main/addon/addonInstaller';
import {
  ADDON_DOWNLOAD_PREFIX,
  ADDON_RELEASES_URL,
  checkAddonRelease,
  chooseAddonSource,
  parseAddonBundle,
  pickNewestAddonRelease,
  readDownloadedAddon,
  stageAddonBundle,
  toolkitCanRun,
  type HttpGet,
} from '../../main/addon/addonUpdater';
import type { AddonManifest } from '../../main/addon/types';

/**
 * Release builds bundle semver 5.1.1 (release/app/node_modules is linked into
 * src/), so run these tests with only the functions that version has.
 */
jest.mock('semver', () => {
  const actual = jest.requireActual('semver');
  const in511 =
    'parse valid clean SemVer inc diff compareIdentifiers rcompareIdentifiers major minor patch compare compareLoose rcompare sort rsort gt lt eq neq gte lte cmp Comparator Range toComparators satisfies maxSatisfying validRange ltr gtr outside';
  return Object.fromEntries(in511.split(' ').map((k) => [k, actual[k]]));
});

/** Same shape as tools/addon/build-release.mjs writes. */
const makeAddonRelease = (
  version: string,
  files: Record<string, string>,
  extra: Partial<AddonManifest> = {},
) => {
  const manifest: AddonManifest = {
    version,
    interfaceVersion: '120107',
    ...extra,
    files: Object.fromEntries(
      Object.entries(files).map(([rel, text]) => [rel, sha256Hex(text)]),
    ),
  };
  const bundle = Buffer.from(
    `${JSON.stringify({
      format: 1,
      manifest,
      files: Object.fromEntries(
        Object.entries(files).map(([rel, text]) => [
          rel,
          Buffer.from(text).toString('base64'),
        ]),
      ),
    })}\n`,
  );
  const name = `roomforty-addon-${version}.json`;
  const sha = Buffer.from(`${sha256Hex(bundle)}  ${name}\n`);
  const release = {
    tag_name: `addon-v${version}`,
    draft: false,
    prerelease: true,
    assets: [
      { name, browser_download_url: `${ADDON_DOWNLOAD_PREFIX}${name}` },
      {
        name: `${name}.sha256`,
        browser_download_url: `${ADDON_DOWNLOAD_PREFIX}${name}.sha256`,
      },
    ],
  };
  return { manifest, bundle, sha, release, name };
};

/** Fake GitHub: a release list plus downloadable assets. */
const fakeGitHub = (
  releases: ReturnType<typeof makeAddonRelease>[],
  opts: { etag?: string; extraReleases?: unknown[] } = {},
) => {
  const calls: string[] = [];
  const get: HttpGet = async (url, o) => {
    calls.push(url);
    if (url === ADDON_RELEASES_URL) {
      if (opts.etag && o.etag === opts.etag) {
        return { status: 304, data: null, etag: opts.etag };
      }
      return {
        status: 200,
        data: [
          ...(opts.extraReleases ?? []),
          ...releases.map((r) => r.release),
        ],
        etag: opts.etag ?? null,
      };
    }
    for (const r of releases) {
      if (url === `${ADDON_DOWNLOAD_PREFIX}${r.name}`) {
        return { status: 200, data: r.bundle };
      }
      if (url === `${ADDON_DOWNLOAD_PREFIX}${r.name}.sha256`) {
        return { status: 200, data: r.sha };
      }
    }
    return { status: 404, data: null };
  };
  return { get, calls };
};

describe('addon-only updates (addonUpdater)', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rf-addon-upd-'));
  });

  afterEach(async () => {
    await fs.promises.rm(tmp, { recursive: true, force: true });
  });

  test('picks the newest published addon release and ignores app releases, drafts and incomplete ones', () => {
    const r9 = makeAddonRelease('0.9.0', { 'RoomForty/A.lua': 'a' });
    const r10 = makeAddonRelease('0.10.0', { 'RoomForty/A.lua': 'b' });
    const draft = {
      ...makeAddonRelease('0.11.0', { 'RoomForty/A.lua': 'c' }).release,
      draft: true,
    };
    const noSha = {
      ...makeAddonRelease('0.12.0', { 'RoomForty/A.lua': 'd' }).release,
      assets: [],
    };
    const app = { tag_name: 'v1.9.194', draft: false, assets: [] };
    // Assets hosted anywhere but this repo's releases are ignored (#289 N8).
    const offSite = makeAddonRelease('0.13.0', { 'RoomForty/A.lua': 'e' });
    const offSiteRelease = {
      ...offSite.release,
      assets: offSite.release.assets.map((a) => ({
        ...a,
        browser_download_url: `https://example.com/${a.name}`,
      })),
    };
    const picked = pickNewestAddonRelease([
      app,
      r9.release,
      draft,
      r10.release,
      noSha,
      offSiteRelease,
      null,
    ]);
    expect(picked?.version).toBe('0.10.0'); // semver, not string order
    expect(picked?.tag).toBe('addon-v0.10.0');
    expect(pickNewestAddonRelease([app])).toBeNull();
    expect(pickNewestAddonRelease('nope')).toBeNull();
  });

  test('a bundle must match its checksum, its release version and every file hash', () => {
    const r = makeAddonRelease('0.2.1', {
      'RoomForty/A.lua': '-- a',
      'RoomForty/RoomForty.toc': '## Version: 0.2.1',
    });
    const ok = parseAddonBundle(r.bundle, r.sha.toString(), '0.2.1');
    expect(ok.manifest.version).toBe('0.2.1');
    expect(ok.files.get('RoomForty/A.lua')?.toString()).toBe('-- a');

    expect(() =>
      parseAddonBundle(r.bundle, `${'0'.repeat(64)}  x`, '0.2.1'),
    ).toThrow(/checksum/);
    expect(() => parseAddonBundle(r.bundle, 'junk', '0.2.1')).toThrow(
      /malformed/,
    );
    expect(() => parseAddonBundle(r.bundle, r.sha.toString(), '0.2.2')).toThrow(
      /says v0\.2\.1/,
    );

    // A file edited inside a bundle whose checksum was recomputed still fails.
    const parsed = JSON.parse(r.bundle.toString());
    parsed.files['RoomForty/A.lua'] = Buffer.from('-- evil').toString('base64');
    const tampered = Buffer.from(JSON.stringify(parsed));
    expect(() =>
      parseAddonBundle(tampered, sha256Hex(tampered), '0.2.1'),
    ).toThrow(/does not match the manifest/);

    // Paths that would leave the AddOns folder are refused.
    const evil = makeAddonRelease('0.2.1', { '../Evil.lua': 'x' });
    expect(() =>
      parseAddonBundle(evil.bundle, evil.sha.toString(), '0.2.1'),
    ).toThrow(/unsafe path/);
  });

  test('stages a verified download, prunes older ones, and refuses a folder edited on disk', async () => {
    const cache = path.join(tmp, 'addon-updates');
    const r1 = makeAddonRelease('0.2.1', { 'RoomForty/A.lua': '-- 1' });
    const p1 = parseAddonBundle(r1.bundle, r1.sha.toString(), '0.2.1');
    await stageAddonBundle(cache, p1.manifest, p1.files);
    expect((await readDownloadedAddon(cache))?.manifest.version).toBe('0.2.1');

    const r2 = makeAddonRelease('0.2.2', { 'RoomForty/A.lua': '-- 2' });
    const p2 = parseAddonBundle(r2.bundle, r2.sha.toString(), '0.2.2');
    const staged = await stageAddonBundle(cache, p2.manifest, p2.files);
    expect(staged.root).toBe(path.join(cache, '0.2.2'));
    expect((await fs.promises.readdir(cache)).sort()).toEqual([
      '0.2.2',
      'current.json',
    ]);
    // The folder still in use is kept until the next update (#289 N3).
    const r3 = makeAddonRelease('0.2.3', { 'RoomForty/A.lua': '-- 3' });
    const p3 = parseAddonBundle(r3.bundle, r3.sha.toString(), '0.2.3');
    await stageAddonBundle(cache, p3.manifest, p3.files, { keep: '0.2.2' });
    expect((await fs.promises.readdir(cache)).sort()).toEqual([
      '0.2.2',
      '0.2.3',
      'current.json',
    ]);
    expect((await readDownloadedAddon(cache))?.manifest.version).toBe('0.2.3');
    await fs.promises.rm(path.join(cache, '0.2.3'), { recursive: true });
    await fs.promises.writeFile(
      path.join(cache, 'current.json'),
      JSON.stringify({ version: '0.2.2' }),
    );

    const read = await readDownloadedAddon(cache);
    expect(read?.manifest.version).toBe('0.2.2');
    expect(
      await fs.promises.readFile(
        path.join(read!.root, 'RoomForty/A.lua'),
        'utf8',
      ),
    ).toBe('-- 2');

    await fs.promises.writeFile(path.join(read!.root, 'RoomForty/A.lua'), 'x');
    expect(await readDownloadedAddon(cache)).toBeNull();
    expect(await readDownloadedAddon(path.join(tmp, 'missing'))).toBeNull();
  });

  test('uses a download only while it is newer than the built-in addon, and only on a new enough Toolkit', () => {
    const src = (version: string) => ({
      root: `/r/${version}`,
      manifest: { version, files: {} },
    });
    expect(chooseAddonSource(src('0.2.0'), src('0.2.1'))?.root).toBe(
      '/r/0.2.1',
    );
    expect(chooseAddonSource(src('0.2.1'), src('0.2.1'))?.root).toBe(
      '/r/0.2.1',
    );
    expect(chooseAddonSource(src('0.3.0'), src('0.2.1'))?.root).toBe(
      '/r/0.3.0',
    );
    expect(chooseAddonSource(null, src('0.2.1'))?.root).toBe('/r/0.2.1');
    expect(chooseAddonSource(src('0.2.0'), null)?.root).toBe('/r/0.2.0');

    expect(toolkitCanRun({}, '1.9.194')).toBe(true);
    expect(toolkitCanRun({ minToolkit: '1.9.194' }, '1.9.194')).toBe(true);
    expect(toolkitCanRun({ minToolkit: '1.9.195' }, '1.9.194')).toBe(false);
    expect(toolkitCanRun({ minToolkit: '1.10.0' }, '1.9.200')).toBe(false);
    // Odd versions are read, or ignored; they never throw.
    expect(toolkitCanRun({ minToolkit: '1.09.194' }, '1.9.193')).toBe(false);
    expect(
      toolkitCanRun({ minToolkit: '1.9.99999999999999999' }, '1.9.1'),
    ).toBe(true);
    expect(toolkitCanRun({ minToolkit: '1.10' }, 'v1.9.200')).toBe(false);
    expect(toolkitCanRun({ minToolkit: '1.9' }, '1.9.0')).toBe(true);
    expect(toolkitCanRun({ minToolkit: 'soon' }, '1.9.194')).toBe(true);
  });

  test('a check downloads only something newer, reuses the ETag, and remembers releases that need a newer Toolkit', async () => {
    const cache = path.join(tmp, 'addon-updates');
    const r = makeAddonRelease('0.2.1', { 'RoomForty/A.lua': '-- new' });
    const gh = fakeGitHub([r], { etag: '"e1"' });
    const base = { get: gh.get, cacheDir: cache, appVersion: '1.9.194' };

    const same = await checkAddonRelease({ ...base, haveVersion: '0.2.1' });
    expect(same).toMatchObject({ kind: 'current', etag: '"e1"' });
    expect(gh.calls).toEqual([ADDON_RELEASES_URL]);

    const unchanged = await checkAddonRelease({
      ...base,
      haveVersion: '0.2.0',
      etag: '"e1"',
    });
    expect(unchanged.kind).toBe('notModified');

    const got = await checkAddonRelease({ ...base, haveVersion: '0.2.0' });
    expect(got.kind).toBe('downloaded');
    expect((await readDownloadedAddon(cache))?.manifest.version).toBe('0.2.1');

    const needs = makeAddonRelease(
      '0.3.0',
      { 'RoomForty/A.lua': '-- needs new app' },
      { minToolkit: '1.9.199' },
    );
    const gh2 = fakeGitHub([needs]);
    const memo = new Map<string, string>();
    const first = await checkAddonRelease({
      ...base,
      get: gh2.get,
      haveVersion: '0.2.1',
      needsToolkit: memo,
    });
    expect(first).toMatchObject({
      kind: 'needsToolkit',
      version: '0.3.0',
      minToolkit: '1.9.199',
    });
    // Not staged: the 0.2.1 download is still the one in use.
    expect((await readDownloadedAddon(cache))?.manifest.version).toBe('0.2.1');
    const callsBefore = gh2.calls.length;
    await checkAddonRelease({
      ...base,
      get: gh2.get,
      haveVersion: '0.2.1',
      needsToolkit: memo,
    });
    expect(gh2.calls.length - callsBefore).toBe(1); // only the list, no re-download

    const none = await checkAddonRelease({
      ...base,
      get: fakeGitHub([]).get,
      haveVersion: '0.2.1',
    });
    expect(none.kind).toBe('none');

    const broken: HttpGet = async () => ({ status: 403, data: null });
    await expect(
      checkAddonRelease({ ...base, get: broken, haveVersion: '0.2.1' }),
    ).rejects.toThrow(/403/);
  });
});
