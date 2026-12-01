import {
  loadMine,
  MEMBERS_ME_SINCE,
  MEMBERS_SINCE,
  olderThan,
} from '../../renderer/home/cards/charactersMine';

const evi = { discordId: 'd1', userName: 'Evi', buckets: [], characters: [] };
const other = { ...evi, discordId: 'd2', userName: 'Other' };

type Answer =
  | { ok: true; data: unknown }
  | { ok: false; error: string; signedOut?: boolean };
const fake = (answers: Record<string, Answer>) => {
  const seen: string[] = [];
  const call = (async (request: { action: string }) => {
    seen.push(request.action);
    return answers[request.action] ?? { ok: false, error: 'Not found' };
  }) as never;
  return { call, seen };
};

test('the new route comes with 1.9.180; older and unknown versions are told apart', () => {
  expect(MEMBERS_ME_SINCE).toEqual([1, 9, 180]);
  expect(olderThan('1.9.179', MEMBERS_ME_SINCE)).toBe(true);
  expect(olderThan('1.9.180', MEMBERS_ME_SINCE)).toBe(false);
  expect(olderThan('1.10.0', MEMBERS_ME_SINCE)).toBe(false);
  expect(olderThan(null, MEMBERS_ME_SINCE)).toBe(false);
  expect(olderThan('1.9.177', MEMBERS_SINCE)).toBe(true);
  expect(olderThan('1.9.178', MEMBERS_SINCE)).toBe(false);
});

test('a new server: /members/me answers and the member list is never asked', async () => {
  const { call, seen } = fake({ membersMe: { ok: true, data: evi } });
  const r = await loadMine(call, 'A different display name', true);
  expect(r).toEqual({ ok: true, data: { unavailable: false, me: evi } });
  expect(seen).toEqual(['membersMe']);
});

test('an older server: only the member list, matched by display name', async () => {
  const { call, seen } = fake({
    members: { ok: true, data: { members: [evi, other] } },
  });
  const r = await loadMine(call, ' evi ', false);
  expect(r).toEqual({ ok: true, data: { unavailable: false, me: evi } });
  expect(seen).toEqual(['members']);
});

test('two members with your name: no guess', async () => {
  const { call } = fake({
    members: {
      ok: true,
      data: { members: [evi, { ...evi, discordId: 'd9' }] },
    },
  });
  expect(await loadMine(call, 'Evi', false)).toEqual({
    ok: true,
    data: { unavailable: false, me: null },
  });
});

test('an unknown server version that turns out old: the 404 falls back to the list', async () => {
  for (const error of [
    'Not found',
    'The pull desk is not set up on the guild server yet.',
  ]) {
    const { call, seen } = fake({
      membersMe: { ok: false, error },
      members: { ok: true, data: { members: [evi] } },
    });
    const r = await loadMine(call, 'Evi', true);
    expect(r).toEqual({ ok: true, data: { unavailable: false, me: evi } });
    expect(seen).toEqual(['membersMe', 'members']);
  }
});

test('no route at all or signed out: the card is unavailable, not an error', async () => {
  const none = fake({
    membersMe: {
      ok: false,
      error: 'The pull desk is not set up on the guild server yet.',
    },
    members: {
      ok: false,
      error: 'The pull desk is not set up on the guild server yet.',
    },
  });
  expect(await loadMine(none.call, 'Evi', true)).toEqual({
    ok: true,
    data: { unavailable: true },
  });
  const out = fake({
    membersMe: { ok: false, error: 'Sign in first', signedOut: true },
  });
  expect(await loadMine(out.call, 'Evi', true)).toEqual({
    ok: true,
    data: { unavailable: true },
  });
  expect(out.seen).toEqual(['membersMe']);
});

test('a real failure on the new route is an error, and does not hide behind the list', async () => {
  const { call, seen } = fake({
    membersMe: { ok: false, error: 'The guild server did not answer.' },
    members: { ok: true, data: { members: [evi] } },
  });
  expect(await loadMine(call, 'Evi', true)).toEqual({
    ok: false,
    error: 'The guild server did not answer.',
  });
  expect(seen).toEqual(['membersMe']);
});
