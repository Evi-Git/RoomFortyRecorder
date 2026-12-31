-- 6.9a: the `/tk` window. Run by test_lua.lua.

local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse

-- Kept in a profile, but set where they are used and not on a page.
local NOT_ON_A_PAGE = {
  -- the gear menus of Preview (Move on screen, 6.9c)
  "reminders.barSpacing", "reminders.iconGrowth", "reminders.iconSpacing", "reminders.iconFontSize", "reminders.iconTimerSize",
  "reminders.textFontSize", "reminders.textGrowth", "reminders.textSpacing", "reminders.circleGrowth", "reminders.circleSpacing",
  "reminders.circleFontSize", "note.width", "note.height",
  "reminders.groupIconsEnabled", "reminders.groupTextEnabled", "reminders.groupBarsEnabled", "reminders.groupCirclesEnabled",
  -- a button in another window, a command, or nothing to choose
  "loot.hideVotes", "timers.useGuesses", "note.personalOnly", "modules.QoL.muted", "audio.ttsVoiceId", "core.theme",
  "core.fontShadow", "core.iconZoom",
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
    assertEqual(#P.SCHEMA, 112)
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
      local want = #P.QuerySchema({ page = page.id }) - (page.master and 1 or 0) + #(page.shows or {})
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
    row("Group and comfort tools").toggle:Fire("OnClick")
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
    _G.InCombatLockdown = function() return true end
    button:Fire("OnClick")
    local stayed = window():IsShown()
    _G.InCombatLockdown = real
    assertTrue(stayed)
    button:Fire("OnClick")
    assertFalse(window():IsShown())
    local timeline = _G.RoomFortyTimelineFrame
    if timeline then timeline:Hide() end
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
