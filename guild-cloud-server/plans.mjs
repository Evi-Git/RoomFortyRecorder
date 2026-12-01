// [RoomFortyRecorder] Cooldown plans (WoWUtils wave 2): the `plan` shared
// document type (collab.mjs) and the plan list.
//
// One plan per boss, difficulty and raid week: doc id
// `<encounterId>-<difficultyId>-<yyyy>-<mm>-<dd>`, the date being that week's
// US reset (Tuesday, 15:00 UTC). The data shape, who may change what and the
// limits are in the wave 2a contract (claude/worker-blueprints-wu2a.md in the
// project; docs/CooldownPlans.md in the repo once written).
//
// FOUNDATION STUB (wu2a/base): the `plan-type` worker fills this in.

/** The collab type name. */
export const PLAN_TYPE = 'plan';

/**
 * Register the `plan` document type on a collab engine.
 * @param {ReturnType<import('./collab.mjs').createCollab>} collab
 */
export const registerPlanType = (collab) => {
  void collab;
};

/**
 * GET /api/guild/:guild/plans?encounterId=&difficultyId= : the plans that
 * exist (newest week first).
 * @param {object} options
 * @param {string} options.storage the server's storage folder
 */
export const createPlans = ({ storage } = {}) => {
  void storage;
  const handle = async (req, res, rest, { json, fail }) => {
    void req;
    void rest;
    void json;
    return fail(res, 501, 'Cooldown plans are not built yet');
  };
  return { handle };
};
