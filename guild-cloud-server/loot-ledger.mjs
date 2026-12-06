// [RoomFortyRecorder] Loot ledger (wave 5): who got what, from
// RCLootCouncil exports and hand entries, kept in <storage>/loot/ledger.json.
//
// FOUNDATION STUB (wu5/base), replaced by worker W3. Contract: docs/Loot.md
// "Ledger"; helpers in loot.mjs (kindOf, responseKey, SYSTEM_KINDS,
// COUNCIL_KINDS, seasonAt, createJsonStore, notify, team).
//
//   GET    /loot/ledger               ?season=<sid>; own rows (lootView), everyone's (lootEdit)
//   POST   /loot/ledger/preview       { text } RCLC JSON export -> rows, matches, warnings (lootEdit)
//   POST   /loot/ledger/import        { text } -> saved, deduped on RCLC id (lootEdit)
//   POST   /loot/ledger/entry         a hand entry or a fix (lootEdit)
//   DELETE /loot/ledger/entry/:id     (lootEdit)

export const createLootLedger = (context) => {
  void context;
  const handle = async (req, res, rest, io) => io.fail(res, 501, 'The loot ledger is not built yet (wave 5)');
  return {
    handle,
    flush: async () => {},
    /** Ledger rows for a season (loot-overview.mjs). */
    rowsOf: async () => [],
  };
};
