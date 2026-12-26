import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanItems } from './plan-items.mjs';
import { matchRoute } from './routes.mjs';

const fakeJournal = ({ configured = true, items = {}, pending = 0, failed } = {}) => {
  const asked = [];
  return {
    asked,
    configured,
    items: async (...args) => {
      asked.push(args);
      return { items, pending, ...(failed && { failed }) };
    },
  };
};

const ask = async (journal, ids, { method = 'POST', allowed = true } = {}) => {
  let answer = null;
  await createPlanItems({ journal: () => journal }).handle({ method }, {}, [], {
    readBody: async () => ({ ids }),
    json: (res, status, data) => (answer = { status, data }),
    fail: (res, status, error) => (answer = { status, error }),
    can: async (key) => key === 'planView' && allowed,
  });
  return answer;
};

test('plan items: names, icons and use spells, 50 ids at most', async () => {
  const journal = fakeJournal({
    items: {
      5512: { name: 'Healthstone', icon: 'warlock_healthstone', quality: 'COMMON', useSpellId: 6262, itemClass: 0, mainStats: [] },
      7: { name: 'Old cache', icon: null, quality: '' },
    },
    pending: 1,
  });
  const got = await ask(journal, [5512, 7, 8]);
  assert.deepEqual(got, {
    status: 200,
    data: {
      items: {
        5512: { name: 'Healthstone', icon: 'warlock_healthstone', quality: 'COMMON', useSpellId: 6262 },
        7: { name: 'Old cache', icon: null, quality: '', useSpellId: 0 },
      },
      pending: 1,
    },
  });
  assert.deepEqual(journal.asked[0], [[5512, 7, 8], 50, 5000, { withUse: true }]);
  assert.equal((await ask(journal, Array.from({ length: 50 }, (_, i) => i + 1))).status, 200);
  assert.equal((await ask(journal, Array.from({ length: 51 }, (_, i) => i + 1))).status, 400);
});

test('plan items: needs planView, and bad ids are refused', async () => {
  const hit = matchRoute('POST', '/api/guild/g/plans/items');
  assert.equal(hit?.route?.access, 'planView');
  const journal = fakeJournal();
  assert.equal((await ask(journal, [5512], { allowed: false })).status, 403);
  for (const ids of [undefined, 5512, 'x', [0], [-1], [1.5], ['5512'], [10000000], [null]]) {
    assert.deepEqual(await ask(journal, ids), { status: 400, error: 'Pick an item by its number' }, JSON.stringify(ids));
  }
  assert.equal((await ask(journal, [5512], { method: 'GET' })).status, 404);
  assert.equal(journal.asked.length, 0);
});

test('plan items: says which ids could not be looked up', async () => {
  const got = await ask(fakeJournal({ failed: [8] }), [8, 9]);
  assert.deepEqual(got.data, { items: {}, pending: 0, failed: [8] });
});

test('plan items: no Blizzard keys answers an empty list', async () => {
  const off = fakeJournal({ configured: false });
  for (const journal of [off, null]) {
    assert.deepEqual(await ask(journal, [5512]), { status: 200, data: { items: {}, pending: 0, failed: [5512] } });
  }
  assert.equal(off.asked.length, 0);
});
