-- Synthetic Data.lua fixture matching PR #280 `formatDataLua` output shape
-- (global `RoomForty_Data`, IIFE chunking, canonical numeric keys `[spellId]`).
RoomForty_Data = (function()
  local root = {
    schemaVersion = 1,
    bundleHash = "abcdef0123456789",
    generatedAt = "2026-12-14T12:00:00Z",
    week = "2026-12-15",
    plans = {
      {
        planId = "3420-16-2026-12-15",
        encounterId = 3420,
        difficultyId = 16,
        week = "2026-12-15",
        planRev = 1765680000100,
        version = 100,
        rows = {
          r1 = { name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN", spec = "Holy", order = 1, inactive = false },
          r2 = { name = "\195\133lexa", realm = "Area 52", key = "\195\133lexa-area52", class = "PRIEST", spec = "Discipline", order = 2, inactive = false },
        },
        cds = {
          c1 = { row = "r1", spellId = 31821, t = 20, timer = "pull", countdown = 3, note = "Fixture Aura Mastery" },
          c2 = { row = "r2", spellId = 62618, t = 135, countdown = 3, note = "Fixture Barrier" },
        },
        notes = {},
        abilities = {
          [444001] = { kind = "raid" },
        },
      },
    },
    bossTimelines = {
      ["3420-16"] = {
        encounterId = 3420,
        difficultyId = 16,
        duration = 330,
        phases = {
          { n = 1, t = 0, label = "P1" },
          { n = 2, t = 120, label = "P2" },
        },
        abilities = {
          [444001] = { name = "Void Eruption", count = 5, kind = "raid" },
        },
        casts = {
          { 15, 444001 },
        },
        truncated = false,
      },
    },
    roster = {
      players = {
        p1 = { name = "Alice", role = "healer" },
        p2 = { name = "Alexa", role = "healer" },
      },
      chars = {
        c1 = { player = "p1", name = "Aegispal", realm = "Area 52", key = "aegispal-area52", class = "PALADIN", spec = 65, status = "main" },
        c2 = { player = "p2", name = "\195\133lexa", realm = "Area 52", key = "\195\133lexa-area52", class = "PRIEST", spec = 256, status = "main" },
      },
      byCharacterKey = {
        ["aegispal-area52"] = "p1",
        ["\195\133lexa-area52"] = "p2",
      },
    },
    loot = {
      scope = "self",
      season = { id = "smid2", label = "Season 2" },
      items = {},
      chars = {},
    },
    timerOverrides = {},
  }
  return root
end)()
