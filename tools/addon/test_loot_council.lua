-- 6.2 loot: tests for RoomForty_Loot/Council.lua. Loaded by test_lua.lua.
-- Several raiders, each with its own window on the mocked frames.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world
local key, RING, TOKEN = W.key, W.RING, W.TOKEN

local FILES = { "RoomForty/Theme.lua", "RoomForty/Widgets.lua", "RoomForty_Loot/Council.lua" }
local CLASS = { Oldlead = "PALADIN", Newlead = "DRUID", Raider = "MAGE", Officer = "PRIEST", Spare = "ROGUE" }

t.mocked(function(mock)
  local function setup(env, c)
    c.frames = {}
    env.CreateFrame = function(ft, name, parent)
      local f = mock.frame(ft, name, parent)
      c.frames[#c.frames + 1] = f
      return f
    end
    env.UIParent, env.UISpecialFrames = mock.parent, {}
    env.InCombatLockdown = function() return c.fighting == true end
    env.UnitClass = function(unit)
      local name = env.UnitName(unit)
      return name, CLASS[name]
    end
    env.C_Item = {
      GetDetailedItemLevelInfo = function() return 344 end,
      GetItemInfoInstant = function(item) return nil, nil, nil, item == RING and "INVTYPE_FINGER" or "" end,
    }
    env.RoomForty_Data.loot.chars = {
      a = { key = key("Raider"), name = "Raider", spec = "Frost",
        wishlist = { [900001] = { rank = 1, note = "best one" } },
        ledger = { count = 9, byKind = { bis = 2, upgrade = 1, personal = 5, bonus = 1 } } },
      b = { key = key("Newlead"), name = "Newlead", spec = "Balance", ledger = { count = 4, byKind = { bis = 4 } } },
    }
  end

  local function raid()
    local w, a, b, r, o = W.raid(setup, FILES)
    for _, c in ipairs(w.clients) do c.RF.FireCallback("CORE_READY") end
    return w, a, b, r, o
  end

  local function boss(w, lead)
    local sid = W.openBoss(w, lead)
    W.advance(w, 2)
    return sid
  end

  local function ui(c) return c.Loot.Council.ui end
  local function isOpen(c) return ui(c) ~= nil and ui(c).frame:IsShown() end
  local function click(button) button:Fire("OnClick") end
  local function step(w) W.advance(w, 2) end

  local function rows(c)
    local out = {}
    for _, row in ipairs(ui(c).row) do
      if row:IsShown() then out[#out + 1] = row end
    end
    return out
  end

  local function rowOf(c, name)
    for _, row in ipairs(rows(c)) do
      if row.key == key(name) then return row end
    end
  end

  local function names(list)
    local out = {}
    for n, row in ipairs(list) do out[n] = row.name end
    return table.concat(out, " ")
  end

  local function pickTile(w, c, n)
    click(ui(c).tile[n])
    step(w)
  end

  test("6.2c council: rows go by answer, then votes, then less loot this season, then name; pass is folded", function()
    local w, a, b, r, o = raid()
    local sid = boss(w, a)
    local View, s = a.Loot.Council.View, a.Loot.Get(sid)
    r.Loot.Answer(sid, 1, "major-upgrade", "for adds", { 328, 334 })
    o.Loot.Answer(sid, 1, "absolute-bis")
    b.Loot.Answer(sid, 1, "major-upgrade")
    a.Loot.Answer(sid, 1, "pass")
    W.deliver(w)
    local ctx = View.Context()
    -- Newlead has had four items, Raider three (bonus and personal don't count).
    assertEqual(names(View.Rows(s, 1, ctx, false)), "Officer Raider Newlead")
    o.Loot.Vote(sid, 1, key("Newlead"), true)
    W.deliver(w)
    assertEqual(names(View.Rows(s, 1, ctx, false)), "Officer Newlead Raider", "a vote comes before the season")
    local hidden = View.Rows(s, 1, ctx, true)
    assertEqual(names(hidden), "Officer Raider Newlead", "hidden votes must not order anyone")
    assertEqual(hidden[3].votes, nil)
    assertEqual(hidden[3].voters, nil)

    local row = View.Rows(s, 1, ctx, false)[3]
    assertEqual(row.season, 3)
    assertEqual(row.seasonText, "3 items: 2 BiS, 1 upgrade")
    assertEqual(row.worn, "328 and 334")
    assertEqual(row.gain, 16, "against the lower of the two")
    assertEqual(row.wish, "#1")
    assertEqual(row.wishNote, "best one")
    assertEqual(row.spec, "Frost")
    assertEqual(row.note, "for adds")
    assertEqual(table.concat(View.Rows(s, 1, ctx, false)[2].voters), "Officer")
    assertEqual(View.Row(s, 2, key("Raider"), ctx, false).wish, nil, "no wishlist rank on a token yet")
  end)

  test("6.2c council: who counts and who is missing, with late joiners, offline people and other classes", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    local View, s = a.Loot.Council.View, a.Loot.Get(sid)
    local function counts() return View.Counts(s, 1, View.Context()) end
    local function said() return View.CountText(counts(), View.Context()) end
    assertEqual(said(), "0 of 4 answered, waiting for Newlead, Officer, Oldlead and 1 more")
    r.Loot.Answer(sid, 1, "pass")
    W.deliver(w)
    w.offline.Officer = true
    assertEqual(said(), "1 of 4 answered, 1 passed, waiting for Newlead and Oldlead, 1 offline")
    assertFalse(counts().ready)
    a.Loot.Answer(sid, 1, "tmog")
    w.clients[2].Loot.Answer(sid, 1, "tmog")
    W.deliver(w)
    assertTrue(counts().ready, "all who are online answered")
    assertEqual(View.Status(s, 1, View.Context()), "Ready to award")
    w.group[#w.group + 1] = "Spare" -- joins late
    assertEqual(counts().of, 5)
    assertEqual((View.Status(s, 1, View.Context())), "3 of 5 answered")
    -- A class that can't use it isn't waited for, unless they answered anyway.
    a.env.RoomForty_Data.loot.items[900002] = { name = "Token", token = true, tokenSlot = "HEAD", classes = { "MAGE" } }
    a.Loot.Items.Reset()
    assertEqual(View.Counts(s, 2, View.Context()).of, 1)
    w.clients[3].Loot.Answer(sid, 2, "1p")
    a.Loot.Answer(sid, 2, "1p")
    W.deliver(w)
    assertEqual(View.Counts(s, 2, View.Context()).of, 2)
  end)

  test("6.2c council: whoever can't wear it isn't waited for, and can still be awarded it (12-30)", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    local real = a.Loot.Items.CanUse
    a.Loot.Items.CanUse = function(l, class) return l ~= a.Loot.Get(sid).items[1].l and real(l, class) end
    a.Loot.OnRosterUpdate()
    step(w)
    local fold = ui(a).fold.cant
    assertTrue(fold:IsShown())
    assertEqual(fold.label:GetText(), "Hide 4 who can't use it", "a ring has no look to wear (#379 A2)")
    a.Loot.Items.HasLook = function() return true end
    a.Loot.OnRosterUpdate()
    step(w)
    assertEqual(fold.label:GetText(), "Hide 4 who can't wear it")
    assertEqual(ui(a).counts:GetText(), "Nobody here can use it")
    assertEqual(ui(a).tile[1].status:GetText(), "Nobody can use it")
    local line
    for _, row in ipairs(ui(a).row) do
      if row:IsShown() and row.key == key("Raider") then line = row end
    end
    assertTrue(line ~= nil, "open at once, as there is nobody else")
    click(line)
    step(w)
    assertEqual(ui(a).side.award.label:GetText(), "Award copy 1 of 2 to Raider")
    click(ui(a).side.award)
    assertTrue(ui(a).ask:IsShown())
    click(ui(a).ask.yes)
    step(w)
    assertEqual(a.Loot.Session.Winner(a.Loot.Get(sid), 1, 1), key("Raider"))
    assertEqual(r.Loot.Session.Winner(r.Loot.Get(sid), 1, 1), key("Raider"))
    -- An answer for its looks counts as any other.
    r.Loot.Answer(sid, 1, "tmog")
    W.deliver(w)
    local counts = a.Loot.Council.View.Counts(a.Loot.Get(sid), 1, a.Loot.Council.View.Context())
    assertEqual(counts.of .. " " .. counts.answered .. " " .. #counts.cant, "1 1 3")
  end)

  test("6.2c council: opens by itself for a council member without assist, never for a raider with it", function()
    local w, a, _, r, o = raid()
    w.assist = { Newlead = true, Raider = true }
    assertEqual(ui(o), nil, "nothing is built before the first need")
    boss(w, a)
    assertTrue(isOpen(o))
    assertEqual(ui(r), nil)
    assertEqual(ui(o).frame.subtitleText:GetText(), "Boss, Heroic")
    assertEqual(ui(o).tile[1].copies:GetText(), "2x")
    assertEqual(ui(o).tile[1].status:GetText(), "0 of 4 answered")
    assertFalse(ui(o).side.award:IsShown())
    r.Loot.Command("council")
    r.Loot.Popup = { Open = function() r.asked = true end }
    r.Loot.Command("open")
    assertTrue(r.asked, "a raider gets the window to answer in")
    assertTrue(string.find(r.chat[#r.chat], "for the loot council", 1, true) ~= nil)
    assertEqual(ui(r), nil)
    -- A test of their own from earlier isn't in the way of real loot (#381 A4).
    r.Loot.Command("test")
    local test_
    for id, s in pairs(r.Loot.Sessions()) do test_ = s.x and id or test_ end
    local view = { rows = { { sid = test_ } }, others = {} }
    r.Loot.Popup.Collect = function() return view end
    r.asked = false
    r.Loot.Command("open")
    assertFalse(r.asked, "only the test: its council window")
    view.others[1] = { sid = next(o.Loot.Sessions()) }
    r.Loot.Command("open")
    assertTrue(r.asked)
    -- Closed by hand it stays closed, until the next boss or the command.
    ui(o).frame:Hide()
    o.RF.FireCallback("LOOT_CHANGED", nil, nil)
    step(w)
    assertFalse(isOpen(o))
    o.Loot.Command("open")
    assertTrue(isOpen(o))
    ui(o).frame:Hide()
    boss(w, a)
    assertTrue(isOpen(o))
  end)

  test("6.2c council: only who may gets to award; an award moves on, can be undone, and two copies ask once", function()
    local w, a, b, r, o = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "major-upgrade", "mine")
    b.Loot.Answer(sid, 1, "absolute-bis")
    step(w)
    assertEqual(rows(a)[1].key, key("Newlead"))
    assertFalse(ui(o).side.award:IsShown())
    assertEqual(ui(o).side.message:GetText(), "Only the loot leader or an assist awards")
    assertFalse(ui(o).skip:IsShown())
    assertFalse(ui(o).again:IsShown())

    click(rowOf(a, "Raider"))
    step(w)
    assertEqual(ui(a).side.award:GetScript("OnClick") ~= nil, true)
    assertEqual(ui(a).side.award.label:GetText(), "Award copy 1 of 2 to Raider")
    assertEqual(ui(a).side.facts[1].dd:GetText(), "Not sent")
    click(ui(a).side.award)
    step(w)
    local s = a.Loot.Get(sid)
    assertEqual(a.Loot.Session.Winner(s, 1, 1), key("Raider"))
    assertEqual(s.items[1].awards[1].a, "major-upgrade")
    assertEqual(ui(a).itemName:GetText(), "Ring", "a copy is still free: stay")
    assertEqual(ui(a).side.award.label:GetText(), "Award copy 2 of 2 to Raider")
    assertTrue(ui(a).side.undo:IsShown())

    click(ui(a).side.award)
    step(w)
    assertTrue(ui(a).ask:IsShown(), "the same person twice asks")
    assertTrue(string.find(ui(a).ask.text:GetText(), "already has copy 1", 1, true) ~= nil)
    assertEqual(a.Loot.Session.Winner(s, 1, 2), nil)
    -- Escape closes the question, not the window.
    a.RF.Widgets.CloseTopDialog()
    assertFalse(ui(a).ask:IsShown())
    assertTrue(isOpen(a))

    click(rowOf(a, "Newlead"))
    step(w)
    click(ui(a).side.award)
    step(w)
    assertEqual(a.Loot.Session.Winner(s, 1, 2), key("Newlead"))
    assertEqual(ui(a).itemName:GetText(), "Token", "all copies gone: on to the next item")
    assertTrue(string.find(ui(a).tile[1].status:GetText(), "Raider", 1, true) ~= nil)
    assertTrue(string.find(ui(a).progress:GetText(), "2 of 3 awarded", 1, true) ~= nil)
    assertEqual(o.Loot.Session.Winner(o.Loot.Get(sid), 1, 2), key("Newlead"))

    pickTile(w, o, 1)
    assertTrue(string.find(ui(o).side.message:GetText(), "Awarded to Raider and Newlead", 1, true) ~= nil)
    assertFalse(ui(o).side.undo:IsShown())
    pickTile(w, a, 1)
    click(rowOf(a, "Raider"))
    step(w)
    click(ui(a).side.undo)
    step(w)
    assertEqual(a.Loot.Session.Winner(s, 1, 1), nil)
    assertEqual(a.Loot.Session.Winner(s, 1, 2), key("Newlead"))
  end)

  test("6.2c council: someone who passed or said nothing can be awarded from the folded lines, after a question", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "pass")
    step(w)
    assertEqual(#rows(a), 0)
    assertEqual(ui(a).empty:GetText(), "", "the folded lines are there")
    assertEqual(ui(a).fold.passed.label:GetText(), "Show 1 passed")
    assertEqual(ui(a).fold.missing.label:GetText(), "Show 3 not answered")
    click(ui(a).fold.passed)
    step(w)
    click(rowOf(a, "Raider"))
    step(w)
    click(ui(a).side.award)
    assertTrue(string.find(ui(a).ask.text:GetText(), "Raider passed.", 1, true) ~= nil)
    assertEqual(a.Loot.Session.Winner(a.Loot.Get(sid), 1, 1), nil)
    click(ui(a).ask.yes)
    step(w)
    local award = a.Loot.Get(sid).items[1].awards[1]
    assertEqual(award.c, key("Raider"))
    assertEqual(award.a, nil, "a plain award, without an answer")

    click(ui(a).fold.missing)
    step(w)
    click(rowOf(a, "Officer"))
    step(w)
    click(ui(a).side.award)
    assertTrue(string.find(ui(a).ask.text:GetText(), "has not answered", 1, true) ~= nil)
    -- Another lead gives the copy while the question is up: Yes must not take it back.
    w.clients[2].Loot.Award(sid, 1, 2, key("Newlead"), nil)
    W.deliver(w)
    click(ui(a).ask.yes)
    step(w)
    assertEqual(a.Loot.Session.Winner(a.Loot.Get(sid), 1, 2), key("Newlead"))
  end)

  test("6.2c council: votes toggle, several raiders can have one, and hiding them is personal", function()
    local w, a, _, r, o = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    w.clients[2].Loot.Answer(sid, 1, "tmog")
    step(w)
    click(rowOf(o, "Raider").vote)
    click(rowOf(o, "Newlead").vote)
    step(w)
    local S, s = a.Loot.Session, a.Loot.Get(sid)
    assertEqual(S.Votes(s, 1, key("Raider")), 1)
    assertEqual(S.Votes(s, 1, key("Newlead")), 1)
    assertEqual(rowOf(o, "Raider").vote.label:GetText(), "1, voted")
    assertEqual(rowOf(a, "Raider").vote.label:GetText(), "1")
    click(rowOf(o, "Raider").vote)
    step(w)
    assertEqual(S.Votes(s, 1, key("Raider")), 0)

    click(ui(a).hide)
    step(w)
    assertEqual(ui(a).hide.label:GetText(), "Show votes")
    assertEqual(rowOf(a, "Newlead").vote.label:GetText(), "Vote")
    click(rowOf(a, "Newlead"))
    step(w)
    assertEqual(ui(a).side.facts[4].dd:GetText(), "Hidden for now")
    assertEqual(rowOf(o, "Newlead").vote.label:GetText(), "1, voted", "only on the screen that asked")
    a.Loot.Award(sid, 1, 1, key("Newlead"), "tmog")
    step(w)
    assertEqual(rowOf(a, "Newlead").vote.label:GetText(), "Vote", "one copy still to give")
    a.Loot.Award(sid, 1, 2, key("Raider"), "tmog")
    step(w)
    pickTile(w, a, 1)
    assertEqual(rowOf(a, "Newlead").vote.label:GetText(), "1", "shown once the item is awarded")
  end)

  test("6.2c council: ask again asks once, skip moves on, close loot comes when nothing is left", function()
    local w, a, _, r, o = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    click(ui(a).again)
    assertTrue(ui(a).ask:IsShown())
    assertTrue(r.Loot.Session.Answer(r.Loot.Get(sid), 1, key("Raider")) ~= nil, "not before Yes")
    click(ui(a).ask.yes)
    step(w)
    local S, s = o.Loot.Session, o.Loot.Get(sid)
    assertEqual(S.Answer(s, 1, key("Raider")), nil)
    assertEqual(S.State(s, 1), "again")

    assertFalse(ui(a).close:IsShown())
    click(ui(a).skip)
    step(w)
    assertEqual(S.State(s, 1), "skip")
    assertEqual(ui(a).tile[1].status:GetText(), "Skipped")
    assertEqual(ui(a).itemName:GetText(), "Token")
    pickTile(w, a, 1)
    assertEqual(ui(a).skip.label:GetText(), "Unskip item")
    assertFalse(ui(a).side.award:IsShown())
    pickTile(w, a, 2)
    click(ui(a).skip)
    step(w)
    assertTrue(ui(a).close:IsShown())
    click(ui(a).close)
    step(w)
    assertTrue(s.closed ~= nil)
    assertFalse(isOpen(a), "nothing left to show")
    assertTrue(string.find(ui(o).frame.subtitleText:GetText(), "closed", 1, true) ~= nil)
    o.Loot.Command("council")
    assertFalse(ui(o).close:IsShown())
  end)

  test("6.2c council: a lead change mid-vote only moves the Award button", function()
    local w, a, b, r, o = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    click(rowOf(o, "Raider"))
    click(rowOf(o, "Raider").vote)
    step(w)
    assertFalse(ui(o).side.award:IsShown())
    assertTrue(string.find(ui(o).lead:GetText(), "Oldlead", 1, true) ~= nil)
    assertTrue(string.find(ui(o).lead:GetText(), "(group leader)", 1, true) ~= nil)
    local before = ui(o).frame
    w.leader, w.assist = "Officer", { Newlead = true, Oldlead = true }
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    step(w)
    assertTrue(ui(o).frame == before and isOpen(o))
    assertTrue(ui(o).side.award:IsShown(), "now leader")
    assertEqual(rowOf(o, "Raider").vote.label:GetText(), "1, voted")
    assertEqual(ui(o).side.name:GetText(), "Raider")
    assertTrue(string.find(ui(o).lead:GetText(), "Officer", 1, true) ~= nil)
    -- The leader can hand loot to a council member with assist.
    assertTrue(ui(o).handOver:IsShown())
    assertTrue(ui(a).handOver == nil or not ui(a).handOver:IsShown())
    ui(o).handOver:SetValue(key("Newlead"), false)
    step(w)
    assertEqual(b.Loot.LootLeader(), key("Newlead"))
    assertFalse(ui(o).handOver:IsShown())
    assertTrue(ui(b).handOver:IsShown())
  end)

  test("6.2c council: a session still open comes back after /reload", function()
    local w, a, _, r, o = raid()
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    for n = #w.clients, 1, -1 do
      if w.clients[n] == o then table.remove(w.clients, n) end
    end
    local again = W.client(w, "Officer", o.env.RoomFortyDB, nil, setup, FILES)
    assertEqual(ui(again), nil)
    again.RF.FireCallback("CORE_READY")
    step(w)
    assertTrue(isOpen(again))
    assertEqual(rows(again)[1].key, key("Raider"))
    -- A week-old session left open does not pop up.
    w.time = w.time + 13 * 3600
    local later = W.client(w, "Officer", o.env.RoomFortyDB, nil, setup, FILES)
    later.RF.FireCallback("CORE_READY")
    step(w)
    assertEqual(ui(later), nil)
  end)

  test("council and popup: a loot test left open stays away after a /reload, until it is asked for", function()
    local w, _, _, _, o = raid()
    o.Loot.Command("test")
    step(w)
    assertTrue(isOpen(o))
    for n = #w.clients, 1, -1 do
      if w.clients[n] == o then table.remove(w.clients, n) end
    end
    local again = W.client(w, "Officer", o.env.RoomFortyDB, nil, setup, FILES)
    again.RF.FireCallback("CORE_READY")
    step(w)
    assertEqual(ui(again), nil, "nobody is waiting for it")
    local old
    for _, s in pairs(again.Loot.Sessions()) do old = s end
    assertFalse(again.Loot.MayPopUp(old))
    again.Loot.Command("test again 1")
    step(w)
    assertTrue(again.Loot.MayPopUp(old))
    assertTrue(isOpen(again))
  end)

  test("6.2c council: hidden in a pull but not on trash, back after it, and a drop mid-pull waits", function()
    local w, a, _, _, o = raid()
    boss(w, a)
    o.fighting = true -- trash on the way to the next boss
    step(w)
    o.Loot.Council.Apply()
    assertTrue(isOpen(o))
    o.fighting = false
    o.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 3420, encounterName = "Made-up Boss" })
    assertFalse(isOpen(o))
    boss(w, a)
    assertFalse(isOpen(o))
    o.Loot.Command("council")
    assertTrue(string.find(o.chat[#o.chat], "after the pull", 1, true) ~= nil)
    o.RF.FireCallback("ENCOUNTER_ENDED", {})
    assertTrue(isOpen(o))
    step(w)
    assertEqual(ui(o).frame.subtitleText:GetText(), "Made-up Boss, Heroic")
    -- A /reload in the middle of a pull says it differently.
    o.RF.FireCallback("ENCOUNTER_RECOVERED", {})
    assertFalse(isOpen(o))
    o.RF.FireCallback("ENCOUNTER_ENDED", {})
    -- Closed by hand, a fight does not bring it back.
    ui(o).frame:Hide()
    o.RF.FireCallback("ENCOUNTER_STARTED", {})
    o.RF.FireCallback("ENCOUNTER_ENDED", {})
    assertFalse(isOpen(o))
  end)

  test("6.2c council: more sessions get a switcher that counts what is left, and the shown one stays", function()
    local w, a, _, _, o = raid()
    local first = boss(w, a)
    assertTrue(ui(o).switch == nil)
    w.time = w.time + 600
    local second = boss(w, a)
    assertTrue(ui(o).switch:IsShown())
    assertEqual(ui(o).switch:GetValue(), first, "not pulled away from unfinished loot")
    assertTrue(string.find(ui(o).progress:GetText(), "3 to award in other loot", 1, true) ~= nil)
    ui(o).frame:Hide()
    o.Loot.Command("council")
    step(w)
    assertEqual(ui(o).switch:GetValue(), second, "the newest opens first")
    ui(o).switch:SetValue(first, false)
    step(w)
    assertEqual(ui(o).switch:GetValue(), first)
  end)

  test("6.2c council: off means nothing shows; a test session works alone, with the reason in words", function()
    local w = W.newWorld()
    w.group = { "Raider" }
    local c = W.client(w, "Raider", nil, true, setup, FILES)
    c.RF.FireCallback("CORE_READY")
    c.RF.FireCallback("LOOT_CMD", "council") -- as `/tk loot council` arrives
    assertTrue(string.find(c.chat[#c.chat], "for the loot council", 1, true) ~= nil)
    c.env.RoomForty_Data.loot.setup = nil
    c.Loot.Command("council")
    assertTrue(string.find(c.chat[#c.chat], "guild server needs an update", 1, true) ~= nil)
    c.env.RoomForty_Data = nil
    c.Loot.Command("council")
    assertTrue(string.find(c.chat[#c.chat], "No guild data yet", 1, true) ~= nil)
    assertEqual(ui(c), nil)
    c.Loot.Command("test")
    step(w)
    assertTrue(isOpen(c))
    assertTrue(string.find(ui(c).lead:GetText(), "No guild data yet", 1, true) ~= nil)
    assertTrue(string.find(ui(c).footnote:GetText(), "Test session", 1, true) ~= nil)
    assertEqual(ui(c).frame.subtitleText:GetText(), "Test session, Normal")
    assertEqual(#rows(c), 3, "raiders who aren't in the raid or the guild data still get a row")
    assertEqual(rows(c)[1].name:GetText(), "Testmage")
    assertEqual(ui(c).lastColumn:GetText(), "Wishlist")
    click(ui(c).side.award)
    step(w)
    click(rowOf(c, "testpriest-nowhere") or rows(c)[2])
    local s
    for _, one in pairs(c.Loot.Sessions()) do s = one end
    assertEqual(c.Loot.Session.Winner(s, 1, 1), "testmage-nowhere")
    pickTile(w, c, 2)
    assertEqual(ui(c).lastColumn:GetText(), "Tier set")
    assertEqual(#w.log, 0, "a test never leaves the machine")
    assertEqual(#c.RF.Profile.GetDB().lootAwards, 0)
    -- A new test replaces the old one on screen.
    c.Loot.Command("test")
    step(w)
    assertTrue(isOpen(c))
    assertTrue(string.find(ui(c).progress:GetText(), "0 of 3 awarded", 1, true) ~= nil)
  end)

  test("6.2c council: switching the module off takes real loot off the screen", function()
    local w, a, _, _, o = raid()
    boss(w, a)
    o.Loot.Command("off")
    step(w)
    assertFalse(isOpen(o))
  end)

  test("6.2c council: a reset or a profile switch that turns the module off does so too", function()
    for _, how in ipairs({ "reset", "profile" }) do
      local w, a = raid()
      boss(w, a)
      assertTrue(isOpen(a))
      if how == "reset" then
        a.RF.Profile.SetOverride("modules.Loot.enabled", false)
      else
        a.RF.Profile.CreateProfile("Quiet")
        a.RF.Profile.SetOverride("modules.Loot.enabled", false)
        a.RF.Profile.SelectProfile("Default")
        assertTrue(a.Loot.IsEnabled())
        a.RF.Profile.SelectProfile("Quiet")
      end
      assertFalse(a.Loot.IsEnabled(), how)
      step(w)
      assertFalse(isOpen(a), how)
    end
  end)

  test("6.2c council: many tiles wrap, and the window grows so nothing is squeezed", function()
    local w, a, _, _, o = raid()
    local items = {}
    for n = 1, 12 do items[n] = { l = "item:" .. (900100 + n) .. "::::::::80" } end
    a.Loot.Open({ b = 1, d = 15, items = items })
    step(w)
    assertEqual(#ui(o).tile, 12)
    local tile = ui(o).tile
    assertEqual(select(5, tile[6]:GetPoint()), -(54 + 8), "the sixth starts a second line")
    assertEqual(select(4, tile[6]:GetPoint()), 0)
    assertTrue(tile[12]:IsShown())
    assertEqual(ui(o).frame:GetHeight(), 662)
    assertEqual(ui(o).tileStrip:GetHeight(), 132, "two lines show, the third scrolls")
  end)

  test("6.2c council: Trades shows only when there is something to open", function()
    local w, a, _, _, o = raid()
    boss(w, a)
    assertFalse(ui(o).trades:IsShown())
    local opened = 0
    o.Loot.Trades = { Open = function() opened = opened + 1 end }
    o.RF.FireCallback("LOOT_CHANGED", nil, nil)
    step(w)
    assertTrue(ui(o).trades:IsShown())
    click(ui(o).trades)
    assertEqual(opened, 1)
    -- Another font makes it wider: the ones next to it move along.
    local x
    ui(o).hide.SetPoint = function(_, _, _, _, left) x = left end
    ui(o).trades.GetWidth = function() return 300 end
    o.RF.FireCallback("SETTING_CHANGED", "core.font", "Urbanist")
    step(w)
    assertTrue(x ~= nil and x <= -318, tostring(x))
  end)

  test("6.2c council: 40 raiders and 10 items redraw once a frame from pooled rows", function()
    local w = W.newWorld()
    w.group = {}
    for n = 1, 40 do w.group[n] = n == 1 and "Officer" or ("Extra" .. n) end
    w.leader, w.assist = "Officer", {}
    local c = W.client(w, "Officer", nil, nil, setup, FILES)
    local items = {}
    for n = 1, 10 do items[n] = { l = "item:" .. (900100 + n) .. "::::::::80" } end
    local sid = assert(c.Loot.Open({ b = 1, d = 16, items = items }))
    step(w)
    local S, s = c.Loot.Session, c.Loot.Get(sid)
    for i = 1, 10 do
      for n = 1, 40 do
        S.ApplyAnswer(s, i, key(w.group[n]), n % 4 == 0 and "pass" or "tmog", "a note", { 300 }, 1)
      end
    end
    local Council = c.Loot.Council
    c.RF.FireCallback("LOOT_CHANGED", nil, nil)
    step(w)
    assertEqual(#rows(c), 30)
    local frames, draws = #c.frames, Council.draws
    for n = 1, 50 do c.RF.FireCallback("LOOT_CHANGED", sid, n % 10 + 1) end
    step(w)
    assertEqual(Council.draws, draws + 1, "one redraw for 50 changes")
    for _ = 1, 20 do
      c.RF.FireCallback("LOOT_CHANGED", nil, nil)
      step(w)
    end
    assertEqual(#c.frames, frames, "nothing new is made")
    -- A change to another item leaves the shown item's rows alone.
    rows(c)[1].note:SetText("untouched")
    c.RF.FireCallback("LOOT_CHANGED", sid, 5)
    step(w)
    assertEqual(rows(c)[1].note:GetText(), "untouched")
    c.RF.FireCallback("LOOT_CHANGED", sid, 1)
    step(w)
    assertEqual(rows(c)[1].note:GetText(), "a note")
    if os.getenv("LOOT_TIMING") then
      local function time(sidArg, i)
        local start = os.clock()
        for _ = 1, 100 do
          c.RF.FireCallback("LOOT_CHANGED", sidArg, i)
          step(w)
        end
        return (os.clock() - start) * 10
      end
      print(string.format("council redraw, 40 raiders x 10 items: all %.1f ms, shown item %.1f ms, other item %.1f ms",
        time(nil, nil), time(sid, 1), time(sid, 5)))
    end
  end)

  test("6.2c council: a double click on Award does not award the next item too", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    r.Loot.Answer(sid, 2, "1p")
    step(w)
    a.Loot.Award(sid, 1, 1, key("Newlead"), "tmog")
    step(w)
    click(ui(a).side.award)
    step(w) -- one frame: the window is on the token now
    assertEqual(ui(a).itemName:GetText(), "Token")
    click(ui(a).side.award)
    step(w)
    assertEqual(a.Loot.Session.Winner(a.Loot.Get(sid), 2, 1), nil)
    assertFalse(ui(a).side.award:IsShown(), "nobody is preselected")
    click(rowOf(a, "Raider"))
    step(w)
    assertTrue(ui(a).side.award:IsShown())
    -- Another item picked by hand starts on its first row as before.
    pickTile(w, a, 1)
    assertEqual(ui(a).side.name:GetText(), "Raider")
  end)

  test("6.2c council: a skipped item can't be awarded by a late Yes, and one already awarded never reads as only Skipped", function()
    local w, a, _, r = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "pass")
    step(w)
    click(ui(a).fold.passed)
    step(w)
    click(rowOf(a, "Raider"))
    step(w)
    click(ui(a).side.award)
    assertTrue(ui(a).ask:IsShown())
    w.clients[2].Loot.SetItemState(sid, 1, "skip")
    W.deliver(w)
    click(ui(a).ask.yes)
    step(w)
    local s = a.Loot.Get(sid)
    assertEqual(a.Loot.Session.Winner(s, 1, 1), nil)

    -- Two leads at once can still leave an item both awarded and skipped.
    a.Loot.Award(sid, 1, 1, key("Raider"), nil)
    step(w)
    local View = a.Loot.Council.View
    assertEqual(View.Status(s, 1, View.Context()), "Raider, rest skipped")
    assertEqual(ui(a).tile[1].status:GetText(), "|cff" .. a.RF.Theme.GetClassHex("MAGE") .. "Raider|r, rest skipped")
    assertTrue(string.find(ui(a).progress:GetText(), "1 of 2 awarded", 1, true) ~= nil)
    pickTile(w, a, 1)
    assertEqual(ui(a).side.message:GetText(), "Awarded to Raider, rest skipped")
  end)

  test("6.2c council: the second copy nobody wants is skipped, and the loot can be closed", function()
    local w, a = raid()
    local sid = boss(w, a)
    a.Loot.Award(sid, 1, 1, key("Raider"), "tmog")
    a.Loot.Award(sid, 2, 1, key("Raider"), "1p")
    step(w)
    pickTile(w, a, 1)
    assertTrue(ui(a).skip:IsShown())
    assertEqual(ui(a).skip.label:GetText(), "Skip the rest")
    assertFalse(ui(a).again:IsShown())
    assertFalse(ui(a).close:IsShown())
    click(ui(a).skip)
    step(w)
    local s = a.Loot.Get(sid)
    assertEqual(a.Loot.Session.State(s, 1), "skip")
    assertEqual(a.Loot.Session.Winner(s, 1, 1), key("Raider"), "the given copy stays")
    assertEqual(ui(a).skip.label:GetText(), "Unskip item")
    assertTrue(ui(a).close:IsShown())
    -- No copy free: nothing to skip.
    pickTile(w, a, 2)
    assertFalse(ui(a).skip:IsShown())
  end)

  test("6.2c council: Undo says whose award and which copy it takes back", function()
    local w, a = raid()
    local sid = boss(w, a)
    a.Loot.Award(sid, 1, 1, key("Raider"), "tmog")
    a.Loot.Award(sid, 1, 2, key("Newlead"), "tmog")
    a.Loot.Award(sid, 2, 1, key("Raider"), "1p")
    step(w)
    pickTile(w, a, 1)
    local undo = ui(a).side.undo
    -- Nobody answered, so no row is picked: the last copy is offered.
    assertEqual(undo.label:GetText(), "Undo Newlead (copy 2)")
    click(undo)
    step(w)
    assertEqual(a.Loot.Session.Winner(a.Loot.Get(sid), 1, 2), nil)
    assertEqual(a.Loot.Session.Winner(a.Loot.Get(sid), 1, 1), key("Raider"))
    pickTile(w, a, 2)
    assertEqual(undo.label:GetText(), "Undo Raider", "one copy needs no number")
  end)

  test("6.2c council: undoing an award already handed over asks first", function()
    local w, a = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    a.Loot.Award(sid, 2, 1, key("Raider"), "tmog")
    assertTrue(a.Loot.Given(sid, 2, 1))
    step(w)
    pickTile(w, a, 2)
    local s = a.Loot.Get(sid)
    click(ui(a).side.undo)
    assertEqual(a.Loot.Session.Winner(s, 2, 1), key("Raider"), "not before Yes")
    assertEqual(ui(a).ask.text:GetText(), "Raider already has it. Undo anyway?")
    -- Another lead moves the copy while the question is up: Yes leaves that alone.
    w.clients[2].Loot.Award(sid, 2, 1, key("Officer"), "tmog")
    W.deliver(w)
    click(ui(a).ask.yes)
    assertEqual(a.Loot.Session.Winner(s, 2, 1), key("Officer"))
    step(w)
    a.Loot.Given(sid, 2, 1)
    step(w)
    click(ui(a).side.undo)
    click(ui(a).ask.yes)
    step(w)
    assertEqual(a.Loot.Session.Winner(s, 2, 1), nil)
  end)

  test("6.2c council: closed loot stays in the switcher for 12 hours, and its awards can still be changed", function()
    local w, a, _, _, o = raid()
    w.assist = { Newlead = true }
    local first = boss(w, a)
    a.Loot.Award(first, 2, 1, key("Raider"), "1p")
    w.time = w.time + 13 * 3600 -- opened long ago, closed only now
    assertTrue(a.Loot.Close(first))
    step(w)
    w.time = w.time + 600
    local second = boss(w, a)
    local View = o.Loot.Council.View
    local function listed()
      local out = {}
      for n, s in ipairs(View.Sessions()) do out[n] = s.id end
      return table.concat(out, " ")
    end
    assertEqual(listed(), second .. " " .. first, "open ones first")
    assertTrue(ui(o).switch:IsShown())
    local label = ui(o).switch._options[2][2]
    assertTrue(string.find(label, "(closed)", 1, true) ~= nil, label)
    assertFalse(string.find(label, "to award", 1, true) ~= nil, label)
    assertFalse(string.find(ui(o).progress:GetText(), "in other loot", 1, true) ~= nil, "closed loot is not waiting")
    pickTile(w, a, 1) -- the leader's window shows the new loot; go back to the closed one
    ui(a).switch:SetValue(first, false)
    step(w)
    pickTile(w, a, 2)
    click(ui(a).side.undo)
    step(w)
    assertEqual(o.Loot.Session.Winner(o.Loot.Get(first), 2, 1), nil)
    w.time = w.time + 12 * 3600
    assertEqual(listed(), second)
  end)

  test("6.2c council: the award carries the answer as it is at Yes, not as it was when asked", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "pass")
    step(w)
    click(ui(a).fold.passed)
    step(w)
    click(rowOf(a, "Raider"))
    step(w)
    click(ui(a).side.award)
    assertTrue(ui(a).ask:IsShown())
    r.Loot.Answer(sid, 1, "major-upgrade") -- changed their mind
    step(w)
    click(ui(a).ask.yes)
    step(w)
    local award = a.Loot.Get(sid).items[1].awards[1]
    assertEqual(award.c, key("Raider"))
    assertEqual(award.a, "major-upgrade")
  end)

  test("6.2c council: a late Yes to Ask again keeps the answers once a copy is given", function()
    local w, a, _, r = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    click(ui(a).again)
    w.clients[2].Loot.Award(sid, 1, 1, key("Raider"), "tmog")
    W.deliver(w)
    click(ui(a).ask.yes)
    step(w)
    local s = a.Loot.Get(sid)
    assertTrue(a.Loot.Session.Answer(s, 1, key("Raider")) ~= nil)
    assertEqual(a.Loot.Session.State(s, 1), "open")
  end)

  test("6.2c council: hiding the whole UI (Alt-Z) doesn't count as closing the window", function()
    local w, a, _, _, o = raid()
    boss(w, a)
    ui(o).frame:Fire("OnHide") -- the game calls it while the window itself stays shown
    o.RF.FireCallback("ENCOUNTER_STARTED", {})
    assertFalse(isOpen(o))
    o.RF.FireCallback("ENCOUNTER_ENDED", {})
    assertTrue(isOpen(o), "still wanted")
  end)

  test("6.2c council: a late Yes to Ask again leaves an item another lead has skipped", function()
    local w, a, _, r = raid()
    w.assist = { Newlead = true }
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    click(ui(a).again)
    assertTrue(w.clients[2].Loot.SetItemState(sid, 1, "skip"))
    W.deliver(w)
    click(ui(a).ask.yes)
    step(w)
    local s = a.Loot.Get(sid)
    assertEqual(a.Loot.Session.State(s, 1), "skip")
    assertTrue(a.Loot.Session.Answer(s, 1, key("Raider")) ~= nil)
  end)

  test("6.2c council: the Escape key closes the question first, then the window", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    -- What the game does: hide the shown frames whose global names are listed.
    local function escape()
      local names, hid = {}, false
      for n, name in ipairs(a.env.UISpecialFrames) do names[n] = name end
      for _, name in ipairs(names) do
        local f = _G[name]
        if f and f:IsShown() then
          f:Hide()
          hid = true
        end
      end
      step(w)
      return hid
    end
    -- The mock keeps one frame per name for all raiders: make it this one's.
    _G.RoomFortyLootCouncil = ui(a).frame
    click(ui(a).again)
    assertTrue(ui(a).ask:IsShown())
    assertTrue(escape())
    assertFalse(ui(a).ask:IsShown())
    assertTrue(isOpen(a))
    assertTrue(escape())
    assertFalse(isOpen(a))
  end)

  test("6.2c council: closing the window with a question open leaves nothing for Escape to close", function()
    local w, a, _, r = raid()
    local sid = boss(w, a)
    r.Loot.Answer(sid, 1, "tmog")
    step(w)
    click(ui(a).again)
    assertEqual(a.RF.Widgets.GetTopDialogName(), "RoomFortyLootCouncilAsk")
    -- In game the question goes out of sight with its window: it hears OnHide while
    -- still "shown", and hiding it afterwards says nothing more.
    local ask = ui(a).ask
    ask:Fire("OnHide")
    ask.Hide = function(self) self._shown = false end
    ui(a).frame:Hide()
    step(w)
    assertEqual(a.RF.Widgets.GetTopDialogName(), nil)
  end)

  test("6.2c council: items that arrive one by one, in any order, each get their tile and room", function()
    local w, a, _, _, o = raid()
    local list = {}
    for i = 1, 7 do list[i] = { l = "item:" .. (900100 + i) } end
    assert(a.Loot.Open({ b = 3420, d = 15, items = list }))
    local wires = {}
    for n, msg in ipairs(w.bus) do wires[n] = msg end
    w.bus = {}
    assertTrue(#wires >= 7)
    -- The session itself first, then its items back to front.
    W.hear(o, wires[1])
    for n = #wires, 2, -1 do
      W.hear(o, wires[n])
      step(w)
    end
    assertTrue(isOpen(o))
    local tiles = {}
    for _, tile in ipairs(ui(o).tile) do
      if tile:IsShown() then tiles[#tiles + 1] = tile.i end
    end
    assertEqual(table.concat(tiles, " "), "1 2 3 4 5 6 7")
    assertEqual(ui(o).tileStrip:GetHeight(), 132, "room for the second line")
  end)

  test("6.2c council: zoning out of a pull doesn't keep the window away, and a pull only the game knows of does", function()
    local w, a, _, _, o = raid()
    o.RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 3420, encounterName = "Made-up Boss" })
    assertTrue(o.Loot.Council.watcher._events.PLAYER_ENTERING_WORLD)
    o.Loot.Council.watcher:Fire("OnEvent", "PLAYER_ENTERING_WORLD")
    boss(w, a)
    assertTrue(isOpen(o))

    w, a, _, _, o = raid()
    local pull = true
    o.env.IsEncounterInProgress = function() return pull end
    boss(w, a)
    assertFalse(isOpen(o), "back after a /reload in the middle of a pull")
    pull = false
    step(w)
    assertTrue(isOpen(o), "no event says it ended")
  end)

  _G.RoomFortyLootCouncil = nil
end)

assert(RING and TOKEN)
