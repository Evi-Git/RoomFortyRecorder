-- RoomForty_QoL without frames. Its frames are in test_qol_display.lua.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, QoL = t.RF, t.QoL

-- ---- Wave 6.4a RoomForty_QoL Pure Lua Tests --------------------------------

test("QoL AutoInvite: keywords, name sets, cross-realm safety, invite gating & promotion", function()
  local AI = QoL.AutoInvite
  AI.ResetForTests()
  _G.GetNormalizedRealmName = function() return "Area52" end

  local kws = AI.ParseKeywords("inv, INV; 123  invite")
  assertEqual(#kws, 3)
  assertEqual(kws[1], "inv")
  assertEqual(kws[2], "123")
  assertEqual(kws[3], "invite")

  local sec = {}
  _G.issecretvalue = function(v) return v == sec end
  assertTrue(AI.MatchesKeyword("  INV ", "inv, 123"))
  assertFalse(AI.MatchesKeyword("please inv", "inv"))
  assertFalse(AI.MatchesKeyword(sec, "inv"))

  local ok, conv = AI.CanInvite(false, false, 0, false, false, true)
  assertTrue(ok and not conv)
  ok, conv = AI.CanInvite(true, false, 4, true, false, true)
  assertTrue(ok and not conv)
  ok, conv = AI.CanInvite(true, false, 5, true, false, true)
  assertTrue(ok and conv)
  ok, conv = AI.CanInvite(true, false, 5, true, false, false)
  assertFalse(ok)
  assertFalse(conv)
  ok, conv = AI.CanInvite(true, false, 3, false, false, true)
  assertFalse(ok)
  ok, conv = AI.CanInvite(true, true, 20, false, true, true)
  assertTrue(ok and not conv)
  ok, conv = AI.CanInvite(true, true, 40, true, true, true)
  assertFalse(ok)
  ok, conv = AI.CanInvite(false, false, 0, false, false, true, true)
  assertFalse(ok)
  assertFalse(conv)

  assertTrue(AI.ShouldAcceptInvite("Buddy-Area52", true, false, false, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", false, false, false, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", true, true, false, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", true, false, true, false))
  assertFalse(AI.ShouldAcceptInvite("Buddy-Area52", true, false, false, true))
  assertFalse(AI.ShouldAcceptInvite(sec, true, false, false, false))

  assertTrue(AI.ShouldPromote("Off-Area52", 1, true, 2, "", 0))
  assertFalse(AI.ShouldPromote("Mem-Area52", 2, true, 2, "", 0))
  assertTrue(AI.ShouldPromote("Healbro-Area52", 5, false, 2, "Healbro", 0))
  assertTrue(AI.ShouldPromote("Healbro", 5, false, 2, "Healbro", 0))
  assertTrue(AI.ShouldPromote("Healbro", 5, false, 2, "Healbro-Area52", 0))
  assertFalse(AI.ShouldPromote("Healbro-Illidan", 5, false, 2, "Healbro", 0))
  assertTrue(AI.ShouldPromote("Tank-Illidan", 5, false, 2, "Healbro, Tank-Illidan", 0))
  assertFalse(AI.ShouldPromote("Tank-Area52", 5, false, 2, "Healbro, Tank-Illidan", 0))
  assertFalse(AI.ShouldPromote("Off-Area52", 0, true, 2, "", 1))

  local roster = {
    { "Bob-Illidan", 5 },
    { "Bob-Area52", 1 },
    { "OnlyOther-Illidan", 0 },
  }
  -- Like WoW: total, online, online + mobile.
  _G.GetNumGuildMembers = function() return #roster, 1, 1 end
  _G.GetGuildRosterInfo = function(i)
    local row = roster[i]
    if not row then return nil end
    return row[1], "Rank", row[2]
  end
  AI.RefreshGuildCache()
  assertEqual(AI.LookupGuildMember("Bob-Illidan"), 5)
  assertEqual(AI.LookupGuildMember("Bob-Area52"), 1)
  assertEqual(AI.LookupGuildMember("Bob"), 1)
  assertEqual(AI.LookupGuildMember("OnlyOther"), nil)
  _G.GetNumGuildMembers = nil
  _G.GetGuildRosterInfo = nil

  assertFalse(AI.ShouldThrottlePromote("Off-Area52", 100, 2))
  assertTrue(AI.ShouldThrottlePromote("Off-Area52", 101, 2))
  assertFalse(AI.ShouldThrottlePromote("Off-Area52", 102.1, 2))

  AI.ResetForTests()
  _G.GetNormalizedRealmName = nil
  _G.issecretvalue = nil
end)

test("QoL Consumables: spell lookup, validation, dedupe, 1-chunk wire & cast/comms handling", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local Con = QoL.Consumables
  Con.ResetForTests()

  local sec = {}
  _G.issecretvalue = function(v) return v == sec end
  assertEqual(Con.LookupSpell(29893).kind, "soulwell")
  assertEqual(Con.LookupSpell(1259659).label, "Silvermoon Parade")
  assertEqual(Con.LookupSpell(1278895).label, "Hearty Silvermoon Parade")
  assertEqual(Con.LookupSpell(1296432).label, "Amani Cornucopia")
  assertEqual(Con.LookupSpell(1303409).label, "Hearty Feast of Knowledge")
  assertEqual(Con.LookupSpell(1240019).kind, "cauldron")
  assertEqual(Con.LookupSpell(1240225).kind, "cauldron")
  assertEqual(Con.LookupSpell(457283).kind, "feast")
  assertEqual(Con.LookupSpell(462212).kind, "feast")
  assertEqual(Con.LookupSpell(432877).kind, "cauldron")
  assertEqual(Con.LookupSpell(432879).kind, "cauldron")
  assertEqual(Con.LookupSpell(433294).kind, "cauldron")
  assertEqual(Con.LookupSpell(453942).kind, "repair")
  assertEqual(Con.LookupSpell(67826).kind, "repair")
  assertEqual(Con.LookupSpell(455960), nil)
  assertEqual(Con.LookupSpell(382427), nil)
  assertEqual(Con.LookupSpell(307157), nil)
  assertEqual(Con.LookupSpell(sec), nil)

  _G.C_Spell = { GetSpellName = function() return "Prepare Midnight Flask Cauldron" end }
  assertEqual(Con.ResolveSpellLabel(1240019), "Cauldron of Sin'dorei Flasks")
  _G.C_Spell = nil

  assertTrue(Con.RegisterSpell(999001, "feast", "Custom Feast"))
  assertEqual(Con.LookupSpell(999001).label, "Custom Feast")
  assertFalse(Con.RegisterSpell(-1, "feast", "Bad"))
  assertFalse(Con.RegisterSpell(999002, "bogus", "Bad"))

  local valid = { k = "feast", s = 1259659, n = "Silvermoon Parade", c = "Chef" }
  assertTrue(Con.ValidatePayload(valid))
  assertFalse(Con.ValidatePayload({ k = "other", s = 1259659, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 0, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 999999, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "cauldron", s = 1259659, n = "Feast", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 1259659, n = "", c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 1259659, n = sec, c = "Chef" }))
  assertFalse(Con.ValidatePayload({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "|TInterface\\Icons\\foo:0|t" }))

  assertEqual(Con.SanitizeText("|Tfoo:0|t|cffff0000Alice|r|Hitem:1|h[x]|h", 24), "Alice[x]")
  local capped = Con.SanitizeText(string.rep("a", 40), 24)
  assertTrue(#capped <= 24)
  local utf8Boundary = Con.SanitizeText(string.rep("a", 23) .. "\195\169", 24)
  assertEqual(utf8Boundary, string.rep("a", 23))

  assertFalse(Con.ShouldDedupe("chef-area52", "feast", 100, 3))
  assertTrue(Con.ShouldDedupe("chef-area52", "feast", 101.5, 3))
  assertFalse(Con.ShouldDedupe("chef-area52", "feast", 103.1, 3))

  local chunks, bytes = RF.Comms.EstimateBudget("QOL_DROP", valid)
  assertEqual(chunks, 1)
  assertTrue(bytes <= 200 and #RF.Comms.SplitChunks("QOL_DROP", RF.Comms.EncodePayload(valid), "0")[1] <= 255)

  RF.Profile.SetOverride("modules.QoL.enabled", false)
  assertFalse(Con.HandleSpellCast("player", 1259659, 200))
  RF.Profile.SetOverride("modules.QoL.enabled", true)

  _G.InCombatLockdown = function() return true end
  assertFalse(Con.HandleSpellCast("player", 1259659, 200))
  _G.InCombatLockdown = function() return false end

  _G.UnitName = function() return "Chef", "Area52" end
  assertTrue(Con.HandleSpellCast("player", 1259659, 200))
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "Chef" }, "Chef-Area52", 201))

  local origFmt, capturedCaster, capturedLabel = Con.FormatNoticeText, nil, nil
  Con.FormatNoticeText = function(c, l)
    capturedCaster, capturedLabel = c, l
    return origFmt(c, l)
  end
  assertTrue(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "|Tbad:0|tSpoofed", c = "|cff00ff00SanChef|r" }, "SanChef-Area52", 205))
  Con.FormatNoticeText = origFmt
  assertEqual(capturedCaster, "SanChef")
  assertEqual(capturedLabel, "Silvermoon Parade")
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "SanChef" }, "SanChef-Area52", 206))

  RF.Profile.SetOverride("qol.consumableFeast", false)
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "Silvermoon Parade", c = "Other" }, "Other-Area52", 210))

  _G.UnitName = nil
  _G.InCombatLockdown = nil
  _G.issecretvalue = nil
end)

test("QoL Tooltips: ID extraction, formatting, FrameMeta dedupe & secret safety", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local TT = QoL.Tooltips
  local sec = {}
  _G.issecretvalue = function(v) return v == sec end

  assertEqual(TT.ExtractId({ id = 29893 }), 29893)
  assertEqual(TT.ExtractId({ id = 0 }), nil)
  assertEqual(TT.ExtractId({ id = -5 }), nil)
  assertEqual(TT.ExtractId({ id = 1.5 }), nil)
  assertEqual(TT.ExtractId({ id = sec }), nil)

  local lbl, val = TT.FormatIdLine("spell", 29893)
  assertEqual(lbl, "Spell ID")
  assertEqual(val, "29893")
  lbl, val = TT.FormatIdLine("item", 12345)
  assertEqual(lbl, "Item ID")
  assertEqual(val, "12345")
  assertEqual(TT.FormatIdLine("spell", sec), nil)

  local hooks, lines = {}, {}
  local tip = {
    AddDoubleLine = function(_, l, r, lr, lg, lb, rr, rg, rb)
      lines[#lines + 1] = { l, r, lr, lg, lb, rr, rg, rb }
    end,
    HasScript = function(_, s) return s == "OnTooltipCleared" end,
    HookScript = function(_, s, fn) hooks[s] = fn end,
  }
  assertTrue(TT.OnTooltipPostCall(tip, { id = 29893 }, "spell"))
  assertEqual(#lines, 1)
  local cyan = RF.Theme.GetColor("accentCyan", "accentCyan")
  local txt = RF.Theme.GetColor("textPrimary", "textPrimary")
  assertEqual(lines[1][3], cyan[1])
  assertEqual(lines[1][4], cyan[2])
  assertEqual(lines[1][5], cyan[3])
  assertEqual(lines[1][6], txt[1])
  assertEqual(lines[1][7], txt[2])
  assertEqual(lines[1][8], txt[3])
  local keyCount = 0
  for _ in pairs(tip) do keyCount = keyCount + 1 end
  assertEqual(keyCount, 3, "must not write custom fields onto tooltip")
  assertFalse(TT.OnTooltipPostCall(tip, { id = 29893 }, "spell"))
  hooks.OnTooltipCleared(tip)
  assertTrue(TT.OnTooltipPostCall(tip, { id = 29893 }, "spell"))
  assertEqual(#lines, 2)

  local noHookTip = {
    AddDoubleLine = function(_, l, r) lines[#lines + 1] = { l, r } end,
    HasScript = function() return false end,
    HookScript = function() return false end,
  }
  assertTrue(TT.OnTooltipPostCall(noHookTip, { id = 555 }, "item"))
  assertEqual(lines[3][1], "Item ID")

  RF.Profile.SetOverride("qol.tooltipIds", false)
  assertFalse(TT.OnTooltipPostCall(noHookTip, { id = 556 }, "item"))
  _G.issecretvalue = nil
end)

--- The frame tests, then `extraTests`. `only` skips ours and runs just those.
