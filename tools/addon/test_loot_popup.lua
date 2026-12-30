-- 6.2 loot: tests for RoomForty_Loot/Popup.lua. Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world
local key = W.key

local FILES = { "RoomForty/Theme.lua", "RoomForty/Widgets.lua", "RoomForty/Mover.lua", "RoomForty_Loot/Popup.lua" }
-- A ring anyone can use, a plate helm, a mage's token and a trinket no class here can use.
local RING, HELM, TOKEN = "item:900001::::::::80", "item:800001::::::::80", "item:800004::::::::80"
local TRINKET = "item:800005::::::::80"

local function game(env)
  local instant = {
    [900001] = { "INVTYPE_FINGER", 4, 0 }, [800001] = { "INVTYPE_HEAD", 4, 4 }, [800004] = { "", 15, 0 },
    [800005] = { "INVTYPE_TRINKET", 4, 0 },
  }
  local function id(item) return tonumber(string.match(tostring(item), "item:(%d+)")) end
  env.known = { [900001] = "Band", [800001] = "Great Helm", [800004] = "Leg Sigil", [800005] = "Idol" }
  env.frames, env.class = 0, "PALADIN"
  env.CreateFrame = function(...)
    env.frames = env.frames + 1
    return _G.CreateFrame(...)
  end
  env.UnitClass = function() return env.class, env.class end
  env.GetInventoryItemLink = function(_, slot) return "worn" .. slot end
  env.C_Item = {
    GetItemInfo = function(item) if env.known[id(item)] then return env.known[id(item)], "link", 4 end end,
    GetItemInfoInstant = function(item)
      local i = instant[id(item)]
      if i then return id(item), "", "", i[1], 1, i[2], i[3] end
    end,
    GetDetailedItemLevelInfo = function(item)
      return ({ worn1 = 300, worn7 = 305, worn11 = 331, worn12 = 334 })[item] or 640
    end,
    DoesItemContainSpec = function(item) return id(item) ~= 800005 end,
    RequestLoadItemDataByID = function() end,
  }
  local data = env.RoomForty_Data.loot
  data.items[800004] = { name = "Leg Sigil", token = true, tokenSlot = "LEGS", classes = { "MAGE" } }
  data.chars = {
    c1 = { key = key("Raider"), wishlist = { [900001] = { rank = 1 }, [800004] = { rank = 3 } } },
  }
end

-- One run of the mocked game for all of them: each run repeats the whole mocked suite.
local scenes = {}
local function test_(name, fn, setup)
  scenes[#scenes + 1] = { name = name, fn = fn, setup = setup }
end

--- A raid with the popup's frames; calls `s.fn(w, lead, raider)`.
local function play(s)
  local w, lead, _, raider = W.raid(function(env, c)
    game(env)
    if s.setup then s.setup(env, c) end
  end, FILES)
  s.fn(w, lead, raider)
end

local function drop(w, lead, items)
  local list = {}
  for _, l in ipairs(items or { RING }) do list[#list + 1] = { l = l } end
  local sid = assert(lead.Loot.Open({ b = 1, d = 15, items = list }))
  W.advance(w, 1)
  return sid
end

local function popup(c) return c.Loot.Popup end
local function frame(c) return popup(c).ui and popup(c).ui.frame end
local function shown(c) return frame(c) ~= nil and frame(c):IsShown() end
local function card(c, sid, i) return popup(c).ui.cards[sid .. ":" .. (i or 1)] end
local function click(button) button:Fire("OnClick", "LeftButton") end

local function labels(crd)
  local out = {}
  for _, b in ipairs(crd.buttons) do
    if b:IsShown() then out[#out + 1] = b.label:GetText() end
  end
  return table.concat(out, ",")
end

local function press(crd, label)
  for _, b in ipairs(crd.buttons) do
    if b:IsShown() and b.label:GetText() == label then return click(b) end
  end
  error("no button " .. label)
end

local function sent(w, kind)
  local n = 0
  for _, m in ipairs(w.log) do
    if string.find(m.wire, "|" .. kind .. "|", 1, true) then n = n + 1 end
  end
  return n
end

local function typeNote(crd, text)
  crd.noteBox:SetText(text)
  crd.noteBox:Fire("OnTextChanged", true)
end

local function mine(c, sid, i)
  return c.Loot.Session.Answer(c.Loot.Get(sid), i or 1, c.RF.GetPlayerKey())
end

test_("6.2b popup: nothing is built until there is something to answer, then it opens by itself", function(w, lead, c)
  local atLoad = c.env.frames
  W.advance(w, 5)
  assertEqual(popup(c).ui, nil)
  assertEqual(c.env.frames, atLoad)
  local sid = drop(w, lead, { RING, RING })
  assertTrue(shown(c))
  assertEqual(frame(c).subtitleText:GetText(), "1 to answer")
  assertEqual(card(c, sid).name:GetText(), "Band")
  assertEqual(card(c, sid).badge.text:GetText(), "2x")
  assertTrue(card(c, sid).badge:IsShown())
  assertEqual(card(c, sid).sub:GetText(), "Ring. You wear 331 and 334")
  assertEqual(card(c, sid).wish:GetText(), "Wishlist #1")
  assertEqual(frame(c).time:GetText(), "4:59")
end)

test_("6.2b popup: gear and token buttons are the server's, short and in its order", function(w, lead, c)
  local sid = drop(w, lead, { RING, TOKEN })
  assertEqual(labels(card(c, sid, 1)), "BIS,Major,Minor,OS/M+,Tmog,Pass")
  assertEqual(labels(card(c, sid, 2)), "1p,2p,4p,Catalyze,OS/M+,Tmog,Pass")
  assertEqual(card(c, sid, 2).wish:GetText(), "Wishlist #3", "the token's own rank")
  assertEqual(card(c, sid, 2).sub:GetText(), "Leg token. You wear 305")
  local colors = popup(c).Colors(c.Loot.Setup.Answers(true))
  assertTrue(colors[3].edge[1] > 0.9, "4p is gold")
  assertTrue(colors[1].edge[3] > 0.9 and colors[2].edge[3] > 0.9, "2p blue, 1p indigo")
  assertFalse(colors[1].edge[1] == colors[2].edge[1])
end, function(env) env.class = "MAGE" end)

test_("6.2b popup: gear your class can't wear opens it too, for Tmog or Pass, below what you can (12-30)", function(w, lead, c)
  local sid = drop(w, lead, { HELM, RING })
  assertTrue(shown(c))
  assertEqual(frame(c).subtitleText:GetText(), "2 to answer")
  assertEqual(popup(c).Collect().rows[1].i, 2)
  assertEqual(labels(card(c, sid, 1)), "Tmog,Pass")
  assertTrue(string.find(card(c, sid, 1).sub:GetText(), "Your class can't wear it", 1, true) ~= nil)
  press(card(c, sid, 1), "Tmog")
  W.advance(w, 3)
  local got = lead.Loot.Session.Answer(lead.Loot.Get(sid), 1, key("Raider"))
  assertEqual(got.a, "tmog")
  assertEqual(got.w, nil, "nothing worn to compare")
  -- And when that is all that dropped.
  popup(c).ui.frame:Hide()
  drop(w, lead, { HELM })
  assertTrue(shown(c))
end, function(env) env.class = "MAGE" end)

test_("6.2b popup: a trinket your class can't use has no look to ask for: it's with the other loot (#379 A1)", function(w, lead, c)
  drop(w, lead, { TRINKET })
  assertFalse(shown(c), "no reason to open")
  drop(w, lead, { TRINKET, RING })
  assertTrue(shown(c))
  local view = popup(c).Collect()
  assertEqual(#view.rows, 1)
  assertEqual(view.pending, 1)
  assertEqual(view.otherCopies, 2)
  local has = c.Loot.Items.HasLook
  assertTrue(has(HELM))
  assertFalse(has(TRINKET) or has(RING) or has(TOKEN))
end)

test_("6.2b popup: without a Tmog button, gear your class can't wear stays with the other loot (#379 A3)", function(w, lead, c)
  assertEqual(c.Loot.Setup.LooksAnswers(), nil)
  drop(w, lead, { HELM })
  assertFalse(shown(c))
  local view = popup(c).Collect()
  assertEqual(#view.rows .. " " .. view.pending .. " " .. #view.others, "0 0 1")
end, function(env)
  env.class = "MAGE"
  local answers = env.RoomForty_Data.loot.setup.answers
  for n = #answers, 1, -1 do
    if answers[n].kind == "tmog" then table.remove(answers, n) end
  end
end)

test_("6.2b popup: one click sends one answer with worn levels, then the card folds with Change", function(w, lead, c)
  local sid = drop(w, lead)
  w.log = {}
  press(card(c, sid), "Major")
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 1)
  local a = mine(lead, sid)
  assertTrue(a == nil, "sanity: this reads the lead's own answer")
  local got = lead.Loot.Session.Answer(lead.Loot.Get(sid), 1, key("Raider"))
  assertEqual(got.a, "major-upgrade")
  assertEqual(table.concat(got.w, ","), "331,334")
  local crd = card(c, sid)
  assertEqual(crd.top:GetText(), "Major")
  assertEqual(labels(crd), "")
  assertTrue(crd.change:IsShown())
  assertFalse(crd.note:IsShown())
  assertEqual(frame(c).subtitleText:GetText(), "All answered")

  click(crd.change)
  W.advance(w, 1)
  assertEqual(labels(card(c, sid)), "BIS,Major,Minor,OS/M+,Tmog,Pass")
  w.log = {}
  press(card(c, sid), "Major")
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 0, "the same answer is not sent again")
  assertEqual(labels(card(c, sid)), "")
end)

test_("6.2b popup: a note goes with the answer, or at once if already answered; typing sends nothing", function(w, lead, c)
  local sid = drop(w, lead)
  w.log = {}
  click(card(c, sid).note)
  local box = card(c, sid).noteBox
  assertTrue(box:HasFocus(), "only because the raider asked for it")
  typeNote(card(c, sid), "weak ring")
  box:Fire("OnEnterPressed")
  assertFalse(box:HasFocus(), "Enter gives the keyboard back")
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 0)
  assertEqual(mine(c, sid), nil)
  press(card(c, sid), "BIS")
  W.advance(w, 3)
  assertEqual(mine(c, sid).n, "weak ring")

  click(card(c, sid).change)
  W.advance(w, 1)
  assertEqual(card(c, sid).noteBox:GetText(), "weak ring", "kept")
  assertFalse(card(c, sid).noteBox:HasFocus())
  w.log = {}
  typeNote(card(c, sid), "very weak ring")
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 0, "typing")
  card(c, sid).noteBox:Fire("OnEnterPressed")
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 1)
  assertEqual(mine(c, sid).n, "very weak ring")
  assertEqual(mine(c, sid).a, "absolute-bis")
  card(c, sid).noteBox:Fire("OnEnterPressed")
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 1, "unchanged")
end)

test_("6.2b popup: a note edit keeps the worn levels first sent", function(w, lead, c)
  local sid = drop(w, lead)
  press(card(c, sid), "BIS")
  W.advance(w, 1)
  c.Loot.Items.Reset() -- as after a /reload, now wearing something else
  c.env.GetInventoryItemLink = function() return "other" end
  click(card(c, sid).change)
  W.advance(w, 1)
  click(card(c, sid).note)
  typeNote(card(c, sid), "hello")
  card(c, sid).noteBox:Fire("OnEnterPressed")
  assertEqual(table.concat(mine(c, sid).w, ","), "331,334")
end)

test_("6.2b popup: other people's answers don't rewrite the box being typed in", function(w, lead, c)
  local sid = drop(w, lead)
  click(card(c, sid).note)
  typeNote(card(c, sid), "half a sent")
  local box = card(c, sid).noteBox
  box:SetText("half a sente") -- not yet seen by OnTextChanged
  lead.Loot.Answer(sid, 1, "pass")
  W.advance(w, 2)
  assertEqual(box:GetText(), "half a sente")
  assertTrue(box:HasFocus())
end)

test_("6.2b popup: newest boss first, items in order, skipped and awarded ones leave, yours says so for a while", function(w, lead, c)
  local first = drop(w, lead, { RING, HELM })
  w.time = w.time + 20
  local second = drop(w, lead, { RING })
  local function order()
    local out = {}
    for _, e in ipairs(popup(c).Collect().rows) do out[#out + 1] = e.key end
    return table.concat(out, " ")
  end
  assertEqual(order(), second .. ":1 " .. first .. ":1 " .. first .. ":2")
  assertEqual(frame(c).subtitleText:GetText(), "3 to answer")

  lead.Loot.SetItemState(first, 1, "skip")
  lead.Loot.Award(first, 2, 1, key("Officer"), "pass")
  W.advance(w, 1)
  assertEqual(order(), second .. ":1")
  assertEqual(card(c, first, 1), nil)

  lead.Loot.Award(second, 1, 1, key("Raider"), "tmog")
  W.advance(w, 1)
  assertEqual(card(c, second).top:GetText(), "You won this")
  assertFalse(card(c, second).change:IsShown())
  assertEqual(labels(card(c, second)), "")
  W.advance(w, 61)
  assertFalse(shown(c), "nothing left")
end)

test_("6.2b popup: closed sessions, old ones and the module being off list nothing", function(w, lead, c)
  local sid = drop(w, lead)
  assertEqual(#popup(c).Collect().rows, 1)
  c.RF.SetModuleEnabled("Loot", false)
  W.advance(w, 1)
  assertEqual(#popup(c).Collect(true).rows, 0)
  assertFalse(shown(c))
  c.RF.SetModuleEnabled("Loot", true)
  w.time = w.time + 300
  assertEqual(#popup(c).Collect().rows, 0, "too old")
  assertEqual(#popup(c).Collect(true).rows, 1)
  lead.Loot.Close(sid)
  W.advance(w, 1)
  assertEqual(#popup(c).Collect(true).rows, 0)
end)

test_("6.2b popup: it closes when the time is up, unanswered, and /tk loot answer opens it until the session closes", function(w, lead, c)
  local sid = drop(w, lead)
  W.advance(w, 290)
  assertTrue(shown(c))
  assertEqual(frame(c).time:GetText(), "0:09")
  W.advance(w, 10)
  assertFalse(shown(c))
  assertEqual(mine(c, sid), nil)
  c.Loot.Command("test nothing") -- unrelated words don't open it
  assertFalse(shown(c))
  c.RF.FireCallback("LOOT_CMD", "answer")
  assertTrue(shown(c))
  assertEqual(frame(c).time:GetText(), "Time is up")
  W.advance(w, 30)
  assertTrue(shown(c), "opened by hand, the clock leaves it")
  press(card(c, sid), "Pass")
  W.advance(w, 1)
  assertEqual(mine(c, sid).a, "pass")
  lead.Loot.Close(sid)
  W.advance(w, 1)
  assertFalse(shown(c))
  assertFalse(popup(c).Open())
end)

test_("6.2b popup: closed by hand it stays closed until a new session, an ask again, or the command", function(w, lead, c)
  local sid = drop(w, lead)
  click(frame(c).closeBtn)
  assertFalse(shown(c))
  lead.Loot.Answer(sid, 1, "pass") -- something changes in the same session
  W.advance(w, 5)
  assertFalse(shown(c))
  assertTrue(popup(c).Open())
  assertTrue(shown(c))
  frame(c):Hide() -- Escape hides it the same way
  W.advance(w, 5)
  assertFalse(shown(c))

  lead.Loot.SetItemState(sid, 1, "again")
  W.advance(w, 1)
  assertTrue(shown(c), "asked again")
  click(frame(c).closeBtn)
  local nextSid = drop(w, lead, { RING })
  assertTrue(shown(c), "a new boss")
  assertTrue(card(c, nextSid) ~= nil)
end)

test_("6.2b popup: asked again brings the card back unanswered, also after the first answer time", function(w, lead, c)
  local sid = drop(w, lead)
  press(card(c, sid), "Minor")
  W.advance(w, 400)
  assertFalse(shown(c))
  lead.Loot.SetItemState(sid, 1, "again")
  W.advance(w, 1)
  assertTrue(shown(c))
  assertEqual(card(c, sid).top:GetText(), "Asked again")
  assertEqual(labels(card(c, sid)), "BIS,Major,Minor,OS/M+,Tmog,Pass")
  assertEqual(frame(c).time:GetText(), "4:59")
end)

local function pull(c, on)
  c.RF.FireCallback(on and "ENCOUNTER_STARTED" or "ENCOUNTER_ENDED", {})
end

test_("6.2b popup: trash combat leaves it open and answers go out, but the keyboard goes back", function(w, lead, c)
  local sid = drop(w, lead)
  click(card(c, sid).note)
  typeNote(card(c, sid), "keep me")
  local box = card(c, sid).noteBox
  assertTrue(box:HasFocus())
  c.env.InCombatLockdown = function() return true end
  assertTrue(box._events.PLAYER_REGEN_DISABLED)
  box:Fire("OnEvent", "PLAYER_REGEN_DISABLED")
  assertFalse(box:HasFocus(), "you can move")
  W.advance(w, 3)
  assertTrue(shown(c))
  assertEqual(box:GetText(), "keep me")
  press(card(c, sid), "BIS")
  W.advance(w, 1)
  assertEqual(mine(c, sid).n, "keep me")
  assertEqual(sent(w, "L_ANS"), 1, "the council has it before the trash is dead")
end)

test_("6.2b popup: it hides for a pull, keeps the typed note and comes back a second later", function(w, lead, c)
  local sid = drop(w, lead)
  click(card(c, sid).note)
  typeNote(card(c, sid), "keep me")
  local box = card(c, sid).noteBox
  popup(c).ui.list.scroll:SetVerticalScroll(12)
  pull(c, true)
  assertFalse(shown(c))
  assertFalse(box:HasFocus(), "the keyboard is back")
  lead.Loot.Answer(sid, 1, "pass")
  W.advance(w, 3)
  assertFalse(shown(c), "loot news doesn't open it in a pull")
  pull(c, false)
  assertFalse(shown(c), "not at once")
  W.advance(w, 1)
  assertTrue(shown(c))
  assertEqual(card(c, sid).noteBox:GetText(), "keep me")
  assertFalse(card(c, sid).noteBox:HasFocus(), "it doesn't take the keyboard back")
  assertEqual(popup(c).ui.list.scroll:GetVerticalScroll(), 12)

  press(card(c, sid), "BIS")
  W.advance(w, 1)
  pull(c, true)
  pull(c, false)
  W.advance(w, 3)
  assertFalse(shown(c), "nothing left to answer")
end)

test_("6.2b popup: the command during a pull opens it afterwards, even with nothing left to answer", function(w, lead, c)
  local sid = drop(w, lead)
  press(card(c, sid), "BIS")
  W.advance(w, 1)
  pull(c, true)
  c.RF.FireCallback("LOOT_CMD", "answer")
  assertFalse(shown(c))
  pull(c, false)
  W.advance(w, 1)
  assertTrue(shown(c))
end)

test_("6.2b popup: hiding the whole interface is not closing it", function(w, lead, c)
  drop(w, lead)
  local f = frame(c)
  f:GetScript("OnHide")(f) -- the parent hid: the window itself still says shown
  c.RF.FireCallback("LOOT_CHANGED", nil, nil)
  W.advance(w, 1)
  assertTrue(shown(c))
  assertEqual(next(c.RF.Profile.GetDB().lootPopupHidden or {}), nil)
end)

test_("6.2b popup: what is typed goes with the click, Enter or not, and Escape only leaves the box", function(w, lead, c)
  local sid = drop(w, lead)
  click(card(c, sid).note)
  typeNote(card(c, sid), "no enter")
  card(c, sid).noteBox:Fire("OnEscapePressed")
  assertFalse(card(c, sid).noteBox:HasFocus())
  assertTrue(shown(c))
  press(card(c, sid), "Tmog")
  assertEqual(mine(c, sid).n, "no enter")
end)

test_("6.2b popup: new loot opens it in the middle of trash", function(w, lead, c)
  c.env.InCombatLockdown = function() return true end
  drop(w, lead)
  assertTrue(shown(c))
end)

test_("6.2b popup: drops for other classes are counted, shown on request and never answered for you", function(w, lead, c)
  local sid = drop(w, lead, { RING, TOKEN, TOKEN })
  local line = popup(c).ui.otherLine
  assertTrue(line:IsShown())
  assertEqual(line.text:GetText(), "2 drops for other classes")
  assertEqual(frame(c).subtitleText:GetText(), "1 to answer")
  assertEqual(card(c, sid, 2), nil)
  W.advance(w, 3)
  assertEqual(sent(w, "L_ANS"), 0)
  click(line.toggle)
  W.advance(w, 1)
  press(card(c, sid, 2), "Tmog")
  W.advance(w, 1)
  assertEqual(mine(c, sid, 2).a, "tmog")
end)

test_("6.2b popup: only other classes' drops don't open it", function(w, lead, c)
  drop(w, lead, { TOKEN })
  assertEqual(popup(c).ui, nil)
  assertTrue(popup(c).Open())
  assertTrue(popup(c).ui.otherLine:IsShown())
end)

test_("6.2b popup: long labels wrap to a second row and none is cut", function(w, lead, c)
  local Popup = popup(c)
  local rows = Popup.LayoutButtons({ { w = 200 }, { w = 200 }, { w = 200 }, { w = 32, fixed = true } }, 432, 5)
  assertEqual(#rows, 2)
  assertEqual(rows[1][1].w, 213, "grows to fill the row")
  assertEqual(rows[2][2].w, 32, "the note button doesn't")
  local sid = drop(w, lead)
  local crd = card(c, sid)
  local ys = {}
  for _, b in ipairs(crd.buttons) do
    local _, _, _, x, y = b:GetPoint(1)
    ys[y] = true
    assertTrue(b:GetWidth() >= #b.label:GetText() * 6, b.label:GetText())
    assertTrue(x + b:GetWidth() <= 10 + 432, "inside the card")
  end
  local n = 0
  for _ in pairs(ys) do n = n + 1 end
  assertTrue(n >= 2, "two rows")
end, function(env)
    for _, a in ipairs(env.RoomForty_Data.loot.setup.answers) do
      a.short = a.label .. " for my main spec"
    end
  end)

test_("6.2b popup: an item that loads late is redrawn with its name", function(w, lead, c)
  c.env.known[900001] = nil
  local sid = drop(w, lead)
  assertEqual(card(c, sid).name:GetText(), "Ring", "the guild data's name")
  c.env.known[900001] = "Band"
  c.RF.FireCallback("LOOT_CHANGED", nil, nil)
  W.advance(w, 1)
  assertEqual(card(c, sid).name:GetText(), "Band")
end)

test_("6.2b popup: a burst of news redraws once", function(w, lead, c)
  drop(w, lead)
  local Popup = popup(c)
  local n, real = 0, Popup.Refresh
  Popup.Refresh = function()
    n = n + 1
    return real()
  end
  c.timers = {}
  for _ = 1, 20 do c.RF.FireCallback("LOOT_CHANGED", nil, nil) end
  assertEqual(#c.timers, 1)
  c.timers[1].fn()
  assertEqual(n, 1)
end)

test_("6.2b popup: the test session works with the module off and sends nothing", function(w, _, c)
  c.env.known = {} -- the test session's items don't exist in the game
  c.env.C_Item.DoesItemContainSpec = function() return false end -- as for an item it can't load
  c.RF.SetModuleEnabled("Loot", false)
  W.advance(w, 3) -- what was said on joining
  w.log = {}
  c.Loot.Command("test")
  W.advance(w, 1)
  assertTrue(shown(c))
  assertEqual(frame(c).subtitleText:GetText(), "2 to answer")
  local sid
  for id in pairs(c.Loot.Sessions()) do sid = id end
  assertEqual(card(c, sid, 1).name:GetText(), "Test item 1")
  assertEqual(card(c, sid, 1).badge.text:GetText(), "2x")
  assertEqual(labels(card(c, sid, 2)), "1p,2p,4p,Catalyze,OS/M+,Tmog,Pass")
  press(card(c, sid, 1), "BIS")
  W.advance(w, 3)
  assertEqual(mine(c, sid, 1).a, "absolute-bis")
  assertEqual(#w.log, 0)
end)

test_("popup: drops of a loot test from before a /reload are listed on request only", function(w, _, c)
  c.env.known = {}
  c.Loot.Command("test")
  W.advance(w, 1)
  assertTrue(#popup(c).Collect(false).rows > 0)
  local may = c.Loot.MayPopUp
  c.Loot.MayPopUp = function() return false end -- as after a /reload
  assertEqual(#popup(c).Collect(false).rows, 0)
  assertTrue(#popup(c).Collect(true).rows > 0)
  c.Loot.MayPopUp = may
end)

test_("6.2b popup: the header moves it and the place is remembered", function(w, lead, c)
  drop(w, lead)
  local f = frame(c)
  f.header:Fire("OnDragStart")
  f:ClearAllPoints()
  f:SetPoint("TOPLEFT", _G.UIParent, "TOPLEFT", 100, -100)
  f.header:Fire("OnDragStop")
  local p = c.RF.Profile.GetAnchor("lootPopup")
  assertEqual(p.point .. " " .. p.relPoint, "TOPLEFT CENTER")
  assertEqual(p.x, -860)
  assertEqual(select(4, f:GetPoint(1)), -860)
end)

test_("6.2b popup: a long list stays on the screen and scrolls", function(w, lead, c)
  local items = {}
  for i = 1, 12 do items[i] = "item:900001::::::::" .. (80 + i) end
  drop(w, lead, items)
  assertEqual(frame(c):GetHeight(), 668)
  assertTrue(popup(c).ui.list.child:GetHeight() > 668)
  assertTrue(popup(c).ui.list.track:IsShown())
end)

test_("6.2b popup: closing early doesn't hide drops that arrive afterwards", function(w, lead, c)
  assert(lead.Loot.Open({ b = 1, d = 15, items = { { l = RING }, { l = HELM } } }))
  local late = table.remove(w.bus) -- the second drop is still on its way
  W.advance(w, 1)
  click(frame(c).closeBtn)
  W.hear(c, late)
  W.advance(w, 5)
  assertTrue(shown(c))
end)

test_("6.2b popup: it keeps trying while the game still says we are fighting", function(w, lead, c)
  drop(w, lead)
  pull(c, true)
  c.env.IsEncounterInProgress = function() return true end
  pull(c, false)
  W.advance(w, 3)
  for _ = 1, 20 do c.RF.FireCallback("LOOT_CHANGED", nil, nil) end
  W.advance(w, 3)
  assertFalse(shown(c))
  assertEqual(#c.timers, 1, "one retry at a time")
  c.env.IsEncounterInProgress = function() return false end
  W.advance(w, 1)
  assertTrue(shown(c))
end)

test_("6.2b popup: a fight doesn't lose a note not yet sent under Change", function(w, lead, c)
  local sid = drop(w, lead)
  press(card(c, sid), "BIS")
  W.advance(w, 1)
  click(card(c, sid).change)
  W.advance(w, 1)
  click(card(c, sid).note)
  typeNote(card(c, sid), "actually main spec")
  pull(c, true)
  pull(c, false)
  W.advance(w, 2)
  assertTrue(shown(c))
  assertEqual(card(c, sid).noteBox:GetText(), "actually main spec")
  click(frame(c).closeBtn) -- closed by hand, the draft doesn't bring it back
  pull(c, true)
  pull(c, false)
  W.advance(w, 2)
  assertFalse(shown(c))
end)

test_("6.2b popup: /tk loot answer lists sessions up to a day old", function(w, lead, c)
  local sid = drop(w, lead)
  w.time = w.time + 23 * 3600
  assertEqual(#popup(c).Collect(true).rows, 1)
  w.time = w.time + 2 * 3600
  assertEqual(#popup(c).Collect(true).rows, 0)
  assertFalse(popup(c).Open())
  lead.Loot.SetItemState(sid, 1, "again") -- asked again, it is current once more
  W.advance(w, 1)
  assertEqual(#popup(c).Collect(true).rows, 1)
end)

test_("6.2b popup: asked again, the old note is there as a draft", function(w, lead, c)
  local sid = drop(w, lead)
  click(card(c, sid).note)
  typeNote(card(c, sid), "weak ring")
  press(card(c, sid), "BIS")
  W.advance(w, 1)
  lead.Loot.SetItemState(sid, 1, "again")
  W.advance(w, 1)
  local crd = card(c, sid)
  assertTrue(crd.noteBox:IsShown(), "seen before it is sent again")
  assertEqual(crd.noteBox:GetText(), "weak ring")
  assertFalse(crd.noteBox:HasFocus())
  click(crd.note)
  assertFalse(crd.noteBox:IsShown(), "it can still be put away")
  press(crd, "Major")
  assertEqual(mine(c, sid).n, "weak ring")
end)

test_("6.2b popup: an answer that can't be sent says so and is kept to try again", function(w, lead, c)
  local sid = drop(w, lead, { RING, HELM })
  press(card(c, sid, 2), "Pass")
  W.advance(w, 1)
  w.group = { "Oldlead", "Newlead", "Officer" }
  c.Loot.OnRosterUpdate()
  W.advance(w, 1)
  click(card(c, sid).note)
  typeNote(card(c, sid), "weak ring")
  c.chat = {}
  press(card(c, sid), "BIS")
  W.advance(w, 1)
  assertEqual(#c.chat, 1)
  assertTrue(string.find(c.chat[1], "not in the raid", 1, true) ~= nil, c.chat[1])
  assertEqual(mine(c, sid), nil)
  assertTrue(string.find(labels(card(c, sid)), "BIS", 1, true) ~= nil, "the card stays open")
  assertEqual(card(c, sid).noteBox:GetText(), "weak ring")
  click(card(c, sid, 2).change)
  W.advance(w, 1)
  press(card(c, sid, 2), "Pass")
  assertEqual(#c.chat, 1, "nothing changed, nothing to say")

  w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
  c.Loot.OnRosterUpdate()
  press(card(c, sid), "BIS")
  W.advance(w, 3)
  assertEqual(lead.Loot.Session.Answer(lead.Loot.Get(sid), 1, key("Raider")).n, "weak ring")
end)

test_("6.2b popup: a stamp from the future never stretches the clock", function(w, lead, c)
  local sid = drop(w, lead)
  lead.RF.Profile.GetDB().lootSeq = (w.time + 3600) * 1000
  lead.Loot.SetItemState(sid, 1, "again")
  W.advance(w, 1)
  assertEqual(frame(c).time:GetText(), "5:00")
  W.advance(w, 60)
  assertEqual(frame(c).time:GetText(), "4:00", "and it counts down")
  W.advance(w, 241)
  assertFalse(shown(c))
  local other = drop(w, lead)
  lead.RF.Profile.GetDB().lootSeq = (w.time + 3600) * 1000
  lead.Loot.Award(other, 1, 1, key("Raider"), "tmog")
  W.advance(w, 1)
  assertTrue(popup(c).Open())
  W.advance(w, 61)
  assertEqual(card(c, other), nil, "You won this still ends")
end)

test_("6.2b popup: with the module off nothing is saved, except for a test session", function(w, lead, c)
  local real = drop(w, lead)
  c.RF.SetModuleEnabled("Loot", false)
  local db = c.RF.Profile.GetDB()
  db.lootPopupHidden = nil
  pull(c, true)
  pull(c, false)
  W.advance(w, 3)
  assertEqual(db.lootPopupHidden, nil)
  c.Loot.Command("test")
  W.advance(w, 1)
  click(frame(c).closeBtn)
  local n = 0
  for sid in pairs(db.lootPopupHidden) do
    n = n + 1
    assertTrue(sid ~= real and c.Loot.Get(sid).x ~= nil)
  end
  assertEqual(n, 1)
end)

test_("6.2b popup: another profile's place is taken at once", function(w, lead, c)
  drop(w, lead)
  c.RF.Profile.SetAnchor("lootPopup", "TOPLEFT", "TOPLEFT", 40, -60)
  c.RF.FireCallback("PROFILE_CHANGED", "Other")
  local point, _, relPoint, x, y = frame(c):GetPoint(1)
  assertEqual(table.concat({ point, relPoint, x, y }, " "), "TOPLEFT TOPLEFT 40 -60")
end)

test_("6.2b popup: the game's own word for a boss fight counts", function(w, lead, c)
  c.env.C_InstanceEncounter = { IsEncounterInProgress = function() return true end }
  drop(w, lead)
  assertFalse(shown(c))
end)

-- The mocked game names frames in our globals and an earlier run's stay behind, which
-- fails its own "nothing is built yet" check the second time.
t.mocked(function()
  for _, s in ipairs(scenes) do
    test(s.name, function() play(s) end)
  end
end)
