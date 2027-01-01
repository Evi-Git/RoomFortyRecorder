/**
 * [RoomFortyRecorder] Test versions: a Toolkit release that is still a GitHub
 * pre-release. The normal update check reads `releases/latest`, which leaves
 * them out; the owner can ask for one on the Updates page.
 *
 * Pure, so it can be tested without Electron. The feed address is made here
 * from the tag, never taken from an answer.
 */
import semver from 'semver';

const TAG_RE = /^v(\d+\.\d+\.\d+)$/;

export const DOWNLOADS =
  'https://github.com/Evi-Git/RoomFortyRecorder/releases/download/';

export type TestVersion = { version: string; feed: string };

type ReleaseJson = {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
};

/** An update needs both; without `latest.yml` there is no checksum to check. */
const isComplete = (release: ReleaseJson, version: string) => {
  const names = (Array.isArray(release.assets) ? release.assets : [])
    .filter((a) => a?.state === 'uploaded')
    .map((a) => a.name);
  return (
    names.includes('latest.yml') &&
    names.includes(`RoomFortyToolkit-Setup${version}.exe`)
  );
};

/**
 * The newest test version above both this app and the newest published
 * version (that one downloads by itself), or null.
 */
export const pickTestVersion = (
  releases: unknown,
  current: string,
): TestVersion | null => {
  if (!Array.isArray(releases)) return null;
  let floor = current;
  let best: string | null = null;
  for (const release of releases as ReleaseJson[]) {
    const tag = release?.tag_name;
    const version = typeof tag === 'string' ? TAG_RE.exec(tag)?.[1] : undefined;
    if (!version || release.draft !== false) continue;
    if (release.prerelease === false) {
      if (semver.gt(version, floor)) floor = version;
    } else if (
      release.prerelease === true &&
      isComplete(release, version) &&
      (!best || semver.gt(version, best))
    ) {
      best = version;
    }
  }
  return best && semver.gt(best, floor)
    ? { version: best, feed: `${DOWNLOADS}v${best}/` }
    : null;
};
