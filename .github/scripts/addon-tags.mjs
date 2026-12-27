// The addon as it was in the newest releases, for the release pre-flights: a
// Toolkit release (v*) carries the addon too, so both kinds of tag count.

import { execFileSync } from 'node:child_process';

export const MANIFEST = 'assets/addon/manifest.json';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

/** `a - b` for two plain `x.y.z` versions. */
export const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/** True when two manifests list the same files with the same checksums. */
export const sameFiles = (a, b) => {
  const key = (m) => JSON.stringify(Object.entries(m.files || {}).sort());
  return key(a) === key(b);
};

/**
 * The newest `v*` and `addon-v*` tags on origin, each with its addon manifest
 * (null for releases from before the addon): [{ name, kind, version, manifest }].
 */
export const releasedAddons = () => {
  const newest = {};
  for (const line of git('ls-remote', '--tags', '--refs', 'origin').split('\n')) {
    const m = line.match(/refs\/tags\/((v|addon-v)(\d+\.\d+\.\d+))$/);
    if (!m) continue;
    const [, name, kind, version] = m;
    if (!newest[kind] || compareVersions(version, newest[kind].version) > 0) newest[kind] = { name, kind, version };
  }
  // The workflow's checkout is shallow and has no tags: fetch each one by name.
  const depth = git('rev-parse', '--is-shallow-repository').trim() === 'true' ? ['--depth=1'] : [];
  return Object.values(newest).map(({ name, kind, version }) => {
    git('fetch', '--quiet', '--no-tags', ...depth, 'origin', `refs/tags/${name}`);
    const has = git('ls-tree', 'FETCH_HEAD', '--', MANIFEST).trim();
    return { name, kind, version, manifest: has ? JSON.parse(git('show', `FETCH_HEAD:${MANIFEST}`)) : null };
  });
};
