// [RoomFortyRecorder] The officers' loot overview (wave 5): per player and
// per boss, who ranked what, their sim gains and what they already got.
//
// FOUNDATION STUB (wu5/base), replaced by worker W2. Contract: docs/Loot.md
// "Overview".
//
//   GET /loot/overview   (lootEdit)

export const createLootOverview = (context) => {
  void context;
  const handle = async (req, res, rest, io) => io.fail(res, 501, 'The loot overview is not built yet (wave 5)');
  return { handle };
};
