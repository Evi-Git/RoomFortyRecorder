// [RoomFortyRecorder] What the cooldown planner needs to know about the
// guild's pulls (wave 2b), for people who may see plans but not the
// Dashboard:
//   GET /api/guild/:guild/plans/bosses   bosses with pulls, by difficulty
//   GET /api/guild/:guild/plans/roster?encounterId=&difficultyId=
//                                        raiders seen on that boss lately
// The answers are in docs/CooldownPlans.md ("Bosses and roster").
//
// FOUNDATION STUB (wu2b/base): answers empty lists. wu2b/server fills it in.

/**
 * @param {object} options
 * @param {() => object} options.pullDesk the pull desk (pullsFor, reportOf)
 * @param {object} options.members members.mjs (characters of each person)
 */
export const createPlanInfo = ({ pullDesk, members } = {}) => {
  void pullDesk;
  void members;
  const handle = async (req, res, rest, { json, fail }) => {
    if (req.method !== 'GET' || rest.length !== 1) return fail(res, 404, 'Unknown API route');
    if (rest[0] === 'bosses') return json(res, 200, { bosses: [] });
    if (rest[0] === 'roster') return json(res, 200, { players: [] });
    return fail(res, 404, 'Unknown API route');
  };
  return { handle };
};
