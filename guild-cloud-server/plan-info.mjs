// [RoomFortyRecorder] What the cooldown planner needs to know about the
// guild's pulls (wave 2b), for people who may see plans but not the
// Dashboard:
//   GET /api/guild/:guild/plans/bosses   bosses with pulls, by difficulty
//   GET /api/guild/:guild/plans/roster?encounterId=&difficultyId=
//                                        raiders seen on that boss lately
// The answers are in docs/CooldownPlans.md ("Bosses and roster").
//
// FOUNDATION (wu2b/base): bosses works (kills with a full log count as
// having a timeline); roster answers an empty list. wu2b/server finishes it.

/**
 * @param {object} options
 * @param {() => object} options.pullDesk the pull desk (pullsFor, reportOf)
 * @param {object} options.members members.mjs (characters of each person)
 */
export const createPlanInfo = ({ pullDesk, members } = {}) => {
  void members;
  const bosses = () => {
    const byBoss = new Map();
    for (const p of pullDesk().pullsFor()) {
      if (p.reset) continue;
      const key = `${p.encounterId}-${p.difficultyId}`;
      const b = byBoss.get(key) ?? {
        encounterId: p.encounterId,
        encounterName: p.encounterName || `Boss ${p.encounterId}`,
        difficultyId: p.difficultyId,
        pulls: 0,
        kills: 0,
        lastPullAt: 0,
        hasTimeline: false,
      };
      b.pulls += 1;
      if (p.result === 'kill') b.kills += 1;
      if (p.result === 'kill' && p.hasFull) b.hasTimeline = true;
      if (p.startedAt > b.lastPullAt) {
        b.lastPullAt = p.startedAt;
        if (p.encounterName) b.encounterName = p.encounterName;
      }
      byBoss.set(key, b);
    }
    return [...byBoss.values()].sort((a, b) => b.lastPullAt - a.lastPullAt);
  };
  const handle = async (req, res, rest, { json, fail }) => {
    if (req.method !== 'GET' || rest.length !== 1) return fail(res, 404, 'Unknown API route');
    if (rest[0] === 'bosses') return json(res, 200, { bosses: bosses() });
    if (rest[0] === 'roster') return json(res, 200, { players: [] });
    return fail(res, 404, 'Unknown API route');
  };
  return { handle };
};
