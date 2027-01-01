import { DOWNLOADS, pickTestVersion } from '../../main/testVersion';

const release = (version: string, patch: Record<string, unknown> = {}) => ({
  tag_name: `v${version}`,
  draft: false,
  prerelease: true,
  assets: ['latest.yml', `RoomFortyToolkit-Setup${version}.exe`].map(
    (name) => ({ name, state: 'uploaded' }),
  ),
  ...patch,
});

const pick = (releases: unknown, current = '1.9.202') =>
  pickTestVersion(releases, current)?.version ?? null;

describe('pickTestVersion', () => {
  it('takes the newest pre-release by number, with our own address', () => {
    const list = [release('1.9.203'), release('1.9.210'), release('1.9.204')];
    expect(pickTestVersion(list, '1.9.202')).toEqual({
      version: '1.9.210',
      feed: `${DOWNLOADS}v1.9.210/`,
    });
  });

  it('offers nothing that is not newer than this app', () => {
    expect(pick([release('1.9.202'), release('1.9.201')])).toBeNull();
  });

  it('a newer published version comes first', () => {
    const live = release('1.9.205', { prerelease: false });
    expect(pick([release('1.9.204'), live])).toBeNull();
    expect(pick([live, release('1.9.206')])).toBe('1.9.206');
  });

  it('ignores drafts, addon releases and odd tags', () => {
    expect(
      pick([
        release('1.9.204', { draft: true }),
        release('1.9.204', { tag_name: 'addon-v1.9.204' }),
        release('1.9.204', { tag_name: 'v1.9.204-beta.1' }),
        release('1.9.204', { tag_name: 'v1.9.204/../x' }),
        release('1.9.204', { tag_name: undefined }),
        null,
      ]),
    ).toBeNull();
  });

  it('needs the installer and latest.yml, both fully uploaded', () => {
    const { assets } = release('1.9.204');
    expect(pick([release('1.9.204', { assets: [assets[0]] })])).toBeNull();
    expect(pick([release('1.9.204', { assets: [assets[1]] })])).toBeNull();
    expect(pick([release('1.9.204', { assets: undefined })])).toBeNull();
    expect(
      pick([
        release('1.9.204', {
          assets: [assets[0], { ...assets[1], state: 'starter' }],
        }),
      ]),
    ).toBeNull();
  });

  it('anything but a list is nothing', () => {
    expect(pick({ message: 'rate limited' })).toBeNull();
    expect(pick(undefined)).toBeNull();
  });
});
