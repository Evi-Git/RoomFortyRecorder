import axios, { AxiosRequestConfig } from 'axios';
import {
  installAppVersionHeader,
  isGuildApiUrl,
  isSendableVersion,
} from '../../main/appVersionHeader';

const API = 'https://guild.example.com/api';

const run = async (url: string, version: () => string = () => '1.9.178') => {
  let seen: AxiosRequestConfig | undefined;
  const http = axios.create({
    adapter: async (config) => {
      seen = config;
      return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
    },
  });
  installAppVersionHeader(http, API, version);
  await http.get(url);
  return seen?.headers as { get(name: string): unknown };
};

describe('X-App-Version', () => {
  it('is sent to the guild API', async () => {
    const headers = await run(`${API}/guild/Room%20Forty/pulldesk/config`);
    expect(headers.get('X-App-Version')).toBe('1.9.178');
  });

  it('is not sent to presigned storage URLs or other hosts', async () => {
    const r2 = await run(
      'https://abc.r2.cloudflarestorage.com/bucket/v.mp4?X-Amz=1',
    );
    expect(r2.get('X-App-Version')).toBeFalsy();
    const wowhead = await run('https://www.wowhead.com/spell=1');
    expect(wowhead.get('X-App-Version')).toBeFalsy();
    const lookalike = await run('https://guild.example.com/apiary/x');
    expect(lookalike.get('X-App-Version')).toBeFalsy();
  });

  it('is left off when the version is unusable or throws', async () => {
    expect((await run(`${API}/x`, () => '')).get('X-App-Version')).toBeFalsy();
    expect(
      (
        await run(`${API}/x`, () => {
          throw new Error('no app');
        })
      ).get('X-App-Version'),
    ).toBeFalsy();
  });

  it('validates like the server does', () => {
    expect(isSendableVersion('1.9.178')).toBe(true);
    expect(isSendableVersion('2.0.0-beta.1+build5')).toBe(true);
    expect(isSendableVersion('v1')).toBe(false);
    expect(isSendableVersion('1'.repeat(33))).toBe(false);
    expect(isSendableVersion('1.0 \n')).toBe(false);
  });

  it('matches the API base exactly', () => {
    expect(isGuildApiUrl(API, API)).toBe(true);
    expect(isGuildApiUrl(`${API}/x`, `${API}/`)).toBe(true);
    expect(isGuildApiUrl(undefined, API)).toBe(false);
  });
});
