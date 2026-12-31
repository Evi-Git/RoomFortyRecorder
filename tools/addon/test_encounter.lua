-- EncounterBus and ReadyCheck.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF = t.RF

-- ---- 5. EncounterBus: DBM_SetStage (C3), BigWigs vs Timeline (C6) ----------

test("C3/C6: DBM_SetStage reads arg 4 stage, drops DBM_Pull, and BossMods prevent/override timeline phases", function()
  RF.EncounterBus.ResetForTests()
  local bwCbs = {}
  local dbmCbs = {}
  _G.BigWigsLoader = {
    RegisterMessage = function(_, name, fn) bwCbs[name] = fn end,
  }
  _G.DBM = {
    RegisterCallback = function(_, name, fn) dbmCbs[name] = fn end,
    IsCallbackRegistered = function() return false end,
  }

  RF.EncounterBus.HookBossMods()
  assertTrue(bwCbs["BigWigs_SetStage"] ~= nil)
  assertTrue(bwCbs["BigWigs_StopPull"] ~= nil)
  assertTrue(dbmCbs["DBM_SetStage"] ~= nil)
  assertEqual(dbmCbs["DBM_Pull"], nil, "DBM_Pull is boss engage, must not be hooked (C3)")

  -- Start encounter at t=100; BigWigs reports stage 1 on pull -> records phaseSource="bigwigs"
  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 100)
  bwCbs["BigWigs_SetStage"]("BigWigs_SetStage", {}, 1)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")

  -- Reference timeline says P2 at 150s, but BossMod is loaded -> CheckTimelinePhases must NOT advance!
  local phases = { { n = 1, t = 0 }, { n = 2, t = 150 } }
  RF.EncounterBus.CheckTimelinePhases(phases, 260)
  assertEqual(RF.EncounterBus.GetState().phase, 1)

  -- The first boss mod to report owns the fight: DBM's own stage 2 doesn't count here.
  dbmCbs["DBM_SetStage"]("DBM_SetStage", {}, "2602", 2, 3420, 3)
  assertEqual(RF.EncounterBus.GetState().phase, 1)
  bwCbs["BigWigs_SetStage"]("BigWigs_SetStage", {}, 2)
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")

  -- DBM_SetStage fires (event, mod, modId="2602", stage=2, encounterId=3420, total=3) -> stage=2!
  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 300)
  dbmCbs["DBM_SetStage"]("DBM_SetStage", {}, "2602", 2, 3420, 3)
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "dbm")

  -- Mismatched encounterId on DBM_SetStage is ignored
  dbmCbs["DBM_SetStage"]("DBM_SetStage", {}, "9999", 3, 9999, 3)
  assertEqual(RF.EncounterBus.GetState().phase, 2)

  -- Test boss-mod replacing an earlier timeline-inferred phase start (C6)
  _G.BigWigsLoader = nil
  _G.DBM = nil
  RF.EncounterBus.ResetForTests()
  RF.EncounterBus.StartEncounter(3420, "Sszorak", 16, 20, 100)
  RF.EncounterBus.CheckTimelinePhases(phases, 250) -- timeline advances P2 at t=250
  assertEqual(RF.EncounterBus.GetState().phase, 2)
  assertEqual(RF.EncounterBus.GetState().phaseSource, "timeline")
  assertEqual(RF.EncounterBus.GetState().phaseStartedAt, 250)
  -- Real BigWigs P2 arrives at t=275 -> replaces timeline phaseStartedAt!
  assertTrue(RF.EncounterBus.SetPhase(2, "bigwigs", 275))
  assertEqual(RF.EncounterBus.GetState().phaseSource, "bigwigs")
  assertEqual(RF.EncounterBus.GetState().phaseStartedAt, 275)
end)

-- ---- 6. ReadyCheck (C11 & GQ-7 opt-out) ------------------------------------

test("C11/GQ-7: ReadyCheck checks all 13 Bronze IDs, spell-ID Flask/Food, secret unknown, GetActionInfo(1..180) & opt-out", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local secretAura = {}
  _G.issecretvalue = function(v) return v == secretAura end
  _G.UnitClass = function() return "Paladin", "PALADIN" end
  _G.IsInGroup = function() return true end
  _G.IsInRaid = function() return true end
  _G.GetNumGroupMembers = function() return 1 end
  _G.UnitClass = function(u)
    if u == "raid1" then return "Evoker", "EVOKER" end
    return "Paladin", "PALADIN"
  end
  _G.C_UnitAuras = {
    GetPlayerAuraBySpellID = function(id)
      if id == 381752 then return { spellId = 381752 } end -- Paladin Bronze variant
      if id == 1235111 then return { spellId = 1235111 } end -- Midnight Shattered Sun Flask
      return nil
    end,
    GetAuraDataByIndex = function(_, idx)
      if idx == 1 then return secretAura end -- secret aura -> Food should be "unknown", not "missing"
      return nil
    end,
  }
  _G.C_Item = { GetItemCount = function() return 1 end }
  _G.GetActionInfo = function(slot)
    if slot == 42 then return "macro", 7 end
    return nil
  end
  _G.GetMacroBody = function(id)
    if id == 7 then return "#showtooltip\n/use item:188152" end
    return ""
  end

  local chips = RF.ReadyCheck.BuildAuditChips()
  local byLabel = {}
  for i = 1, #chips do byLabel[chips[i].label] = chips[i] end
  assertEqual(byLabel["Flask"].state, "ok")
  assertEqual(byLabel["Food"].state, "unknown")
  assertEqual(byLabel["Gateway Shard"].state, "ok")
  assertEqual(byLabel["Bronze"].state, "ok")

  -- GQ-7 opt-out skips Gateway Shard chip
  RF.Profile.SetOverride("core.readyCheckGatewayCheck", false)
  local chips2 = RF.ReadyCheck.BuildAuditChips()
  local hasShard = false
  for i = 1, #chips2 do
    if chips2[i].label == "Gateway Shard" then hasShard = true end
  end
  assertFalse(hasShard)

  _G.issecretvalue = nil
  _G.UnitClass = nil
  _G.IsInGroup = nil
  _G.IsInRaid = nil
  _G.GetNumGroupMembers = nil
  _G.C_UnitAuras = nil
  _G.C_Item = nil
  _G.GetActionInfo = nil
  _G.GetMacroBody = nil
end)
