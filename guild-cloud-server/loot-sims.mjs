// [RoomFortyRecorder] Loot sims (wave 5): Raidbots droptimizer and QE Live
// upgrade reports, fetched and parsed by the server, one record per
// character x content x spec x target count, kept in <storage>/loot/sims.json.
//
// FOUNDATION STUB (wu5/base). Neon replaces this file on `wu5/sims`
// (Request #2). Contract: docs/Loot.md "Sims"; helpers in loot.mjs
// (simKey, parseSimKey, targetsOf, contentOfDifficulty, slotGroup,
// createJsonStore, notify, table, team, currentSeason).
//
//   GET    /loot/sims                 own (lootView), everyone's (lootEdit)
//   POST   /loot/sims/preview         { text } -> parsed sim + candidate characters, nothing saved
//   POST   /loot/sims/import          { text, cid } -> saved (all or nothing)
//   DELETE /loot/sims/:cid/:key       one sim
//
// `context` is loot.mjs's shared context (see createLoot).

export const createLootSims = (context) => {
  void context;
  const handle = async (req, res, rest, io) => io.fail(res, 501, 'Sims are not built yet (wave 5)');
  return {
    handle,
    flush: async () => {},
    /** { [cid]: { [simKey]: record } } for these characters (loot-overview.mjs, Setups). */
    simsOf: async () => ({}),
  };
};
