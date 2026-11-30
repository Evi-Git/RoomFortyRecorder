// [RoomFortyRecorder] Tells the guild server which app version is calling
// (the Members list shows it). Sent only to the guild server's own API, never
// to R2 presigned URLs or any other host. Pure: no Electron, no network.
import type { AxiosInstance } from 'axios';

export const APP_VERSION_HEADER = 'X-App-Version';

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

/**
 * Make every request this axios instance sends to the guild API carry
 * X-App-Version. `getVersion` is read per request (cheap) so it can't throw
 * at start-up; an unusable version sends nothing.
 */
export const installAppVersionHeader = (
  instance: AxiosInstance,
  apiBase: string,
  getVersion: () => string,
) => {
  instance.interceptors.request.use((config) => {
    if (!isGuildApiUrl(config.url, apiBase)) return config;
    let version: unknown;
    try {
      version = getVersion();
    } catch {
      return config;
    }
    if (isSendableVersion(version)) {
      config.headers.set(APP_VERSION_HEADER, version);
    }
    return config;
  });
};
