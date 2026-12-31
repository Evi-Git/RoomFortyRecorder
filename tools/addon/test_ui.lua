-- Theme, widgets, preview and the version check.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders = t.RF, t.Reminders

-- ---- 14. Wave 6.1c Settings UX, Widget Kit, Preview Mode & Version Matrix --

test("Wave 6.1c Theme: single Atmospheric Glass skin ignores legacy native override & Q10 resolves icons", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Profile.SetOverride("core.theme", "native")
  local pal = RF.Theme.GetPalette()
  assertEqual(pal.name, "Atmospheric Glass")
  assertTrue(pal.bgShell ~= nil and pal.accentCyan ~= nil and pal.specularTop ~= nil)

  -- Q10: spell texture > {rtN} > named raid marker > neutral note icon (never '?')
  _G.C_Spell = {
    GetSpellTexture = function(id)
      if id == 31821 then return "Interface\\Icons\\Spell_Holy_AuraMastery" end
      return nil
    end,
  }
  assertEqual(RF.Theme.ResolveReminderIcon(31821, "Aura Mastery"), "Interface\\Icons\\Spell_Holy_AuraMastery")
  assertEqual(RF.Theme.ResolveReminderIcon(nil, "Stack on {rt1} Star"), "Interface\\TargetingFrame\\UI-RaidTargetingIcon_1")
  assertEqual(RF.Theme.ResolveReminderIcon(nil, "Bait {skull} left"), "Interface\\TargetingFrame\\UI-RaidTargetingIcon_8")
  assertEqual(RF.Theme.ResolveReminderIcon(nil, "Use personal defensive"), RF.Theme.FALLBACK_NOTE_ICON)
  _G.C_Spell = nil
end)

test("Wave 6.1c Widgets: Q5 ClampStep clamps without wrapping & Escape stack isolates topmost dialog", function()
  assertEqual(RF.Widgets.ClampStep(500, 160, 420, 8), 420)
  assertEqual(RF.Widgets.ClampStep(10, 160, 420, 8), 160)
  assertEqual(RF.Widgets.ClampStep(165, 160, 420, 8), 168)
  assertEqual(RF.Widgets.ClampStep("notanumber", 10, 50, 5), 10)
  assertEqual(RF.Widgets.FormatNumber(268, 8), "268")
  assertEqual(RF.Widgets.FormatNumber(2.5, 0.5), "2.5")

  -- Independent Escape sub-dialog stack keeps ONLY topmost frame in UISpecialFrames
  _G.UISpecialFrames = { "SomeBlizzardFrame" }
  RF.Widgets.ResetDialogStack()
  local parentWin = { GetName = function() return "RF_Parent" end }
  local childDlg = { GetName = function() return "RF_Child" end }

  RF.Widgets.PushDialog(parentWin)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 1)
  assertEqual(RF.Widgets.GetTopDialogName(), "RF_Parent")
  assertEqual(#_G.UISpecialFrames, 2)
  assertEqual(_G.UISpecialFrames[2], "RF_Parent")

  RF.Widgets.PushDialog(childDlg)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 2)
  assertEqual(RF.Widgets.GetTopDialogName(), "RF_Child")
  assertEqual(#_G.UISpecialFrames, 2)
  assertEqual(_G.UISpecialFrames[2], "RF_Child")

  RF.Widgets.PopDialog(childDlg, false)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 1)
  assertEqual(RF.Widgets.GetTopDialogName(), "RF_Parent")
  assertEqual(#_G.UISpecialFrames, 2)
  assertEqual(_G.UISpecialFrames[2], "RF_Parent")

  RF.Widgets.PopDialog(parentWin, false)
  assertEqual(RF.Widgets.GetDialogStackDepth(), 0)
  assertEqual(#_G.UISpecialFrames, 1)
  assertEqual(_G.UISpecialFrames[1], "SomeBlizzardFrame")
  _G.UISpecialFrames = nil
end)

test("Wave 6.1c Profile: Q15 hidden outside raid by default, Q11 honest module metadata & Q13 profile CRUD", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  assertEqual(RF.Profile.Get("note.showOutsideRaid"), false)
  assertEqual(RF.Profile.Get("note.viewMode"), "personal")
  assertEqual(RF.Profile.Get("note.personalOnly"), true)

  RF.Profile.SetOverride("note.viewMode", "all")
  assertEqual(RF.Profile.Get("note.personalOnly"), false)

  -- Q11: no internal wave numbers in schema labels; Timers/Loot carry requiresModule
  local sawTimers, sawLoot = false, false
  for i = 1, #RF.Profile.SCHEMA do
    local item = RF.Profile.SCHEMA[i]
    assertFalse(string.find(item.label, "Wave 6", 1, true) ~= nil, "schema label should not expose internal wave numbers: " .. item.label)
    if item.page == "timers" then
      assertEqual(item.requiresModule, "Timers")
      sawTimers = true
    elseif item.page == "loot" then
      assertEqual(item.requiresModule, "Loot")
      sawLoot = true
    end
  end
  assertTrue(sawTimers and sawLoot)

  -- Q13: CreateProfile copies overrides, DeleteProfile switches back cleanly
  RF.Profile.SetOverride("reminders.barWidth", 320)
  local okCreate = RF.Profile.CreateProfile("Healing", "Default")
  assertTrue(okCreate)
  assertEqual(RF.Profile.GetActiveProfileName(), "Healing")
  assertEqual(RF.Profile.Get("reminders.barWidth"), 320)

  RF.Profile.ResetActiveProfileOverrides()
  assertEqual(RF.Profile.CountOverrides(), 0)
  assertTrue(RF.Profile.DeleteProfile("Healing"))
  assertEqual(RF.Profile.GetActiveProfileName(), "Default")
  assertFalse(RF.Profile.DeleteProfile("Default")) -- cannot delete last remaining profile
end)

test("Wave 6.1c Preview & Display: 5 anchors, looping countdown math, and group routing", function()
  local cfgs = RF.Preview.GetAnchorConfigs()
  assertEqual(#cfgs, 5)
  assertEqual(Reminders.Display.ResolveGroupKey("bar"), "remindersBars")
  assertEqual(Reminders.Display.ResolveGroupKey("icon"), "remindersIcons")
  assertEqual(Reminders.Display.ResolveGroupKey("text"), "remindersText")
  assertEqual(Reminders.Display.ResolveGroupKey("icontext"), "remindersText")
  assertEqual(Reminders.Display.ResolveGroupKey("circle"), "remindersCircles")
  assertEqual(Reminders.Display.ResolveGroupKey("unknown"), "remindersBars")

  local rem, prog = RF.Preview.GetSampleCountdown(2.0, 0.0, 8.0)
  assertEqual(rem, 6.0)
  assertEqual(prog, 0.75)
  assertEqual(RF.Preview.FormatRemaining(5.4, 3), "6")
  assertEqual(RF.Preview.FormatRemaining(2.4, 3), "2.4")
  assertEqual(RF.Preview.FormatRemaining(0.0, 3), "NOW!")
  assertEqual(Reminders.Display.GetSourceLabel("paste"), "Pasted Note")
  assertEqual(Reminders.Display.GetSourceLabel("serverUnsupported"), "Server Update Needed")
end)

test("Version check: every raider has a row, and whoever needs something is on top, by addon, plan and loot", function()
  local now, V = 1798500000 * 1000000, RF.VERSION
  local function answer(ver, rev, loot)
    return { ver = ver, plans = rev and 4 or 0, rev = rev or 0, hash = rev and "abc12345" or "none", loot = loot or "on" }
  end
  local responses = {
    fine = answer(V, now), lootoff = answer(V, now, "off"), lastweek = answer(V, now - 7), noplan = answer(V, nil),
    old = answer("0.1.0", now), later = answer(V, now, "paused"), left = answer(V, now), gone = answer(V, now),
  }
  local roster = {}
  for _, name in ipairs({ "Silent", "Old", "Noplan", "Lootoff", "Later", "Lastweek", "Gone", "Fine", "Away" }) do
    roster[string.lower(name)] = { name = name .. "-Area52", online = name ~= "Away" and name ~= "Gone" }
  end
  local rows, stats = RF.ReadyCheck.BuildVersionMatrixRows(responses, roster)
  local said = {}
  for i, r in ipairs(rows) do
    said[i] = table.concat({ r.name, r.state, r.rfText, r.planText, r.loot.text }, "|")
  end
  assertEqual(table.concat(said, "\n"), table.concat({
    "Old|needs|0.1.0, out of date|Up to date|Yes",
    "Silent|needs|No answer|—|No",
    "Lastweek|needs|" .. V .. "|Out of date|Yes",
    "Noplan|needs|" .. V .. "|Never synced|Yes",
    "Lootoff|needs|" .. V .. "|Up to date|No, loot council is off",
    "Fine|ready|" .. V .. "|Up to date|Yes",
    "left|ready|" .. V .. "|Up to date|Yes",
    "Later|ready|" .. V .. "|Up to date|Can't tell",
    "Gone|offline|" .. V .. "|Up to date|Yes",
    "Away|offline|Offline|—|—",
  }, "\n"))
  assertEqual(stats.total, 10)
  assertEqual(stats.responded, 8)
  assertEqual(stats.outdated, 1)
  assertEqual(stats.highestVer, V) -- the current addon, whatever its version

  -- Nobody has a plan: then nobody lacks one.
  rows = RF.ReadyCheck.BuildVersionMatrixRows({ a = { ver = V, plans = 0, rev = 0, hash = "abc", loot = "on" } }, { a = { name = "A" } })
  assertEqual(rows[1].planText, "No plan yet")
  assertEqual(rows[1].state, "ready")
end)

-- ---- 15. PR #284 Review Fixes (C1–C20): Pure Lua + Mocked-Frame IsWoW UI ---

test("PR #284 C1/C2/C11/C20: ReadyCheck roster realm normalization, numeric versions & VER_REQ addons", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()

  -- C11: numeric multi-segment comparison handles single-number BigWigs & 2-part semver
  assertEqual(RF.ReadyCheck.CompareVersions("v99", "v431"), -1)
  assertEqual(RF.ReadyCheck.CompareVersions("v431", "v99"), 1)
  assertEqual(RF.ReadyCheck.CompareVersions("1.9", "1.10"), -1)
  assertEqual(RF.ReadyCheck.CompareVersions("1.10", "1.9"), 1)
  assertEqual(RF.ReadyCheck.CompareVersions("1.0", "1.0.0"), 0)

  -- C1: CollectCurrentRoster appends GetNormalizedRealmName() to realm-less same-realm raiders
  _G.IsInRaid = function() return true end
  _G.IsInGroup = function() return true end
  _G.GetNumGroupMembers = function() return 3 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function(u)
    if u == "player" then return "Alpha", "Area52" end
    return nil
  end
  _G.UnitClass = function() return "Paladin", "PALADIN" end
  _G.GetRaidRosterInfo = function(idx)
    if idx == 1 then return "Alpha", 2, 1, 80, "Paladin", "PALADIN", nil, true end
    if idx == 2 then return "Bravo", 0, 1, 80, "Priest", "PRIEST", nil, true end
    if idx == 3 then return "Charlie-Illidan", 0, 1, 80, "Mage", "MAGE", nil, true end
  end

  local roster = RF.ReadyCheck.CollectCurrentRoster()
  local responses = {
    [RF.AddonKey("Alpha-Area52")] = { sender = "Alpha-Area52", ver = "0.1.0", plans = 1, rev = 100, hash = "abcd1234", addons = {} },
  }
  local rows, stats = RF.ReadyCheck.BuildVersionMatrixRows(responses, roster, {})
  assertEqual(stats.total, 3, "same-realm player must merge with VER_RES without duplicating")
  assertEqual(stats.responded, 1)
  assertTrue(roster["bravo-area52"] ~= nil, "same-realm raid member gets normalized realm key")
  assertTrue(roster["charlie-illidan"] ~= nil, "cross-realm raid member keeps own realm key")

  -- Party branch also appends realm for realm-less party members
  _G.IsInRaid = function() return false end
  _G.GetNumGroupMembers = function() return 2 end
  _G.UnitName = function(u)
    if u == "player" then return "Alpha", "" end
    if u == "party1" then return "Delta", "" end
    return nil
  end
  _G.UnitIsConnected = function() return true end
  local partyRoster = RF.ReadyCheck.CollectCurrentRoster()
  assertTrue(partyRoster["alpha-area52"] ~= nil)
  assertTrue(partyRoster["delta-area52"] ~= nil)

  _G.IsInRaid = nil
  _G.IsInGroup = nil
  _G.GetNumGroupMembers = nil
  _G.GetNormalizedRealmName = nil
  _G.UnitName = nil
  _G.UnitClass = nil
  _G.GetRaidRosterInfo = nil
  _G.UnitIsConnected = nil

  -- C2: HandleVersionRequest answers for caller's requested addon list (capped at 6)
  _G.C_AddOns = {
    GetAddOnMetadata = function(name, field)
      if field ~= "Version" then return nil end
      local map = { Details = "v2026.1", WeakAuras = "5.19.0", BigWigs = "v431" }
      return map[name]
    end,
  }
  local res = RF.ReadyCheck.HandleVersionRequest({
    ver = "0.1.0",
    addons = { "Details", "WeakAuras", "A3", "A4", "A5", "A6", "BigWigs" },
  })
  assertEqual(res.addons.Details, "v2026.1")
  assertEqual(res.addons.WeakAuras, "5.19.0")
  assertEqual(res.addons.BigWigs, nil, "7th requested addon must be capped at 6")
  _G.C_AddOns = nil
end)

test("PR #284 C6/C12/C14/C15: Profile defaults on grid, legacy migrations, specProfiles prune & no barRoleGlyphs", function()
  -- C6: barRoleGlyphs removed from defaults
  assertEqual(RF.Profile.DEFAULTS["reminders.barRoleGlyphs"], nil)

  -- C12: every schema slider default sits squarely on its step grid
  for i = 1, #RF.Profile.SCHEMA do
    local item = RF.Profile.SCHEMA[i]
    if item.kind == "slider" then
      local def = RF.Profile.DEFAULTS[item.key]
      assertEqual(RF.Widgets.ClampStep(def, item.min, item.max, item.step), def,
        "default off slider grid for " .. item.key)
    end
  end

  -- C14 / C23 / C26: legacy note.personalOnly=false, anchors.reminders (240x34) & anchors.raidNote (280x210)
  -- migrate once to TOPLEFT in ensureDB, delete anchors.reminders, and Reset + Create Copy stays reset.
  _G.RoomFortyDB = {
    activeProfile = "Default",
    profiles = {
      Default = {
        overrides = { ["note.personalOnly"] = false },
        guildSnapshot = {},
        anchors = {
          reminders = { point = "CENTER", relPoint = "CENTER", x = -120, y = 44 },
          raidNote = { point = "CENTER", relPoint = "CENTER", x = -500, y = 100 },
        },
      },
    },
  }
  RF.Profile.Init()
  assertEqual(RF.Profile.Get("note.viewMode"), "all")
  local migratedAnchor = RF.Profile.GetAnchor("remindersBars", nil)
  assertTrue(migratedAnchor ~= nil)
  assertEqual(migratedAnchor.point, "TOPLEFT")
  assertEqual(migratedAnchor.x, -240, "old 240x34 CENTER (-120,44) -> TOPLEFT x=-240")
  assertEqual(migratedAnchor.y, 61, "old 240x34 CENTER (-120,44) -> TOPLEFT y=61")
  assertEqual(_G.RoomFortyDB.profiles.Default.anchors.reminders, nil, "C26: legacy anchors.reminders must be cleared")

  local migratedNote = RF.Profile.GetAnchor("raidNote", nil)
  assertTrue(migratedNote ~= nil)
  assertEqual(migratedNote.point, "TOPLEFT")
  assertEqual(migratedNote.x, -640, "old default 280x210 CENTER (-500,100) -> TOPLEFT x=-640")
  assertEqual(migratedNote.y, 205, "old default 280x210 CENTER (-500,100) -> TOPLEFT y=205")

  -- C26: Reset Bars, then Create Copy must NOT resurrect the 1.9.192 Bars position
  RF.Profile.ResetAnchor("remindersBars")
  assertEqual(RF.Profile.GetAnchor("remindersBars", nil), nil)
  assertTrue(RF.Profile.CreateProfile("CopyAfterReset", "Default"))
  assertEqual(RF.Profile.GetAnchor("remindersBars", nil), nil)
  assertTrue(RF.Profile.DeleteProfile("CopyAfterReset"))

  -- Resetting note.viewMode back to default must not re-migrate on subsequent GetDB()
  RF.Profile.ResetToGuildDefault("note.viewMode")
  RF.Profile.GetDB()
  assertEqual(RF.Profile.Get("note.viewMode"), "personal")

  -- C15: DeleteProfile removes dangling specProfiles bindings
  assertTrue(RF.Profile.CreateProfile("MythicHeal", "Default"))
  _G.RoomFortyDB.specProfiles[256] = "MythicHeal"
  assertTrue(RF.Profile.DeleteProfile("MythicHeal"))
  assertEqual(_G.RoomFortyDB.specProfiles[256], nil)
end)

test("PR #284 C22: Overlapping /tk ver checks filter by reqId while accepting legacy 1.9.192 replies", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.SetInEncounter(false) -- an earlier test left a fight on
  RF.ReadyCheck.RunVersionCheck()
  local myReqId = RF.ReadyCheck.GetActiveVersionReqId()
  assertTrue(type(myReqId) == "string" and #myReqId > 0)

  -- Echoes reqId in VER_RES
  local echoed = RF.ReadyCheck.HandleVersionRequest({ ver = "0.1.0", reqId = myReqId, addons = { "BigWigs" } })
  assertEqual(echoed.reqId, myReqId)

  -- Matching reqId stored
  assertTrue(RF.ReadyCheck.HandleVersionResponse({
    ver = "0.1.0", reqId = myReqId, plans = 2, rev = 500, addons = { Details = "v2026" },
  }, "RaiderA-Area52"))
  assertEqual(RF.ReadyCheck.GetVersionResponses()["raidera-area52"].addons.Details, "v2026")

  -- Foreign officer's overlapping VER_RES with different reqId is ignored (must not overwrite Details with nil)
  assertFalse(RF.ReadyCheck.HandleVersionResponse({
    ver = "0.1.0", reqId = "otherofficer-area52:999:1", plans = 2, rev = 500, addons = {},
  }, "RaiderA-Area52"))
  assertEqual(RF.ReadyCheck.GetVersionResponses()["raidera-area52"].addons.Details, "v2026")

  -- Legacy 1.9.192 client reply with reqId == nil is still accepted
  assertTrue(RF.ReadyCheck.HandleVersionResponse({
    ver = "0.1.0", plans = 1, rev = 100,
  }, "LegacyRaider-Area52"))
  assertTrue(RF.ReadyCheck.GetVersionResponses()["legacyraider-area52"] ~= nil)
end)
