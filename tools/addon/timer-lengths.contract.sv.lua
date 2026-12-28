-- The timer lengths as the addon saves them in WTF/.../SavedVariables/RoomForty.lua.
-- Same pulls as timer-lengths.contract.json. A timer is { at, duration, ended, how }:
-- seconds from the pull, and how 1 = cast, 2 = canceled, 3 = still running at the end.
RoomFortyDB = {
  ["timerLog"] = {
    ["v"] = 1,
    ["pulls"] = {
      {
        ["id"] = "3010-15-1767657600",
        ["encounterId"] = 3010,
        ["difficultyId"] = 15,
        ["startedAt"] = 1767657600,
        ["seconds"] = 95.4,
        ["kill"] = false,
        ["build"] = "12.1.7.71586",
        ["bossMod"] = true,
        ["timers"] = {
          { 0.02, 12.5, 12.61, 1 },
          { 0.02, 30, 30.04, 1 },
          { 12.61, 25, 37.7, 1 },
          { 37.7, 25, 60.1, 2 },
          { 60.1, 8, 68.15, 1 },
          { 60.1, 40, 95.4, 3 },
        },
      },
      {
        ["id"] = "3010-15-1767658000",
        ["encounterId"] = 3010,
        ["difficultyId"] = 15,
        ["startedAt"] = 1767658000,
        ["seconds"] = 301,
        ["kill"] = true,
        ["build"] = "12.1.7.71586",
        ["bossMod"] = false,
        ["timers"] = {
          { -0.4, 12.5, 12.2, 1 },
        },
      },
    },
  },
}
