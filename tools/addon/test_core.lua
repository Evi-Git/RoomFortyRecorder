-- Init, addon keys and the Profile.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders = t.RF, t.Reminders

-- ---- 1. Init & AddonKey normalization --------------------------------------

test("AddonKey strips spaces, apostrophes, and hyphens and preserves accented capitals (C7)", function()
  assertEqual(RF.AddonKey("Aegispal", "Area 52"), "aegispal-area52")
  assertEqual(RF.AddonKey("Hyphenalt", "Azjol-Nerub"), "hyphenalt-azjolnerub")
  assertEqual(RF.AddonKey("Hyphenalt-Azjol-Nerub"), "hyphenalt-azjolnerub")
  assertEqual(RF.AddonKey("Mage", "Mal'Ganis"), "mage-malganis")
  assertEqual(RF.AddonKey("Mage", "Mal\226\128\153Ganis"), "mage-malganis")
  assertEqual(RF.AddonKey("SoloName", ""), "soloname")
  -- C7: ASCII-only lowercase matching server addonKey for accented capitals (Ålexa).
  assertEqual(RF.AddonKey("\195\133lexa", "Area 52"), "\195\133lexa-area52")
end)

test("identity: a same-named raider from another realm does not give me their group", function()
  local names = { "UnitName", "IsInRaid", "GetNumGroupMembers", "GetRaidRosterInfo", "GetNormalizedRealmName" }
  local saved = {}
  for _, name in ipairs(names) do saved[name] = _G[name] end
  _G.UnitName = function() return "Tester" end
  _G.GetNormalizedRealmName = function() return "Myrealm" end
  _G.IsInRaid = function() return true end
  _G.GetNumGroupMembers = function() return 2 end
  local mine = "Tester"
  _G.GetRaidRosterInfo = function(i)
    if i == 1 then return "Tester-Otherrealm", 0, 3 end
    return mine, 0, 2
  end
  local ok, err = pcall(function()
    assertEqual(RF.GetPlayerIdentity().subgroup, 2)
    mine = "Tester-Myrealm"
    assertEqual(RF.GetPlayerIdentity().subgroup, 2)
  end)
  for _, name in ipairs(names) do _G[name] = saved[name] end
  if not ok then error(err, 0) end
end)

test("C1/F2: generated fixture_data.lua (addon-sync -> formatDataLua) loads, validates, and compiles accented raider CDs", function()
  _G.RoomForty_Data = nil
  dofile("tools/addon/fixture_data.lua")
  local summary = RF.GetDataSummary()
  assertTrue(summary.loaded, "RF.GetDataSummary must read _G.RoomForty_Data")
  assertEqual(summary.planCount, 1)
  assertEqual(summary.bundleHash, "e1f19ec0b7c85ca1595b6de3fd9a2813")

  local plan, src, timeline = Reminders.PlanMerge.SelectActivePlan(3420, 16, nil, {}, 1797422400)
  assertEqual(src, "data")
  assertTrue(plan ~= nil and timeline ~= nil)
  assertEqual(plan.planRev, 1797422400000001)
  assertEqual(Reminders.PlanMerge.LookupById(timeline.abilities, 444001).name, "Void Eruption")
  -- 6.1c: a cast that lasts has a fourth value; the first three read as before.
  local spans = Reminders.TimelineCanvas.CastSpans(timeline)[444001]
  assertEqual(#spans, 1)
  assertEqual(spans[1].t, 12)
  assertEqual(timeline.casts[2][4].e, 18)
  assertEqual(table.concat(timeline.casts[2][4].ticks, " "), "16 17 18")

  -- F2: Real server plan passes LivePush payload validation and %.17g planRev round-trips through Comms codec.
  _G.GetServerTime = function() return 1797422400 end
  local okValid, validErr = Reminders.PlanMerge.ValidatePlanPayload(plan)
  _G.GetServerTime = nil
  assertTrue(okValid, "generated plan must validate: " .. tostring(validErr))
  local encoded = RF.Comms.EncodePayload({ encounterId = plan.encounterId, planRev = plan.planRev })
  local decoded = RF.Comms.DecodePayload(encoded)
  assertTrue(decoded ~= nil)
  assertEqual(decoded.planRev, plan.planRev)

  -- C7 + C16: Accented player matches their own CD, and omitted `timer` defaults to "phase" on multi-phase timeline.
  local alexa = {
    name = "\195\133lexa", nameRealm = "\195\133lexa-Area52", key = "\195\133lexa-area52",
    classToken = "PRIEST", classId = 5, specId = 256, role = "healer", range = "ranged", subgroup = 1,
  }
  local rems = Reminders.PlanMerge.CompilePlan(plan, timeline, alexa, { db = {} })
  assertEqual(#rems, 1)
  assertEqual(rems[1].text, "Fixture Barrier")
  assertEqual(rems[1].timer, "phase")
  assertEqual(rems[1].ph, 2)
  assertEqual(rems[1].pt, 15)
  _G.RoomForty_Data = nil
end)

test("Secret-value guards return safe fallbacks without Lua errors", function()
  local secretSentinel = {}
  _G.issecretvalue = function(v) return v == secretSentinel end
  assertTrue(RF.IsSecret(secretSentinel))
  assertFalse(RF.CanAccess(secretSentinel))
  assertEqual(RF.SafeString(secretSentinel, "safe"), "safe")
  assertEqual(RF.SafeNumber(secretSentinel, 99), 99)
  assertEqual(RF.AddonKey(secretSentinel, "Area 52"), "")
  assertEqual(RF.SafeString(nil, "fallback"), "fallback")
  assertEqual(RF.SafeNumber("42", 0), 42)
  assertEqual(RF.SafeNumber("not-a-num", 7), 7)
  _G.issecretvalue = nil
end)

-- ---- 2. Profile 3-tier Provenance (C8, C9, schema-only CountOverrides) -----

test("Profile tracks Default -> Personal Override -> Updated -> Keep/Reset without pruning (C8/C9)", function()
  _G.RoomFortyDB = nil
  _G.RoomForty_Data = { guildDefaults = { ["reminders.lookahead"] = 8 } }
  RF.Profile.Init()

  assertTrue(RF.Profile.IsGuildSupplied("reminders.lookahead"))
  assertFalse(RF.Profile.IsGuildSupplied("core.theme"))
  assertEqual(RF.Profile.Get("reminders.lookahead"), 8)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "guild")
  assertEqual(RF.Profile.CountOverrides(), 0)

  -- User overrides to 12s
  RF.Profile.SetOverride("reminders.lookahead", 12)
  assertEqual(RF.Profile.Get("reminders.lookahead"), 12)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "override")
  assertEqual(RF.Profile.CountOverrides(), 1)

  -- Non-schema keys do not inflate CountOverrides()
  RF.Profile.SetOverride("internal.hiddenKey", 42)
  assertEqual(RF.Profile.CountOverrides(), 1)

  -- C9: Guild moves default 8 -> 12 (matches player override): SyncGuildDefaults MUST NOT prune override!
  _G.RoomForty_Data.guildDefaults["reminders.lookahead"] = 12
  RF.Profile.SyncGuildDefaults()
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "updated")
  RF.Profile.AcknowledgeGuildUpdate("reminders.lookahead")
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "override")

  -- Guild later flips back 12 -> 8: player stays pinned at 12!
  _G.RoomForty_Data.guildDefaults["reminders.lookahead"] = 8
  RF.Profile.SyncGuildDefaults()
  assertEqual(RF.Profile.Get("reminders.lookahead"), 12)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "updated")
  assertEqual(RF.Profile.CountGuildUpdated(), 1)

  -- QuerySchema with overridesOnly=true finds it
  local only = RF.Profile.QuerySchema({ overridesOnly = true })
  assertEqual(#only, 1)
  assertEqual(only[1].key, "reminders.lookahead")

  -- 1-click Reset accepts the new guild default (8)
  RF.Profile.ResetToGuildDefault("reminders.lookahead")
  assertEqual(RF.Profile.Get("reminders.lookahead"), 8)
  assertEqual(RF.Profile.GetProvenance("reminders.lookahead"), "guild")
  assertEqual(RF.Profile.CountOverrides(), 0)

  -- C9: SelectProfile runs SyncGuildDefaults on the switched profile.
  _G.RoomFortyDB.profiles["Healing"] = { overrides = { ["reminders.lookahead"] = 15 }, guildSnapshot = {}, anchors = {} }
  RF.Profile.SelectProfile("Healing")
  assertEqual(_G.RoomFortyDB.profiles["Healing"].guildSnapshot["reminders.lookahead"], 8)
  _G.RoomForty_Data = nil
end)

test("Profile QuerySchema matches search across labels and descriptions", function()
  local hits = RF.Profile.QuerySchema({ search = "dialogue" })
  assertTrue(#hits >= 1, "expected dialogue muter setting in search results")
  assertEqual(hits[1].key, "audio.muteDialogueInCombat")
end)
