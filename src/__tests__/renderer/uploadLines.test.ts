import type { PullUploadState, SignInState } from '../../main/types';
import {
  describeBackfill,
  describeNoPulls,
  describeUpload,
} from '../../renderer/uploadLines';

const at = new Date(2026, 10, 10, 21, 41).getTime();
const base: PullUploadState = {
  state: 'sent',
  encounterName: "Kith'ix",
  difficultyId: 16,
  result: 'wipe',
  at,
};

test('every state has a line, and the tone fits', () => {
  const tones = (
    [
      'waiting',
      'queued',
      'uploading',
      'retrying',
      'sent',
      'otherRaider',
      'undecided',
      'skipped',
      'notSignedIn',
      'failed',
    ] as const
  ).map((state) => describeUpload({ ...base, state }).tone);
  expect(tones).toEqual([
    'busy',
    'warn',
    'busy',
    'busy',
    'good',
    'quiet',
    'quiet',
    'quiet',
    'warn',
    'bad',
  ]);
});

test('lines name the pull, its time and the reason', () => {
  expect(describeUpload(base).text).toBe(
    "Kith'ix wipe (9:41 PM): your log was used.",
  );
  expect(
    describeUpload({
      ...base,
      state: 'failed',
      error: 'Guild server answered 502',
    }).text,
  ).toContain('(Guild server answered 502)');
});

test('backfill line', () => {
  expect(describeBackfill(null)).toBeNull();
  expect(describeBackfill({ at, uploaded: 2, files: 1 })).toBe(
    'Saved combat logs checked at 9:41 PM: sent 2 missing pulls.',
  );
  expect(describeBackfill({ at, uploaded: 0, files: 1 })).toContain(
    'nothing was missing',
  );
});

test('the full log sub-state is told honestly', () => {
  expect(describeUpload({ ...base, full: 'sending' }).text).toContain(
    'Sending the full log',
  );
  const failed = describeUpload({ ...base, full: 'failed' });
  expect(failed.tone).toBe('warn');
  expect(failed.text).toContain("full log wasn't sent");
  expect(describeUpload({ ...base, full: 'later' }).text).toContain(
    'automatic check',
  );
  expect(describeUpload({ ...base, full: 'refused' }).tone).toBe('warn');
  expect(describeUpload({ ...base, full: 'sent' }).text).toBe(
    describeUpload({ ...base, full: 'none' }).text,
  );
  expect(
    describeUpload({ ...base, state: 'retrying', attempt: 2 }).text,
  ).toContain('try 3');
});

describe('describeNoPulls', () => {
  const ok = { uploadOn: true, hasLogFolder: true } as const;
  test('says why, first reason wins', () => {
    expect(describeNoPulls({ ...ok, uploadOn: false })).toMatch(/is off/);
    expect(describeNoPulls({ ...ok, signIn: { state: 'signedOut' } })).toMatch(
      /sign in with Discord/,
    );
    expect(
      describeNoPulls({ ...ok, signIn: { state: 'expired', reason: 'x' } }),
    ).toMatch(/expired/);
    expect(describeNoPulls({ ...ok, hasLogFolder: false })).toMatch(
      /no combat log folder/,
    );
    expect(
      describeNoPulls({ ...ok, uploadOn: false, hasLogFolder: false }),
    ).toMatch(/is off/);
  });
  test('falls back to the plain line', () => {
    expect(describeNoPulls({ ...ok, signIn: { state: 'connected' } })).toBe(
      'No boss pulls seen since the app started.',
    );
  });
});

describe('describeNoPulls: every sign-in state', () => {
  const base = { uploadOn: true, hasLogFolder: true } as const;
  const line = (signIn: SignInState) => describeNoPulls({ ...base, signIn });
  test('off, refused, offline, connecting each say so', () => {
    expect(line({ state: 'off' })).toMatch(/guild cloud is off/);
    expect(line({ state: 'refused', reason: 'Not in the guild.' })).toContain(
      'Not in the guild.',
    );
    expect(line({ state: 'refused', reason: '' })).toMatch(/refused sign-in/);
    expect(line({ state: 'offline', attempt: 1, nextRetryAt: 0 })).toMatch(
      /Can't reach the guild server/,
    );
    expect(line({ state: 'connecting' })).toMatch(/Connecting/);
  });
  test('the folder hint points at the field above', () => {
    expect(describeNoPulls({ ...base, hasLogFolder: false })).toMatch(
      /retail log folder above/,
    );
  });
});
