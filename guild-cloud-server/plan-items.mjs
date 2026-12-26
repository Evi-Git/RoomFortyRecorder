// [RoomFortyRecorder] Items on a cooldown plan (health potion, healthstone,
// on-use gear), for people who may see plans but not the Dashboard:
//   POST /api/guild/:guild/plans/items   { ids: [itemId, ...] }, 50 at most
// Answers { items: { "<id>": { name, icon, quality, useSpellId } }, pending }.
// `useSpellId` is 0 when the item has no "Use:" effect; `pending` counts ids
// still being fetched (ask again). Only these four fields leave the item cache.
// `failed` (only when there are any): ids that couldn't be looked up just now,
// as opposed to ids with no such item.

const MAX_IDS = 50;
const MAX_ITEM = 9999999;
const BAD_IDS = 'Pick an item by its number';

/**
 * @param {object} options
 * @param {() => object | null | undefined} options.journal  journal.mjs (`items`, `configured`)
 */
export const createPlanItems = ({ journal }) => {
  const handle = async (req, res, rest, { readBody, json, fail, can }) => {
    if (req.method !== 'POST' || rest.length !== 0) return fail(res, 404, 'Unknown API route');
    if (!(await can('planView'))) return fail(res, 403, 'Your Discord role cannot see cooldown plans');
    const body = await readBody(req);
    const ids = body?.ids;
    if (!Array.isArray(ids) || ids.length > MAX_IDS) return fail(res, 400, BAD_IDS);
    if (!ids.every((id) => Number.isInteger(id) && id >= 1 && id <= MAX_ITEM)) return fail(res, 400, BAD_IDS);
    const source = journal();
    if (!source?.configured) return json(res, 200, { items: {}, pending: 0, ...(ids.length ? { failed: ids } : {}) });
    const got = await source.items(ids, MAX_IDS, 5000, { withUse: true });
    const items = {};
    for (const [id, item] of Object.entries(got.items)) {
      items[id] = {
        name: item.name || '',
        icon: item.icon || null,
        quality: item.quality || '',
        useSpellId: Number(item.useSpellId) || 0,
      };
    }
    return json(res, 200, { items, pending: got.pending, ...(got.failed ? { failed: got.failed } : {}) });
  };
  return { handle };
};
