-- The personal layer as the addon saves it in WTF/.../SavedVariables/RoomForty.lua.
-- Same buckets as personal-contract.json (decisions/specs/w6-personal-layer.md).
-- "3010-15" is a tombstone (cleared in game); "3011-16" is a line, and an
-- edit to a plan line, with every field the `/rf timeline` editor saves; "0-16" has no rev (written before 0.2.3) and
-- counts as rev = max(op.at) * 1000, or 1 when it has no ops.
RoomFortyDB = {
  ["personalRemindersOwner"] = "f00dfacecafe",
  ["personalReminders"] = {
    ["3009-16"] = {
      ["rev"] = 1766260000001,
      ["overrides"] = {
        ["cd:c7k2m9"] = { ["muted"] = true, ["offset"] = -2 },
        ["note:n4q8z1"] = { ["hidden"] = true },
        ["cd:cgone00"] = { ["text"] = "My soak", ["ttsText"] = "soak", ["soundName"] = "Raid Warning", ["countdown"] = 3 },
      },
      ["custom"] = {
        { ["id"] = "paste:1766259000:1", ["kind"] = "reminder", ["source"] = "paste", ["at"] = 1766259000, ["baseRev"] = 1766250000000, ["timer"] = "pull", ["t"] = 45, ["ph"] = 1, ["pt"] = 45, ["tag"] = "everyone", ["text"] = "Spread" },
        { ["id"] = "paste:1766259000:2", ["kind"] = "line", ["source"] = "paste", ["at"] = 1766259000, ["baseRev"] = 1766250000000, ["text"] = "Healers stack left" },
      },
    },
    ["3011-16"] = {
      ["rev"] = 1766260000002,
      ["overrides"] = {
        ["cd:cfull00"] = { ["text"] = "Stone", ["itemId"] = 5512, ["displayType"] = "icontext", ["colors"] = { 0.5, 0.25, 1, 1 }, ["duration"] = 12, ["ttsDisabled"] = true, ["ttsText"] = "stone", ["ttsTimer"] = 1.5, ["soundName"] = "Raid Warning", ["countdown"] = 3, ["glowUnits"] = { "Mate", "Bob-Area52" }, ["tag"] = "65" },
        ["cd:cspell0"] = { ["spellId"] = 31884 },
        ["cd:cquiet0"] = { ["soundName"] = "", ["glowOff"] = true },
      },
      ["custom"] = {
        { ["id"] = "own:1766260000:1", ["kind"] = "reminder", ["source"] = "added", ["at"] = 1766260000, ["baseRev"] = 1766250000000, ["timer"] = "pull", ["t"] = 90, ["ph"] = 1, ["pt"] = 90, ["prePull"] = false, ["text"] = "Healthstone", ["spellId"] = 6262, ["duration"] = 8, ["displayType"] = "circle", ["colors"] = { 0.973, 0.443, 0.443, 1 }, ["tag"] = "65", ["ttsDisabled"] = true, ["ttsText"] = "Use your stone", ["ttsTimer"] = 1.5, ["soundName"] = "Raid Warning", ["countdown"] = 3, ["glowUnits"] = { "Mate", "Bob-Area52" } },
      },
    },
    ["3010-15"] = {
      ["rev"] = 1766260000003,
      ["overrides"] = {},
      ["custom"] = {},
    },
    ["0-16"] = {
      ["custom"] = {
        { ["id"] = "paste:1766200000:1", ["kind"] = "line", ["source"] = "paste", ["at"] = 1766200000, ["baseRev"] = 0, ["text"] = "Untagged paste" },
      },
    },
  },
}
