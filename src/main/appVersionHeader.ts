// [RoomFortyRecorder] Tells the guild server which app and WoW addon versions
// are calling (the Members list shows them). Sent only to the guild server's
// own API, never to R2 presigned URLs or any other host. Pure: no Electron, no
// network.
import type { AxiosInstance } from 'axios';

export const APP_VERSION_HEADER = 'X-App-Version';
export const ADDON_VERSION_HEADER = 'X-Addon-Version';
/** The addon folders were looked at and no addon is installed. */
export const NO_ADDON = 'none';

/** What the server accepts (guild-cloud-server): semver-ish, 32 chars at most. */
export const isSendableVersion = (version: unknown): version is string =>
  typeof version === 'string' &&
  version.length <= 32 &&
  /^[0-9][0-9A-Za-z.+-]*$/.test(version);

/** True for the guild server's API (`apiBase` is e.g. https://host/api). */
export const isGuildApiUrl = (url: string | undefined, apiBase: string) => {
  if (!url || !apiBase) return false;
  const base = apiBase.replace(/\/+$/, '');
  return (
    url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`)
  );
};

/** Null until something can answer (WowAddonSync registers itself). */
let addonVersionSource: (() => unknown) | null = null;

export const setAddonVersionSource = (source: (() => unknown) | null) => {
  addonVersionSource = source;
};

const readSafely = (read: (() => unknown) | null): unknown => {
  try {
    return read?.();
  } catch {
    return null;
  }
};

/**
 * Make every request this axios instance sends to the guild API carry
 * X-App-Version and X-Addon-Version. Both are read per request (cheap) so they
 * can't throw at start-up; an unusable one sends nothing.
 */
export const installAppVersionHeader = (
  instance: AxiosInstance,
  apiBase: string,
  getVersion: () => string,
) => {
  instance.interceptors.request.use((config) => {
    if (!isGuildApiUrl(config.url, apiBase)) return config;
    const version = readSafely(getVersion);
    if (isSendableVersion(version)) {
      config.headers.set(APP_VERSION_HEADER, version);
    }
    const addon = readSafely(addonVersionSource);
    if (addon === NO_ADDON || isSendableVersion(addon)) {
      config.headers.set(ADDON_VERSION_HEADER, addon);
    }
    return config;
  });
};
