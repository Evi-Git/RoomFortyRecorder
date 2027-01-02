-- 6.9a: the `/tk` window. Run by test_lua.lua.

local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse

-- Kept in a profile, but set where they are used and not on a page.
local NOT_ON_A_PAGE = {
  -- "Size and look" in Move on screen
  "reminders.barSpacing", "reminders.iconGrowth", "reminders.iconSpacing", "reminders.iconFontSize", "reminders.iconTimerSize",
  "reminders.textFontSize", "reminders.textGrowth", "reminders.textSpacing", "reminders.circleGrowth", "reminders.circleSpacing",
  "reminders.circleFontSize", "note.width", "note.height",
  "reminders.groupIconsEnabled", "reminders.groupTextEnabled", "reminders.groupBarsEnabled", "reminders.groupCirclesEnabled",
  -- a button in another window, a command, or nothing to choose
  "loot.hideVotes", "timers.useGuesses", "note.personalOnly", "modules.QoL.muted", "audio.ttsVoiceId", "core.theme",
  "core.fontShadow", "core.iconZoom",
  "auras.mutedSounds", "auras.hiddenPictures", -- the Mute and Hide buttons of the guild's rule list
}

t.mocked(function(env)
  local RF = env.RF
  local P, S = RF.Profile, RF.Settings

  local function window() return _G.RoomFortySettingsFrame end
  local function reset()
    _G.RoomForty_Data = nil
    P.ResetActiveProfileOverrides()
  end
  local function rows()
    local list = {}
    for _, row in ipairs(window().rowPool) do
      if row:IsShown() then list[#list + 1] = row end
    end
    return list
  end
  local function row(label)
    for _, r in ipairs(rows()) do
      if r.label:GetText() == label then return r end
    end
  end
  local function card(label)
    for _, c in ipairs(window().content.overview.cards) do
      if c.label:GetText() == label then return c end
    end
  end
  local function search(text)
    local box = window().searchBox
    box:SetText(text)
    box:Fire("OnTextChanged", true)
  end
  local function navButton(id)
    for _, btn in ipairs(window().navButtons) do
      if btn.page.id == id then return btn end
    end
  end

  test("/tk window: every setting is on one page, and none is forgotten", function()
    local left, seen = {}, {}
    for key in pairs(P.DEFAULTS) do left[key] = true end
    for _, key in ipairs(NOT_ON_A_PAGE) do
      assertTrue(left[key], key .. " is gone: take it off this list")
      left[key] = nil
    end
    for _, item in ipairs(P.SCHEMA) do
      assertFalse(seen[item.key] == true, "twice: " .. item.key)
      seen[item.key], left[item.key] = true, nil
      assertTrue(P.DEFAULTS[item.key] ~= nil or item.kind == "button", "no default: " .. item.key)
    end
    assertEqual(#P.SCHEMA, 165)
    local names = {}
    for key in pairs(left) do names[#names + 1] = key end
    table.sort(names)
    assertEqual(table.concat(names, " "), "", "on no page")
    for _, key in ipairs(NOT_ON_A_PAGE) do assertFalse(seen[key] == true, key .. " has a page now") end
  end)

  test("/tk window: every page draws its settings and buttons, one under the other", function()
    reset()
    S.Open()
    for _, page in ipairs(P.PAGES) do
      S.Open(page.id)
      assertEqual(window().pageHead.title:GetText(), page.label)
      local want = page.cards and 0 or #P.QuerySchema({ page = page.id }) - (page.master and 1 or 0)
      assertEqual(#rows(), want, page.id)
      local bottom = 0
      for _, r in ipairs(rows()) do
        local y = -r._points[1].y
        assertTrue(y >= bottom, page.id .. ": " .. r.label:GetText() .. " lies on the row above")
        bottom = y + r:GetHeight()
      end
      assertTrue(window().scrollWrap.child:GetHeight() >= bottom, page.id)
      local right = 0
      for _, action in ipairs(page.actions or {}) do
        local btn = window().actions[action[1]]
        assertTrue(btn:IsShown() and btn.label:GetText() ~= "", action[1])
        assertTrue(btn._points[1].x >= right, action[1])
        right = btn._points[1].x + btn:GetWidth()
      end
      assertTrue(right <= 726, page.id .. ": its buttons fit")
    end
  end)

  test("/tk window: nothing in the menu moves, and pages use the same frames again", function()
    local function places()
      local out = {}
      for i, btn in ipairs(window().navButtons) do
        assertTrue(btn:IsShown())
        out[i] = btn._points[1].x .. "," .. btn._points[1].y .. "," .. btn:GetHeight()
      end
      return table.concat(out, " ")
    end
    for _, btn in ipairs(window().navButtons) do btn:Fire("OnClick") end
    local before, made, real = places(), 0, _G.CreateFrame
    _G.CreateFrame = function(...) made = made + 1; return real(...) end
    for _, btn in ipairs(window().navButtons) do
      btn:Fire("OnClick")
      assertEqual(places(), before)
      assertTrue(btn.stripe:IsShown())
    end
    _G.CreateFrame = real
    assertEqual(made, 0, "frames made for pages seen before")
    local last = window().navButtons[#window().navButtons]
    assertTrue(-last._points[1].y + 26 <= 660 - 48 - 4 - 40 - 8, "the menu ends above the buttons")
  end)

  test("/tk window: a menu click leaves a window that was dragged where it is", function()
    S.Open()
    local f = window()
    f:Fire("OnDragStart")
    f:ClearAllPoints(); f:SetPoint("CENTER", _G.UIParent, "CENTER", 300, 20)
    f:Fire("OnDragStop")
    navButton("sound"):Fire("OnClick")
    assertEqual(f._points[1].x, 300)
    S.Open()
    assertEqual(f._points[1].x, 0)
  end)

  test("/tk window: the search finds settings by today's name, their old name and their page", function()
    S.Open("overview")
    local function found(text, key)
      search(text)
      local label = P.GetItem(key).label
      assertTrue(row(label) ~= nil, text .. " should find " .. label)
      assertEqual(window().pageHead.title:GetText(), "Search")
    end
    found("crop", "core.iconBorder")
    found("TTS", "audio.ttsEnabled")
    found("feast", "qol.consumableFeast")
    found("lookahead window", "reminders.lookahead")
    found("combat displays", "reminders.lookahead")
    found("show ahead", "reminders.lookahead")
    found("audio & muter", "audio.channel")
    for _, btn in ipairs(window().navButtons) do assertFalse(btn.stripe:IsShown(), "no page is open") end
    search("no such thing")
    assertEqual(#rows(), 0)
    assertEqual(window().pageHead.intro:GetText(), "No setting has that word.")
    window().pageHead.clearBtn:Fire("OnClick")
    assertEqual(window().pageHead.title:GetText(), "Overview")
    assertEqual(window().searchBox:GetText(), "")
  end)

  test("/tk window: Changed by me lists what you changed, also by its old name, and Reset takes it back", function()
    reset()
    P.SetOverride("reminders.lookahead", 15)
    P.SetOverride("note.enabled", false)
    S.Open("overview")
    assertEqual(window().overridesBtn.label:GetText(), "Changed by me (2)")
    window().overridesBtn:Fire("OnClick")
    assertEqual(#rows(), 2)
    search("overrides")
    assertEqual(window().pageHead.title:GetText(), "Changed by me")
    assertEqual(#rows(), 2)
    row("Show ahead (seconds)").resetBtn:Fire("OnClick")
    assertEqual(P.Get("reminders.lookahead"), 8)
    assertEqual(#rows(), 1)
    row("Raid note").resetBtn:Fire("OnClick")
    assertEqual(window().pageHead.intro:GetText(), "You use the guild's settings everywhere.")
  end)

  test("/tk window: Reset and Accept throw away what is half typed (#374 A1)", function()
    reset()
    P.SetOverride("qol.inviteKeywords", "raid")
    S.Open("invites")
    local r = row("Words that count")
    r.textInput:SetFocus()
    r.textInput:SetText("raid, half")
    r.resetBtn:Fire("OnClick")
    assertEqual(P.GetProvenance("qol.inviteKeywords"), "guild")
    assertEqual(row("Words that count").textInput:GetText(), P.Get("qol.inviteKeywords"))
    P.SetOverride("reminders.lookahead", 12)
    S.Open("reminders")
    r = row("Show ahead (seconds)")
    r.slider.editBox:SetFocus()
    r.slider.editBox:SetText("20")
    r.resetBtn:Fire("OnClick")
    assertEqual(P.Get("reminders.lookahead"), 8)
    assertEqual(row("Show ahead (seconds)").slider.editBox:GetText(), "8")
  end)

  test("/tk window: a profile switch does not save what is half typed to the new profile (#374 C3)", function()
    reset()
    local first = P.GetActiveProfileName()
    S.Open("invites")
    local r = row("Words that count")
    r.textInput:SetFocus()
    r.textInput:SetText("raid")
    P.SelectProfile("Other spec")
    assertEqual(P.GetProvenance("qol.inviteKeywords"), "guild")
    S.Open("reminders")
    r = row("Show ahead (seconds)")
    r.slider.editBox:SetFocus()
    r.slider.editBox:SetText("20")
    P.SelectProfile(first)
    assertEqual(P.Get("reminders.lookahead"), 8)
    assertTrue(P.DeleteProfile("Other spec"))
    reset()
  end)

  test("/tk window: what is typed is saved when you go to another page, once and to its own setting", function()
    reset()
    S.Open("invites")
    local r, saves = row("Words that count"), {}
    local real = P.SetOverride
    P.SetOverride = function(key, value) saves[#saves + 1] = key .. "=" .. tostring(value); return real(key, value) end
    r.textInput:SetFocus()
    r.textInput:SetText("raid")
    navButton("reminders"):Fire("OnClick")
    r = row("Show ahead (seconds)")
    r.slider.editBox:SetFocus()
    r.slider.editBox:SetText("20")
    navButton("note"):Fire("OnClick")
    P.SetOverride = real
    assertEqual(table.concat(saves, " "), "qol.inviteKeywords=raid reminders.lookahead=20")
    assertEqual(#rows(), 5)
    reset()
  end)

  test("/tk window: leaving the search gives the keys back to the game (#374 A2)", function()
    S.Open("overview")
    local box = window().searchBox
    for _, leave in ipairs({ navButton("note"), window().pageHead.clearBtn, window().overridesBtn }) do
      box:SetFocus()
      search("size")
      leave:Fire("OnClick")
      assertFalse(box:HasFocus())
      assertEqual(box:GetText(), "")
    end
    window().pageHead.clearBtn:Fire("OnClick")
  end)

  test("/tk window: a change on a row the guild updated says so in place, and a long update fits (#374 A4)", function()
    reset()
    _G.RoomForty_Data = { schemaVersion = 1, guildDefaults = {
      ["reminders.barWidth"] = 300, ["qol.combatLogIn"] = "raidMythic",
    } }
    P.SyncGuildDefaults()
    P.SetOverride("reminders.barWidth", 200)
    P.SetOverride("qol.combatLogIn", "arena")
    _G.RoomForty_Data.guildDefaults["reminders.barWidth"] = 320
    _G.RoomForty_Data.guildDefaults["qol.combatLogIn"] = "raidMythic,raidHeroic,raidNormal,raidFinder,keystone,delve"
    _G.HIDDEN_TEXT_HAS_NO_SIZE = true
    S.Open("combatlog")
    _G.HIDDEN_TEXT_HAS_NO_SIZE = nil
    local r = row("Record in")
    assertTrue(r.prov:IsShown() and r.prov:GetWidth() > 0)
    assertTrue(14 + r.prov:GetWidth() + 10 + 48 + 6 + 58 <= 726 - 218 - 14, "Keep and Accept stay left of the control")
    S.Open("reminders")
    r = row("Bar width")
    r.slider.editBox:SetText("240")
    r.slider.editBox:Fire("OnEnterPressed")
    assertEqual(P.Get("reminders.barWidth"), 240)
    assertEqual(r.prov:GetText(), "Kept yours.")
    assertTrue(r.prov:IsShown() and r.resetBtn:IsShown())
    assertFalse(r.keepBtn:IsShown() or r.acceptBtn:IsShown())
    _G.RoomForty_Data.guildDefaults["reminders.barWidth"] = 340
    S.Refresh()
    r.slider.editBox:SetText("340")
    r.slider.editBox:Fire("OnEnterPressed")
    assertEqual(r.prov:GetText(), "Same as the guild's.")
    assertFalse(r.resetBtn:IsShown())
    S.Refresh()
    assertFalse(row("Bar width").prov:IsShown())
    reset()
  end)

  test("/tk window: a click draws the page once", function()
    reset()
    S.Open("note")
    local real, drawn = P.CountOverrides, 0
    P.CountOverrides = function(...) drawn = drawn + 1; return real(...) end
    row("Hide lines that are done").toggle:Fire("OnClick")
    local first = drawn
    S.Open("invites")
    local box = row("Words that count").textInput
    box:SetFocus()
    box:SetText("raid")
    drawn = 0
    navButton("note"):Fire("OnClick")
    P.CountOverrides = real
    assertEqual(first, 1)
    assertEqual(drawn, 1, "leaving a page while typing")
    reset()
  end)

  test("/tk window: a page's own switch is in its header, and the menu says Off", function()
    reset()
    S.Open("note")
    local head, tag = window().pageHead, navButton("note").tag
    assertTrue(head.toggle:IsShown() and head.toggle:GetValue())
    assertEqual(tag:GetText(), "")
    assertFalse(head.resetBtn:IsShown())
    head.toggle:Fire("OnClick")
    assertFalse(P.Get("note.enabled"))
    assertEqual(tag:GetText(), "Off")
    assertTrue(head.resetBtn:IsShown())
    head.resetBtn:Fire("OnClick")
    assertTrue(P.Get("note.enabled"))
    S.Open("fonts")
    assertFalse(head.toggle:IsShown() or head.resetBtn:IsShown())
    -- One switch for all of these is on another page, so the page says so.
    S.Open("overview")
    card("Group and comfort tools").toggle:Fire("OnClick")
    assertFalse(P.Get("modules.QoL.enabled"))
    for _, id in ipairs({ "invites", "drops", "fight", "repair", "combatlog" }) do
      assertEqual(navButton(id).tag:GetText(), "Off", id)
      S.Open(id)
      assertTrue(string.find(window().note:GetText(), "Turn them on in Overview", 1, true) ~= nil and window().note:IsShown())
    end
    reset()
    S.Open("invites")
    assertFalse(window().note:IsShown())
  end)

  test("/tk window: what the guild changed after you offers Keep and Accept, on rows and in the header", function()
    reset()
    _G.RoomForty_Data = { schemaVersion = 1, guildDefaults = { ["reminders.barWidth"] = 300, ["note.enabled"] = true } }
    P.SyncGuildDefaults()
    P.SetOverride("reminders.barWidth", 200)
    P.SetOverride("note.enabled", false)
    P.GetActiveProfile().guildSnapshot["note.enabled"] = false
    _G.RoomForty_Data.guildDefaults["reminders.barWidth"] = 320
    S.Open("reminders")
    local r = row("Bar width")
    assertTrue(r.prov:IsShown() and r.keepBtn:IsShown() and r.acceptBtn:IsShown())
    assertEqual(r.prov:GetText(), "Guild updated: now 320")
    local tall = r:GetHeight()
    r.keepBtn:Fire("OnClick")
    assertEqual(P.Get("reminders.barWidth"), 200)
    assertFalse(r.keepBtn:IsShown())
    assertTrue(r.resetBtn:IsShown() and r:GetHeight() < tall)
    S.Open("note")
    local head = window().pageHead
    assertEqual(head.prov:GetText(), "Guild updated: now On")
    head.acceptBtn:Fire("OnClick")
    assertTrue(P.Get("note.enabled"))
    assertFalse(head.prov:IsShown() or head.acceptBtn:IsShown())
    reset()
  end)

  test("/tk window: it makes room for the timeline, but not in a fight, when that doesn't open", function()
    S.Open("timeline")
    local real, button = _G.InCombatLockdown, window().actions.timeline
    -- Open already, so only the fight keeps `/tk` there.
    local had = _G.RoomFortyTimelineFrame
    _G.RoomFortyTimelineFrame = { IsShown = function() return true end }
    _G.InCombatLockdown = function() return true end
    button:Fire("OnClick")
    local stayed = window():IsShown()
    _G.InCombatLockdown, _G.RoomFortyTimelineFrame = real, had
    assertTrue(stayed)
    button:Fire("OnClick")
    assertFalse(window():IsShown())
    local timeline = _G.RoomFortyTimelineFrame
    if timeline then timeline:Hide() end
  end)

  test("/tk window: Overview has a card for each main switch, with Reset, Keep and Accept", function()
    reset()
    S.Open("overview")
    local cards = window().content.overview.cards
    assertEqual(#cards, 7)
    for _, c in ipairs(cards) do assertTrue(P.GetItem(c.entry[1]).kind == "toggle" and c.icon ~= nil) end
    local c = card("Raid note")
    assertEqual(c.desc:GetText(), "Assignments as a list")
    assertFalse(c.resetBtn:IsShown())
    c.toggle:Fire("OnClick")
    assertFalse(P.Get("note.enabled"))
    assertEqual(navButton("note").tag:GetText(), "Off")
    assertTrue(c.resetBtn:IsShown())
    c.resetBtn:Fire("OnClick")
    assertTrue(P.Get("note.enabled") and c.toggle:GetValue())

    _G.RoomForty_Data = { schemaVersion = 1, guildDefaults = { ["note.enabled"] = true } }
    P.SyncGuildDefaults()
    P.SetOverride("note.enabled", false)
    P.GetActiveProfile().guildSnapshot["note.enabled"] = false
    S.Refresh()
    assertEqual(c.prov:GetText(), "Guild: now On")
    -- In a wide font too, Accept ends before the switch (which is 40 wide, 14 from the edge).
    local measure = c.prov.GetStringWidth
    c.prov.GetStringWidth = function() return 142 end
    S.Refresh()
    c.prov.GetStringWidth = measure
    local provW = c.prov:GetWidth()
    assertTrue(provW > 0 and 64 + provW + 8 + c.keepBtn:GetWidth() + 6 + c.acceptBtn:GetWidth() < c:GetWidth() - 54, provW)
    assertTrue(c.keepBtn:IsShown() and c.acceptBtn:IsShown())
    assertFalse(c.desc:IsShown(), "the guild's line takes its place")
    c.acceptBtn:Fire("OnClick")
    assertTrue(P.Get("note.enabled") and c.desc:IsShown())
    -- The search still finds the one switch that is only here, as a row.
    search("comfort tools")
    assertTrue(row("Group and comfort tools") ~= nil)
    assertFalse(window().content.overview:IsShown())
    reset()
  end)

  test("/tk window: Overview says what this week's plan has, how old it is and how much is mine", function()
    reset()
    local Engine = RF.GetModule("Reminders").Engine
    local PM = RF.GetModule("Reminders").PlanMerge
    local realNow, realId = RF.ServerTime, RF.GetPlayerIdentity
    local now = 1798545600 -- Tue 2026-12-29, 12:00 UTC: still the week of the 22nd
    RF.ServerTime = function() return now end
    RF.GetPlayerIdentity = function()
      return { name = "Aegis", nameRealm = "Aegis-Area52", key = "aegis-area52", classToken = "PALADIN", classId = 2, specId = 65, role = "healer", range = "melee", subgroup = 1 }
    end
    local function line()
      S.Open("overview")
      return window().content.overview.plan.line:GetText()
    end
    assertEqual(line(), "Not synced yet. Run the Toolkit app, then type /reload.")
    local week = PM.CurrentRaidWeek(now)
    assertEqual(week, "2026-12-22")
    local function plan(enc, diff, ofWeek, hoursAgo)
      return {
        encounterId = enc, difficultyId = diff, week = ofWeek, planRev = (now - hoursAgo * 3600 - 60) * 1000000 + 1,
        rows = {
          a = { name = "Aegis", realm = "Area 52", key = "aegis-area52", class = "PALADIN" },
          b = { name = "Other", realm = "Area 52", key = "other-area52", class = "MAGE" },
        },
        cds = { c1 = { row = "a", spellId = 31821, t = 20, timer = "pull" }, c2 = { row = "b", spellId = 45438, t = 30, timer = "pull" } },
        notes = {},
      }
    end
    local data = { schemaVersion = 1, week = week, plans = {
      plan(3001, 15, week, 50), plan(3001, 16, week, 3), plan(3002, 16, week, 30), plan(3003, 16, "2026-12-29", 1),
    } }
    _G.RoomForty_Data = data
    assertEqual(line(), "2 bosses, changed 3 hours ago. 3 reminders for you.")
    -- Hiding one of mine takes it out of the count.
    PM.SetOverride("3002-16", "cd:c1", { hidden = true })
    assertEqual(line(), "2 bosses, changed 3 hours ago. 2 reminders for you.")
    PM.ClearOverride("3002-16", "cd:c1")
    data.plans = { plan(3001, 16, "2026-12-15", 200) }
    assertEqual(line(), "No plan for this week yet. Until there is one, the last one plays.")
    -- An officer pushes this week's over it, or an older one, which doesn't play.
    local db = P.GetDB()
    db.livePush = { ["3001-16"] = plan(3001, 16, week, 2) }
    assertEqual(line(), "1 boss, changed 2 hours ago. 1 reminder for you.")
    db.livePush = { ["3001-16"] = plan(3001, 16, "2026-12-15", 1) }
    assertEqual(line(), "No plan for this week yet. Until there is one, the last one plays.")
    -- Next week's draft, pushed early, isn't this week's plan, with or without a synced one.
    db.livePush = { ["3001-16"] = plan(3001, 16, "2026-12-29", 1) }
    assertEqual(line(), "No plan for this week yet.")
    data.plans = {}
    assertEqual(line(), "No plan for this week yet.")
    _G.RoomForty_Data = nil
    assertEqual(line(), "Not synced yet. Run the Toolkit app, then type /reload.")
    _G.RoomForty_Data = data
    -- A pushed note says no week: it is for now.
    db.livePush["3001-16"].week = nil
    assertEqual(line(), "1 boss, changed 1 hour ago. 1 reminder for you.")
    db.livePush = nil
    -- Synced on Monday, read after the reset: the Toolkit sent both weeks, last week's first.
    data.week = "2026-12-15"
    data.plans = { plan(3001, 16, "2026-12-15", 200), plan(3001, 16, week, 60) }
    assertEqual(line(), "1 boss, changed 2 days ago. 1 reminder for you.")
    data.week = week
    data.plans = {}
    assertEqual(line(), "No plan for this week yet.")
    data.status = "serverUnsupported"
    assertEqual(line(), "The guild server needs an update. Tell an officer.")
    RF.ServerTime, RF.GetPlayerIdentity = realNow, realId
    assertTrue(type(Engine.WeekSummary().bosses) == "number")
    reset()
  end)

  test("/tk window: Loot in your bags is there for who may ask the raid, and /tk makes room (#382 C1)", function()
    local loot, asked, getModule = RF.Loot, nil, RF.GetModule
    local lead = false
    RF.GetModule = function(name) return name == "Loot" and {} or getModule(name) end
    RF.Loot = { IsEnabled = function() return true end, AmLead = function() return lead end }
    -- Each word opens its window.
    local open = { IsShown = function() return true end }
    _G.RoomFortyBagsFrame, _G.RoomFortyTradesFrame = open, open
    RF.RegisterCallback("LOOT_CMD", "test-bags", function(_, word) asked = word end)
    S.Open("loot")
    local btn = window().actions.lootBags
    assertFalse(btn._enabled)
    lead = true
    S.Refresh()
    assertTrue(btn._enabled)
    btn:Fire("OnClick")
    assertEqual(asked, "bags")
    assertFalse(window():IsShown())
    S.Open("loot")
    window().actions.lootTrades:Fire("OnClick")
    assertEqual(asked, "trades")
    assertFalse(window():IsShown())
    S.Open("loot")
    RF.UnregisterCallback("LOOT_CMD", "test-bags")
    RF.Loot, RF.GetModule = loot, getModule
    _G.RoomFortyBagsFrame, _G.RoomFortyTradesFrame = nil, nil
    S.Refresh()
  end)

  test("/tk window: Overview's buttons are its own, and gone on the next page", function()
    reset()
    S.Open("overview")
    local actions = window().actions
    for _, id in ipairs({ "timeline", "test", "version" }) do assertTrue(actions[id]:IsShown(), id) end
    actions.version:Fire("OnClick")
    assertEqual(window().pageHead.title:GetText(), "Version check")
    for _, id in ipairs({ "timeline", "test", "version" }) do assertFalse(actions[id]:IsShown(), id) end
    S.Open("timeline")
    assertTrue(actions.timeline:IsShown())
    assertFalse(actions.test:IsShown())
  end)

  test("/tk ver opens the page and asks once; Only show those, Check again", function()
    reset()
    local RC, C = RF.ReadyCheck, RF.Comms
    local old = {}
    for _, g in ipairs({ "IsInRaid", "IsInGroup", "GetNumGroupMembers", "GetRaidRosterInfo", "C_Timer" }) do old[g] = _G[g] end
    local names = { "Tester", "Bravo", "Charlie", "Delta" }
    _G.IsInRaid = function() return true end
    _G.IsInGroup = _G.IsInRaid
    _G.GetNumGroupMembers = function() return #names end
    _G.GetRaidRosterInfo = function(i) return names[i] .. "-Area52", 0, 1, 90, "Mage", "MAGE", nil, true end
    local timers, asked, realSend = {}, 0, C.Send
    _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
    C.Send = function(kind, _, _, _, onSent)
      if kind == "VER_REQ" then asked = asked + 1; onSent() end
      return 1, 1, 1
    end
    C.SetInEncounter(false)
    window():Hide()
    _G.SlashCmdList.ROOMFORTY("ver")
    assertTrue(window():IsShown())
    assertEqual(_G.RoomFortyVerFrame, nil, "the old window is gone")
    assertEqual(asked, 1)
    local page = window().content.version
    local function shown()
      local out = {}
      for _, r in ipairs(page.rows) do
        if r:IsShown() then out[#out + 1] = r.cells[1]:GetText() end
      end
      return table.concat(out, " ")
    end
    local V = RF.VERSION
    local function answer(name, ver, loot)
      RC.HandleVersionResponse({ ver = ver, plans = 1, rev = 0, hash = "x", loot = loot, reqId = RC.GetActiveVersionReqId() }, name .. "-Area52")
    end
    answer("Tester", V, "on")
    answer("Bravo", V, "on")
    answer("Charlie", V, "off")
    assertEqual(page.rest:GetText(), "Asking. 3 of 4 have answered.")
    assertFalse(page.onlyBtn:IsShown(), "nobody can tell yet")
    assertEqual(shown(), "Charlie Delta Bravo Tester", "a known problem, then whoever we wait for")
    for _, fn in ipairs(timers) do fn() end
    assertEqual(page.good:GetText() .. " " .. page.rest:GetText(), "2 of 4 are ready. 2 need something.")
    assertEqual(shown(), "Delta Charlie Bravo Tester")
    assertEqual(page.onlyBtn.label:GetText(), "Only show those 2")
    page.onlyBtn:Fire("OnClick")
    assertEqual(shown(), "Delta Charlie")
    assertTrue(window().scrollWrap.child:GetHeight() >= page:GetHeight())
    page.againBtn:Fire("OnClick")
    assertEqual(asked, 2)
    assertTrue(page.onlyBtn:IsShown(), "the filter stays while the raid answers")
    page.onlyBtn:Fire("OnClick")
    -- In a fight: no question, a line that says why, and the rows stay.
    C.SetInEncounter(true)
    local before = shown()
    page.againBtn:Fire("OnClick")
    assertEqual(asked, 2)
    assertEqual(shown(), before)
    assertTrue(string.find(page.rest:GetText(), "In a fight", 1, true) ~= nil)
    C.SetInEncounter(false)
    -- An answer that comes in on another page draws nothing there.
    S.Open("note")
    answer("Delta", V, "on")
    assertFalse(page:IsShown())
    C.Send = realSend
    for g, v in pairs(old) do _G[g] = v end
    for _, g in ipairs({ "IsInRaid", "IsInGroup", "GetNumGroupMembers", "GetRaidRosterInfo" }) do
      if old[g] == nil then _G[g] = nil end
    end
    reset()
  end)

  test("/tk window: the profile picker is on Profiles", function()
    reset()
    S.Open("profiles")
    local card = window().profCard
    assertTrue(card:IsShown())
    assertEqual(card.picker.label:GetText(), "Default")
    card.nameBox:SetText("Alt")
    card.createBtn:Fire("OnClick")
    assertEqual(P.GetActiveProfileName(), "Alt")
    assertEqual(card.picker.label:GetText(), "Alt")
    card.picker._onChange("Default")
    assertEqual(P.GetActiveProfileName(), "Default")
    card.picker._onChange("Alt")
    -- Arming one button disarms the other.
    local after = _G.C_Timer.After
    _G.C_Timer.After = function() end -- the five seconds don't pass
    card.resetAllBtn:Fire("OnClick")
    card.deleteBtn:Fire("OnClick")
    assertEqual(card.resetAllBtn.label:GetText(), "Reset to the guild's settings")
    assertEqual(P.GetActiveProfileName(), "Alt")
    card.deleteBtn:Fire("OnClick")
    _G.C_Timer.After = after
    assertEqual(P.GetActiveProfileName(), "Default")
    S.Open("sound")
    assertFalse(card:IsShown())
    window():Hide()
  end)
end)

-- With the real loot files, so a button's window is the one that really opens.
t.mocked(function(env)
  local RF = env.RF
  local S, W = RF.Settings, RF.Widgets

  local GLOBALS = { "hooksecurefunc", "IsEncounterInProgress", "IsInGroup", "IsInRaid", "UnitIsGroupLeader",
    "UnitIsGroupAssistant", "RoomForty_Data", "RoomFortyDB" }
  local saved = {}
  for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end
  local function restore()
    for _, name in ipairs(GLOBALS) do _G[name] = saved[name] end
  end
  -- As the game's: `fn` runs after the method, with the same arguments.
  _G.hooksecurefunc = function(object, method, fn)
    local real = object[method]
    object[method] = function(...)
      real(...)
      fn(...)
    end
  end
  for _, file in ipairs({ "Setup", "Session", "Sync", "Items", "Test", "Trades", "Bags" }) do
    assert(loadfile("assets/addon/RoomForty_Loot/" .. file .. ".lua"))("RoomForty_Loot", {})
  end

  -- On the loot council, and with assist or not.
  local assist = false
  local function raid()
    _G.IsInGroup = function() return true end
    _G.IsInRaid = _G.IsInGroup
    _G.UnitIsGroupLeader = function() return false end
    _G.UnitIsGroupAssistant = function() return assist end
    _G.RoomForty_Data = { schemaVersion = 1, loot = {
      scope = "guild", items = {},
      setup = { v = 1, answers = { { id = "pass", label = "Pass", on = "both" } }, council = { RF.GetPlayerKey() } },
    } }
    RF.SetModuleEnabled("Loot", true)
  end
  local function tk() return _G.RoomFortySettingsFrame end
  local function press(id)
    S.Open("loot")
    tk().actions[id]:Fire("OnClick")
  end

  test("/tk window: it stays when Items to hand over has nothing to open (#382 C4)", function()
    raid()
    RF.SetModuleEnabled("Loot", false)
    press("lootTrades")
    assertTrue(tk():IsShown())
    assertEqual(_G.RoomFortyTradesFrame, nil)
    RF.SetModuleEnabled("Loot", true)
    press("lootTrades")
    assertTrue(_G.RoomFortyTradesFrame:IsShown())
    assertFalse(tk():IsShown())
    _G.RoomFortyTradesFrame:Hide()
  end)

  test("/tk window: it stays for a dead player during a pull, and nothing opens (#382 C5)", function()
    raid()
    assist = true
    -- Dead: out of combat, while the pull goes on.
    _G.IsEncounterInProgress = function() return true end
    RF.FireCallback("ENCOUNTER_STARTED", { encounterId = 3001 })
    for _, id in ipairs({ "lootTrades", "lootBags", "lootTest" }) do
      press(id)
      assertTrue(tk():IsShown(), id)
    end
    _G.IsEncounterInProgress = nil
    RF.FireCallback("ENCOUNTER_ENDED")
    for _, name in ipairs({ "RoomFortyTradesFrame", "RoomFortyBagsFrame" }) do
      assertTrue(_G[name]:IsShown(), name .. " comes after the pull")
      _G[name]:Hide()
    end
    for _, id in ipairs({ "lootBags", "lootTest" }) do
      press(id)
      assertFalse(tk():IsShown(), id)
    end
    _G.RoomFortyBagsFrame:Hide()
  end)

  test("/tk window: Loot in your bags follows lead and assist while the page is open (#382 C6)", function()
    assist = false
    raid()
    S.Open("loot")
    local btn = tk().actions.lootBags
    assertFalse(btn._enabled)
    assist = true
    RF.Loot.OnRosterUpdate()
    assertTrue(btn._enabled)
    assist = false
    RF.Loot.OnRosterUpdate()
    assertFalse(btn._enabled)
    -- Closed, nothing listens: the button is left as it was.
    tk():Hide()
    assist = true
    RF.Loot.OnRosterUpdate()
    assertFalse(btn._enabled)
    S.Open("loot")
    assertTrue(btn._enabled)
    -- Off with the loot council, also for a lead.
    RF.SetModuleEnabled("Loot", false)
    assertFalse(btn._enabled)
    tk():Hide()
  end)

  test("/tk window: Escape closes Paste a note first once it is brought to the front (#382 C7)", function()
    W.ResetDialogStack()
    RF.FireCallback("OPEN_PASTE_DIALOG")
    local paste = _G.RoomFortyPasteModal
    S.Open("overview")
    assertEqual(W.GetTopDialogName(), "RoomFortySettingsFrame")
    local raised = paste._raised or 0
    RF.FireCallback("OPEN_PASTE_DIALOG")
    assertEqual(paste._raised, raised + 1)
    assertEqual(W.GetTopDialogName(), "RoomFortyPasteModal")
    assertEqual(_G.UISpecialFrames[#_G.UISpecialFrames], "RoomFortyPasteModal")
    W.CloseTopDialog()
    assertFalse(paste:IsShown())
    assertEqual(W.GetTopDialogName(), "RoomFortySettingsFrame")
    tk():Hide()
  end)

  test("Widgets: a raised window takes what it had opened with it, and stays under it", function()
    W.ResetDialogStack()
    local under = W.CreateWindowShell({ name = "RoomFortyTestUnder" })
    local over = W.CreateWindowShell({ name = "RoomFortyTestOver" })
    local child = _G.CreateFrame("Frame", "RoomFortyTestChild", under.body)
    under:Show()
    W.PushDialog(child)
    over:Show()
    under:Raise()
    local order = {}
    while W.GetTopDialogName() do
      order[#order + 1] = W.GetTopDialogName()
      W.PopDialog(_G[order[#order]], false)
    end
    assertEqual(table.concat(order, " "), "RoomFortyTestChild RoomFortyTestUnder RoomFortyTestOver")
    under:Hide()
    over:Hide()
  end)

  test("Widgets: an open menu stays above a window that is raised", function()
    W.ResetDialogStack()
    local under = W.CreateWindowShell({ name = "RoomFortyTestMenuUnder" })
    under:Show()
    local list = W.CreateDropdown(under.body, { options = { { value = 1, label = "One" } }, value = 1 })
    list:Fire("OnClick")
    local menu = W.GetTopDialogName()
    assertTrue(list.menu:IsShown() and menu ~= "RoomFortyTestMenuUnder")
    under:Raise()
    assertEqual(W.GetTopDialogName(), menu)
    W.CloseTopDialog()
    assertFalse(list.menu:IsShown())
    assertTrue(under:IsShown())
    under:Hide()
  end)

  restore()
end)
