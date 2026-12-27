/**
 * [RoomFortyRecorder] Addon-only updates: lets the Toolkit pick up a newer
 * Room Forty WoW addon from an `addon-v<version>` GitHub pre-release without a
 * new Toolkit build (`.github/workflows/addon-release.yml`).
 *
 * A downloaded addon is checked twice (the bundle against its `.sha256`, then
 * every file against the bundle's manifest), kept under
 * `<userData>/addon-updates/<version>/` in the same layout as `assets/addon/`,
 * and checked again on every start. `installBundledAddons` then installs from
 * whichever is newer: that folder or the addon built into the app.
 *
 * Pure Node (no Electron imports): HTTP is injected so it can be unit tested.
 */
import fs from 'fs';
import path from 'path';
import semver from 'semver';
import {
  atomicWriteFile,
  isSafeManifestPath,
  readBundledManifest,
  sha256Hex,
} from './addonInstaller';
import type { AddonManifest } from './types';

// 100 per page costs the same one request and keeps the newest `addon-v*`
// in view behind many Toolkit releases (`#289 N6`).
export const ADDON_RELEASES_URL =
  'https://api.github.com/repos/Evi-Git/RoomFortyRecorder/releases?per_page=100';
/** Assets are only downloaded from this repo's own releases (`#289 N8`). */
export const ADDON_DOWNLOAD_PREFIX =
  'https://github.com/Evi-Git/RoomFortyRecorder/releases/download/';

const TAG_RE = /^addon-v(\d+\.\d+\.\d+)$/;
const CURRENT_FILE = 'current.json';
/** The bundle is ~0.6 MB today; refuse anything absurd. */
export const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;

export type AddonRelease = {
  tag: string;
  version: string;
  bundleUrl: string;
  sha256Url: string;
};

export type AddonSource = { root: string; manifest: AddonManifest };

export type HttpGet = (
  url: string,
  opts: { binary?: boolean; etag?: string | null },
) => Promise<{
  status: number;
  data: Buffer | unknown;
  etag?: string | null;
}>;

type ReleaseAsset = { name?: unknown; browser_download_url?: unknown };
type ReleaseJson = {
  tag_name?: unknown;
  draft?: unknown;
  assets?: unknown;
};

/** Newest published `addon-v*` release that carries its bundle and checksum. */
export const pickNewestAddonRelease = (
  releases: unknown,
): AddonRelease | null => {
  if (!Array.isArray(releases)) return null;
  let best: AddonRelease | null = null;
  for (const raw of releases as ReleaseJson[]) {
    if (!raw || typeof raw !== 'object' || raw.draft === true) continue;
    const m = typeof raw.tag_name === 'string' && TAG_RE.exec(raw.tag_name);
    if (!m) continue;
    const version = m[1];
    const name = `roomforty-addon-${version}.json`;
    const assets = Array.isArray(raw.assets)
      ? (raw.assets as ReleaseAsset[])
      : [];
    const urlOf = (n: string) => {
      const a = assets.find((x) => x && x.name === n);
      const url = a && a.browser_download_url;
      return typeof url === 'string' && url.startsWith(ADDON_DOWNLOAD_PREFIX)
        ? url
        : null;
    };
    const bundleUrl = urlOf(name);
    const sha256Url = urlOf(`${name}.sha256`);
    if (!bundleUrl || !sha256Url) continue;
    if (!best || semver.gt(version, best.version)) {
      best = { tag: raw.tag_name as string, version, bundleUrl, sha256Url };
    }
  }
  return best;
};

/**
 * "1.9.192", "v1.9.192" or "1.10" -> "x.y.z"; null when there is no number.
 *
 * Not `semver.coerce`: release builds link release/app/node_modules into src/,
 * so webpack bundles the semver 5.1.1 found there, not the root 7.x that tests
 * and types see. 5.1.1 has no `coerce`, and every addon check threw (1.9.194).
 */
const plainVersion = (text: string): string | null => {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(text);
  if (!m) return null;
  // Through Number: semver throws on "1.09" and on numbers past 2^53.
  const parts = [m[1], m[2] ?? '0', m[3] ?? '0'].map(Number);
  return parts.every(Number.isSafeInteger) ? parts.join('.') : null;
};

/** Whether this Toolkit is new enough for an addon manifest. */
export const toolkitCanRun = (
  manifest: Pick<AddonManifest, 'minToolkit'>,
  appVersion: string,
): boolean => {
  if (!manifest.minToolkit) return true;
  const min = plainVersion(manifest.minToolkit);
  const app = plainVersion(appVersion);
  if (!min || !app) return true;
  return semver.gte(app, min);
};

/** The newer of the built-in addon and a downloaded one (built-in wins a tie). */
export const chooseAddonSource = (
  builtIn: AddonSource | null,
  downloaded: AddonSource | null,
): AddonSource | null => {
  if (!downloaded) return builtIn;
  if (!builtIn) return downloaded;
  const a = semver.valid(downloaded.manifest.version);
  const b = semver.valid(builtIn.manifest.version);
  if (a && b && semver.gt(a, b)) return downloaded;
  return builtIn;
};

const verifyFolder = async (
  root: string,
  manifest: AddonManifest,
): Promise<boolean> => {
  for (const [rel, hash] of Object.entries(manifest.files)) {
    if (!isSafeManifestPath(rel)) return false;
    try {
      const bytes = await fs.promises.readFile(path.join(root, rel));
      if (sha256Hex(bytes) !== hash) return false;
    } catch {
      return false;
    }
  }
  return true;
};

/**
 * The downloaded addon named by `<cacheDir>/current.json`, if every file is
 * still intact. Anything else (missing, edited, half written) returns null and
 * the Toolkit falls back to its built-in addon.
 */
export const readDownloadedAddon = async (
  cacheDir: string,
): Promise<AddonSource | null> => {
  try {
    const cur = JSON.parse(
      await fs.promises.readFile(path.join(cacheDir, CURRENT_FILE), 'utf8'),
    ) as { version?: unknown };
    if (typeof cur.version !== 'string' || !semver.valid(cur.version)) {
      return null;
    }
    const root = path.join(cacheDir, cur.version);
    const manifest = await readBundledManifest(root);
    if (!manifest || manifest.version !== cur.version) return null;
    if (!(await verifyFolder(root, manifest))) return null;
    return { root, manifest };
  } catch {
    return null;
  }
};

/**
 * Check a downloaded bundle against its `.sha256` line and every file against
 * the manifest inside it. Throws with a plain reason on any mismatch.
 */
export const parseAddonBundle = (
  bytes: Buffer,
  sha256Text: string,
  expectedVersion: string,
): { manifest: AddonManifest; files: Map<string, Buffer> } => {
  if (bytes.length > MAX_BUNDLE_BYTES) {
    throw new Error('Addon bundle is too large');
  }
  const expectedSha = String(sha256Text).trim().split(/\s+/)[0]?.toLowerCase();
  if (!expectedSha || !/^[0-9a-f]{64}$/.test(expectedSha)) {
    throw new Error('Addon checksum file is malformed');
  }
  if (sha256Hex(bytes) !== expectedSha) {
    throw new Error('Addon bundle does not match its checksum');
  }
  const parsed = JSON.parse(bytes.toString('utf8')) as {
    format?: unknown;
    manifest?: Partial<AddonManifest>;
    files?: Record<string, unknown>;
  };
  const m = parsed.manifest;
  if (
    parsed.format !== 1 ||
    !m ||
    typeof m.version !== 'string' ||
    !m.files ||
    typeof m.files !== 'object' ||
    !parsed.files ||
    typeof parsed.files !== 'object'
  ) {
    throw new Error('Addon bundle has an unknown format');
  }
  if (m.version !== expectedVersion) {
    throw new Error(
      `Addon bundle says v${m.version}, but the release is v${expectedVersion}`,
    );
  }
  const files = new Map<string, Buffer>();
  const hashes: Record<string, string> = {};
  for (const [rel, hash] of Object.entries(m.files)) {
    if (!isSafeManifestPath(rel) || rel === 'manifest.json') {
      throw new Error(`Addon bundle has an unsafe path: ${rel}`);
    }
    const b64 = parsed.files[rel];
    if (typeof hash !== 'string' || typeof b64 !== 'string') {
      throw new Error(`Addon bundle is missing ${rel}`);
    }
    const fileBytes = Buffer.from(b64, 'base64');
    if (sha256Hex(fileBytes) !== hash.toLowerCase()) {
      throw new Error(`Addon file ${rel} does not match the manifest`);
    }
    files.set(rel, fileBytes);
    hashes[rel] = hash.toLowerCase();
  }
  if (files.size === 0) throw new Error('Addon bundle is empty');
  const manifest: AddonManifest = {
    version: m.version,
    ...(typeof m.interfaceVersion === 'string'
      ? { interfaceVersion: m.interfaceVersion }
      : {}),
    ...(typeof m.minToolkit === 'string' ? { minToolkit: m.minToolkit } : {}),
    files: hashes,
  };
  return { manifest, files };
};

/**
 * Write a verified bundle to `<cacheDir>/<version>/` (through a staging
 * folder), point `current.json` at it, and remove older downloads.
 *
 * `keep` names a version folder that may still be installing from (the one
 * the Toolkit used until now); it is left for the next update to remove.
 * Removing old folders is best effort: a locked folder (Windows `EBUSY`)
 * never fails the update (`#289 N3`).
 */
export const stageAddonBundle = async (
  cacheDir: string,
  manifest: AddonManifest,
  files: Map<string, Buffer>,
  opts: { keep?: string | null } = {},
): Promise<AddonSource> => {
  await fs.promises.mkdir(cacheDir, { recursive: true });
  const finalRoot = path.join(cacheDir, manifest.version);
  const staging = path.join(
    cacheDir,
    `.staging-${manifest.version}-${process.pid}`,
  );
  await fs.promises.rm(staging, { recursive: true, force: true });
  for (const [rel, bytes] of files) {
    const dst = path.join(staging, rel);
    await fs.promises.mkdir(path.dirname(dst), { recursive: true });
    await fs.promises.writeFile(dst, bytes);
  }
  await fs.promises.writeFile(
    path.join(staging, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  await fs.promises.rm(finalRoot, { recursive: true, force: true });
  await fs.promises.rename(staging, finalRoot);
  await atomicWriteFile(
    path.join(cacheDir, CURRENT_FILE),
    `${JSON.stringify({ version: manifest.version })}\n`,
  );
  const entries = await fs.promises.readdir(cacheDir).catch(() => []);
  await Promise.all(
    entries
      .filter(
        (e) =>
          e !== manifest.version &&
          e !== CURRENT_FILE &&
          (!opts.keep || e !== opts.keep),
      )
      .map((e) =>
        fs.promises
          .rm(path.join(cacheDir, e), { recursive: true, force: true })
          .catch(() => {}),
      ),
  );
  return { root: finalRoot, manifest };
};

export type AddonCheckResult =
  | { kind: 'none' } // no addon release published yet
  | { kind: 'notModified' } // releases list unchanged since the last check
  | { kind: 'current'; version: string } // newest release is already here
  | { kind: 'needsToolkit'; version: string; minToolkit: string }
  | { kind: 'downloaded'; source: AddonSource };

/**
 * One check: list releases (with ETag, so an unchanged list costs no GitHub
 * quota), and download the newest addon release when it is newer than
 * `haveVersion` and this Toolkit can run it.
 */
export const checkAddonRelease = async (opts: {
  get: HttpGet;
  cacheDir: string;
  appVersion: string;
  haveVersion: string | null;
  etag?: string | null;
  /** Versions already found to need a newer Toolkit (skip re-downloading). */
  needsToolkit?: Map<string, string>;
}): Promise<AddonCheckResult & { etag?: string | null }> => {
  const list = await opts.get(ADDON_RELEASES_URL, { etag: opts.etag ?? null });
  if (list.status === 304) return { kind: 'notModified', etag: opts.etag };
  if (list.status !== 200) {
    throw new Error(`GitHub answered ${list.status} for the addon releases`);
  }
  const etag = list.etag ?? null;
  const newest = pickNewestAddonRelease(list.data);
  if (!newest) return { kind: 'none', etag };
  if (opts.haveVersion && semver.valid(opts.haveVersion)) {
    if (!semver.gt(newest.version, opts.haveVersion)) {
      return { kind: 'current', version: opts.haveVersion, etag };
    }
  }
  const knownMin = opts.needsToolkit?.get(newest.version);
  if (knownMin) {
    return {
      kind: 'needsToolkit',
      version: newest.version,
      minToolkit: knownMin,
      etag,
    };
  }
  const [bundleRes, shaRes] = await Promise.all([
    opts.get(newest.bundleUrl, { binary: true }),
    opts.get(newest.sha256Url, { binary: true }),
  ]);
  if (bundleRes.status !== 200 || shaRes.status !== 200) {
    throw new Error(`Couldn't download addon v${newest.version}`);
  }
  const { manifest, files } = parseAddonBundle(
    Buffer.from(bundleRes.data as Buffer),
    Buffer.from(shaRes.data as Buffer).toString('utf8'),
    newest.version,
  );
  if (!toolkitCanRun(manifest, opts.appVersion)) {
    opts.needsToolkit?.set(newest.version, manifest.minToolkit as string);
    return {
      kind: 'needsToolkit',
      version: newest.version,
      minToolkit: manifest.minToolkit as string,
      etag,
    };
  }
  const source = await stageAddonBundle(opts.cacheDir, manifest, files, {
    keep: opts.haveVersion,
  });
  return { kind: 'downloaded', source, etag };
};
