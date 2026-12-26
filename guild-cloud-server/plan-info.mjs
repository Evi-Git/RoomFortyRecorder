// [RoomFortyRecorder] What the cooldown planner needs to know about the
// guild's pulls (wave 2b), for people who may see plans but not the
// Dashboard:
//   GET /api/guild/:guild/plans/bosses   bosses with pulls, by difficulty
//   GET /api/guild/:guild/plans/roster?encounterId=&difficultyId=
//                                        raiders seen on that boss lately
// The answers are in docs/CooldownPlans.md ("Bosses and roster").

const POSITIVE = /^[1-9][0-9]{0,7}$/;
const DIFFICULTIES = [14, 15, 16, 17];
const PULLS_LOOKED_AT = 10; // the newest pulls with a report
const PULLS_READ_MAX = 60; // reports read at most, when many pulls have none
const PLAYERS_MAX = 40;

// Spec ids by class token. Copied from src/main/constants.ts
// (specializationById); plan-info.test.mjs checks they still match.
const SPECS_BY_CLASS = {
  DEATHKNIGHT: [250, 251, 252],
  DEMONHUNTER: [577, 581, 1480],
  DRUID: [102, 103, 104, 105],
  EVOKER: [1467, 1468, 1473],
  HUNTER: [253, 254, 255],
  MAGE: [62, 63, 64],
  MONK: [268, 269, 270],
  PALADIN: [65, 66, 70],
  PRIEST: [256, 257, 258],
  ROGUE: [259, 260, 261],
  SHAMAN: [262, 263, 264],
  WARLOCK: [265, 266, 267],
  WARRIOR: [71, 72, 73],
};
export const CLASS_OF_SPEC = new Map(
  Object.entries(SPECS_BY_CLASS).flatMap(([cls, ids]) => ids.map((id) => [id, cls])),
);

const keyOf = (name) => String(name ?? '').trim().toLowerCase();

/**
 * @param {object} options
 * @param {() => object} options.pullDesk the pull desk (pullsFor, rosterOf)
 * @param {object} [options.members] members.mjs (allCharacters: every person's characters)
 * @param {() => Promise<Set<string>>} [options.savedIds] pull ids with a saved boss timeline
 */
export const createPlanInfo = ({ pullDesk, members, savedIds } = {}) => {
  const bosses = async () => {
    const saved = (await savedIds?.()) ?? new Set();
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
      // A kill counts with its full log, or with the timeline saved from it (the log may be gone).
      if (p.result === 'kill' && (p.hasFull || saved.has(p.id))) b.hasTimeline = true;
      if (p.startedAt > b.lastPullAt) {
        b.lastPullAt = p.startedAt;
        if (p.encounterName) b.encounterName = p.encounterName;
      }
      byBoss.set(key, b);
    }
    return [...byBoss.values()].sort((a, b) => b.lastPullAt - a.lastPullAt);
  };

  // Raiders in the newest pulls of a boss and difficulty.
  const roster = async (encounterId, difficultyId) => {
    const desk = pullDesk();
    const pulls = desk
      .pullsFor(encounterId, difficultyId)
      .filter((p) => !p.reset)
      .sort((a, b) => b.startedAt - a.startedAt);
    const seen = new Map(); // lower-case name -> entry
    let used = 0;
    let read = 0;
    for (const pull of pulls) {
      if (used >= PULLS_LOOKED_AT || read >= PULLS_READ_MAX) break;
      read += 1;
      // eslint-disable-next-line no-await-in-loop -- newest first, and we stop early
      const list = await desk.rosterOf?.(pull.id);
      if (!list) continue;
      used += 1;
      for (const person of list) {
        const key = keyOf(person?.name);
        if (!key) continue;
        const entry = seen.get(key) ?? { name: String(person.name).trim(), specId: 0, pulls: 0, lastSeenAt: 0 };
        // Newest first: the first pull seen is the latest; take the newest spec that is known.
        if (!entry.specId && person.specId > 0) entry.specId = person.specId;
        if (!entry.pulls) entry.lastSeenAt = pull.startedAt;
        entry.pulls += 1;
        seen.set(key, entry);
      }
    }
    // Linked characters: one match by name = realm and member; none or several = unknown.
    const byName = new Map();
    for (const c of members?.allCharacters?.() ?? []) {
      const key = keyOf(c.name);
      byName.set(key, [...(byName.get(key) ?? []), c]);
    }
    return [...seen.entries()]
      .sort(([, a], [, b]) => b.lastSeenAt - a.lastSeenAt || b.pulls - a.pulls || a.name.localeCompare(b.name))
      .slice(0, PLAYERS_MAX)
      .map(([key, e]) => {
        const matches = byName.get(key) ?? [];
        const one = matches.length === 1 ? matches[0] : null;
        return {
          name: e.name,
          realm: one?.realm ?? '',
          class: CLASS_OF_SPEC.get(e.specId) ?? '',
          specId: e.specId,
          pulls: e.pulls,
          lastSeenAt: e.lastSeenAt,
          member: one ? { discordId: one.discordId, userName: one.userName } : null,
        };
      });
  };

  const handle = async (req, res, rest, { json, fail, url }) => {
    if (req.method !== 'GET' || rest.length !== 1) return fail(res, 404, 'Unknown API route');
    if (rest[0] === 'bosses') return json(res, 200, { bosses: await bosses(), planLook: true }); // the app offers the look fields only then
    if (rest[0] === 'roster') {
      const q = url?.searchParams ?? new URL(req.url, 'http://x').searchParams;
      const rawE = q.get('encounterId') ?? '';
      const rawD = q.get('difficultyId') ?? '';
      if (!POSITIVE.test(rawE) || !/^[0-9]+$/.test(rawD) || !DIFFICULTIES.includes(Number(rawD))) {
        return fail(res, 400, 'Pick a boss and difficulty');
      }
      return json(res, 200, { players: await roster(Number(rawE), Number(rawD)) });
    }
    return fail(res, 404, 'Unknown API route');
  };
  return { handle };
};
