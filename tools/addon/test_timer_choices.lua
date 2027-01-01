-- [RoomForty_Timers] The boss abilities window. Loaded by test_lua.lua after
-- test_timers.lua, which loaded the rest of the Timers files into the same mocked WoW.
-- The journal is faked here; no real boss data.

local h = ...
local test, assertEqual, assertTrue, assertFalse = h.test, h.assertEqual, h.assertTrue, h.assertFalse

return function(env)
  local RF = env.RF
  local Timers = RF.Timers
  local GLOBALS = { "EJ_GetNumTiers", "EJ_GetCurrentTier", "EJ_SelectTier", "EJ_GetInstanceByIndex",
    "EJ_GetEncounterInfoByIndex", "C_EncounterJournal", "EncounterJournal", "C_EncounterEvents", "C_Spell",
    "InCombatLockdown", "IsEncounterInProgress", "RoomFortyDB", "RoomForty_Data", "LibStub", "PlaySoundFile",
    "GameTooltip", "BigWigsLoader", "DBM" }
  local saved = {}
  for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end

  local FILES = { "Abilities", "ChoicesWindow" }
  for _, name in ipairs(FILES) do
    assert(loadfile("assets/addon/RoomForty_Timers/" .. name .. ".lua"))("RoomForty_Timers", {})
  end
  local Abilities, Window, Choices = Timers.Abilities, Timers.ChoicesWindow, Timers.Choices

  local world, calls, tipped, played

  local function count(name) calls[name] = (calls[name] or 0) + 1 end

  -- Two raids; Boss A has a section tree with a sibling, children and a loop.
  local function journalApi()
    _G.EJ_GetNumTiers = function() count("journal"); return 13 end
    _G.EJ_GetCurrentTier = function() count("journal"); return world.tier end
    _G.EJ_SelectTier = function(t) count("select"); world.tier = t end
    _G.EJ_GetInstanceByIndex = function(i, raid)
      count("journal")
      assert(raid == true)
      if world.tier ~= 13 then return nil end
      local r = world.instances[i]
      if r then return r.id, r.name end
    end
    _G.EJ_GetEncounterInfoByIndex = function(i, instanceId)
      count("journal")
      local boss = (world.bosses[instanceId] or {})[i]
      if boss then return boss.name, "", i, boss.root, "", instanceId, boss.encounterId end
    end
    _G.C_EncounterJournal = { GetSectionInfo = function(id) count("section"); return world.sections[id] end }
  end

  local function section(spellId, title, child, sibling)
    return { spellID = spellId, title = title, abilityIcon = spellId > 0 and spellId + 5 or 0,
      firstChildSectionID = child, siblingSectionID = sibling }
  end

  local function reset()
    local ui = Window.Get()
    if ui then ui.frame:Hide() end
    world = {
      tier = 4, combat = false,
      instances = { { id = 1, name = "Old Raid" }, { id = 2, name = "New Raid" } },
      bosses = {
        [1] = { { name = "Old Boss", root = 90, encounterId = 700 } },
        [2] = { { name = "Boss A", root = 1, encounterId = 800 }, { name = "Boss B", root = nil, encounterId = 801 } },
      },
      sections = {
        [1] = section(0, "Overview", nil, 2),
        [2] = section(101, "Smash", 3, 5),
        [3] = section(102, "Soak", nil, 4),
        [4] = section(103, "Sky", nil, 2), -- back to 2: a loop
        [5] = section(0, "Header", 6, nil),
        [6] = section(104, "Adds", 5, 6), -- its own sibling
        [90] = section(901, "Old Swipe"),
      },
      events = { [11] = 101, [12] = 103, [13] = 104 },
      names = { [101] = "Smash", [102] = "Soak", [103] = "Sky", [104] = "Adds", [201] = "Smash", [301] = "Log Only" },
    }
    calls, tipped, played = {}, nil, {}
    _G.RoomFortyDB, _G.RoomForty_Data, _G.EncounterJournal = nil, nil, nil
    _G.BigWigsLoader, _G.DBM, _G.IsEncounterInProgress = nil, nil, nil
    _G.InCombatLockdown = function() return world.combat end
    journalApi()
    _G.C_EncounterEvents = {
      GetEventList = function()
        count("events")
        local ids = {}
        for id in pairs(world.events) do ids[#ids + 1] = id end
        table.sort(ids)
        return ids
      end,
      GetEventInfo = function(id) return { spellID = world.events[id] } end,
      SetEventColor = function() end, GetEventColor = function() end, SetEventSound = function() end,
    }
    _G.C_Spell = {
      GetSpellName = function(id) count("spell"); return world.names[id] end,
      GetSpellTexture = function() return 4444 end,
    }
    local media = {
      Fetch = function(_, kind, name) if kind == "sound" and name == "Horn" then return "horn.ogg" end end,
      List = function(_, kind) return kind == "sound" and { "Horn", "Gone" } or {} end,
    }
    _G.LibStub = function() return media end
    _G.PlaySoundFile = function(path) played[#played + 1] = path; return true, 1 end
    _G.GameTooltip = {
      SetOwner = function() end, AddLine = function() end, Show = function() end, Hide = function() end,
      SetSpellByID = function(_, id) tipped = id end,
    }
    RF.Profile.Init()
    RF.Audio.ResetForTests()
    RF.EncounterBus.ResetForTests()
    Timers.Native.ResetForTests()
    Abilities.Reset()
    Window.Select(nil)
    calls = {}
  end

  local function data(t) _G.RoomForty_Data = t end

  local function sure(spellId) return { 10, spellId, 0, 5, 5, 1 } end

  local function names(list)
    local out = {}
    for _, a in ipairs(list) do out[#out + 1] = a.name end
    return table.concat(out, ",")
  end

  local function find(list, name)
    for _, a in ipairs(list) do
      if a.name == name then return a end
    end
    error("no ability " .. name)
  end

  local function click(button) button:Fire("OnClick") end

  local function open(encounterId)
    Window.Open(encounterId)
    local ui, state = Window.Get()
    return ui, state
  end

  local function row(name)
    local ui = Window.Get()
    for _, r in ipairs(ui.rows) do
      if r:IsShown() and r.ability.name == name then return r end
    end
    return nil
  end

  test("Choices window: nothing is read until the first open", function()
    reset()
    data({ bossTimelines = { ["800-16"] = { casts = { { 5, 101 } } } } })
    RF.FireCallback("PROFILE_CHANGED", "Default")
    RF.FireCallback("MODULE_TOGGLED", "Timers", false)
    RF.FireCallback("TIMERS_RESULT", {})
    assertEqual(next(calls), nil)
    -- Nor when the files load.
    for _, name in ipairs(FILES) do
      assert(loadfile("assets/addon/RoomForty_Timers/" .. name .. ".lua"))("RoomForty_Timers", {})
    end
    Abilities, Window = Timers.Abilities, Timers.ChoicesWindow
    assertEqual(next(calls), nil)
    open()
    assertTrue(calls.journal > 0 and calls.section > 0)
  end)

  test("Choices window: opening it again brings it to the front", function()
    reset()
    local ui = open()
    local raised = ui.frame._raised
    open()
    assertEqual(ui.frame._raised, raised + 1)
  end)

  test("Choices list: raids newest first, the player's journal tier put back", function()
    reset()
    local raids, read = Abilities.Raids()
    assertTrue(read)
    assertEqual(raids[1].name, "New Raid")
    assertEqual(raids[2].name, "Old Raid")
    assertEqual(raids[1].bosses[2].encounterId, 801)
    assertEqual(world.tier, 4)
    assertEqual(calls.select, 2)
    -- A broken journal read still puts the tier back.
    reset()
    _G.EJ_GetInstanceByIndex = function() error("no") end
    local none, ok = Abilities.Raids()
    assertFalse(ok)
    assertEqual(#none, 0)
    assertEqual(world.tier, 4)
  end)

  test("Combat N5: reading the journal leaves the player's own on the raid and boss it was on", function()
    local opened, boss
    _G.EJ_SelectInstance = function(id) opened, boss = id, nil end
    _G.EJ_SelectEncounter = function(id) boss = id end
    local function read(instanceID, encounterID)
      reset()
      local selectTier = _G.EJ_SelectTier
      _G.EJ_SelectTier = function(n)
        selectTier(n)
        opened, boss = nil, nil -- as the game does
      end
      opened, boss = instanceID, encounterID
      _G.EncounterJournal = { IsShown = function() return false end, instanceID = instanceID, encounterID = encounterID }
      assertTrue(select(2, Abilities.Raids()))
      assertEqual(world.tier, 4)
      assertEqual(opened, instanceID)
      assertEqual(boss, encounterID)
    end
    read(777, 2601)
    read(777, nil) -- a raid's page, no boss yet
    read(nil, nil) -- never opened
    _G.EncounterJournal, _G.EJ_SelectInstance, _G.EJ_SelectEncounter = nil, nil, nil
  end)

  test("Choices list: an empty Current Season falls back to the tier before it (#369 A1)", function()
    reset()
    _G.EJ_GetNumTiers = function() return 14 end
    local raids, read = Abilities.Raids()
    assertTrue(read)
    assertEqual(raids[1].name, "New Raid")
    assertEqual(world.tier, 4, "put back")
    reset()
    _G.EJ_GetNumTiers = function() return 14 end
    world.tier = 14
    assertTrue(select(2, Abilities.Raids()))
    assertEqual(world.tier, 14)
  end)

  test("Choices list: the journal is left alone while shown or in a fight", function()
    reset()
    _G.EncounterJournal = { IsShown = function() return true end }
    local _, read = Abilities.Raids()
    assertFalse(read)
    assertEqual(calls.select, nil)
    _G.EncounterJournal = nil
    world.combat = true
    _, read = Abilities.Raids()
    assertFalse(read)
    assertEqual(calls.select, nil)
    world.combat = false
    _G.IsEncounterInProgress = function() return true end
    _, read = Abilities.Raids()
    assertFalse(read)
    _G.IsEncounterInProgress = nil
    -- Not remembered as empty: the next open reads it.
    _, read = Abilities.Raids()
    assertTrue(read)
  end)

  test("Choices list: a boss with data or choices but no journal entry is still reachable", function()
    reset()
    data({ bossTimelines = { ["950-16"] = { casts = { { 5, 301 } } }, ["800-16"] = { casts = {} } },
      timerLengths = { ["951-15"] = { lengths = { sure(301) } } } })
    Choices.Set(952, 301, "bar", false)
    RF.Profile.GetDB().bossStats = { ["950-16"] = { name = "Gone Boss", kills = 1, wipes = 0 } }
    local raids = Abilities.Raids()
    local other = raids[#raids]
    assertEqual(other.name, "Other bosses")
    assertEqual(#other.bosses, 3)
    assertEqual(other.bosses[1].name, "Gone Boss")
    assertEqual(other.bosses[2].name, "Boss 951")
    assertEqual(other.bosses[3].encounterId, 952)
  end)

  test("Choices list: the journal tree is walked once through, loops and all", function()
    reset()
    local list = Abilities.For(800)
    -- Smash and Sky and Adds have timers, Soak never does.
    assertEqual(names(list), "Smash,Sky,Adds,Soak")
    assertEqual(calls.section, 6)
    assertTrue(find(list, "Smash").hasTimer)
    assertFalse(find(list, "Soak").timed)
    assertEqual(find(list, "Smash").icon, 106)
    assertEqual(#Abilities.For(801), 0)
  end)

  test("Choices list: one row per id and per name, Blizzard's id first", function()
    reset()
    data({ bossTimelines = { ["800-16"] = { abilities = { [201] = { name = "Smash" }, [301] = { name = "Log Only" } },
      casts = { { 4, 201 }, { 30, 201 } } } },
      timerLengths = { ["800-16"] = { lengths = { sure(201), sure(101) } } } })
    local list = Abilities.For(800)
    local smash = find(list, "Smash")
    assertEqual(#list, 5)
    assertEqual(smash.spellId, 101)
    assertEqual(table.concat(smash.ids, " "), "101 201")
    assertTrue(smash.seen and smash.known)
    assertTrue(find(list, "Log Only").seen)
    assertFalse(find(list, "Log Only").known)
  end)

  test("Choices list: timers first, by first cast, then the journal's order", function()
    reset()
    data({ bossTimelines = { ["800-15"] = { casts = { { 40, 101 }, { 12, 104 } } },
      ["800-16"] = { casts = { { 9, 104 }, { 2, 102 } } } } })
    local list = Abilities.For(800)
    assertEqual(names(list), "Adds,Smash,Sky,Soak")
  end)

  test("Choices list: without Blizzard's timer list nothing is called never-timed", function()
    reset()
    _G.C_EncounterEvents = nil
    Timers.Native.ResetForTests()
    local list, listed = Abilities.For(800)
    assertFalse(listed)
    for _, a in ipairs(list) do assertTrue(a.timed) end
  end)

  test("Choices set and reset: every id of the ability, and back to nothing", function()
    reset()
    data({ timerLengths = { ["800-16"] = { lengths = { sure(201) } } } })
    local ability = find(Abilities.For(800), "Smash")
    assertTrue(Abilities.Set(800, ability, "name", "Big Hit"))
    assertEqual(Choices.Get(800, 101).name, "Big Hit")
    assertEqual(Choices.Get(800, 201).name, "Big Hit")
    assertEqual(Abilities.Value(800, ability, "name"), "Big Hit")
    assertTrue(Abilities.HasChoice(800, ability))
    local ok, reason = Abilities.Set(800, ability, "soundWarn", "Raid Warning")
    assertFalse(ok)
    assertTrue(reason ~= nil)
    Abilities.Clear(800, ability)
    assertFalse(Abilities.HasChoice(800, ability))
    assertEqual(RF.Profile.GetActiveProfile().timerChoices, nil)
    -- Choices.Raw, when there, is the stored entry.
    local real = Choices.Raw
    Choices.Raw = function() return { emphasize = false } end
    assertEqual(Abilities.Value(800, ability, "emphasize"), false)
    Choices.Raw = real
  end)

  test("Choices window: rows, options and their stored values", function()
    reset()
    data({ timerLengths = { ["800-16"] = { lengths = { sure(101) } } } })
    local ui = open(800)
    assertEqual(ui.title:GetText(), "Boss A")
    assertEqual(ui.stats:GetText(), "No pulls yet.")
    assertFalse(ui.panel:IsShown())
    assertEqual(row("Soak"), nil) -- under the closed group
    click(row("Smash"))
    local panel = ui.panel
    assertTrue(panel:IsShown())
    assertEqual(panel.bar:GetValue(), true)
    assertEqual(panel.big:GetValue(), "default")

    click(panel.bar)
    assertEqual(Choices.Get(800, 101).bar, false)
    assertEqual(panel.bar:GetValue(), false)
    click(panel.message)
    assertEqual(Choices.Get(800, 101).message, false)

    -- Three-way big text: exactly what is handed to Choices.
    local real, sent = Choices.Set, {}
    Choices.Set = function(enc, id, field, value)
      sent[#sent + 1] = tostring(field) .. "=" .. tostring(value)
      return real(enc, id, field, value)
    end
    panel.big:SetValue("never")
    panel.big:SetValue("always")
    panel.big:SetValue("default")
    Choices.Set = real
    assertEqual(table.concat(sent, " "), "emphasize=false emphasize=true emphasize=nil")

    panel.color:SetValue("red")
    assertEqual(Choices.Get(800, 101).color.r, 0.97)
    assertEqual(panel.color:GetValue(), "red")
    assertTrue(row("Smash").tags:GetText():find("bar off", 1, true) ~= nil)

    local warn = panel.sounds.soundWarn
    assertEqual(#warn.drop._options, 2) -- None and the one file sound
    assertEqual(warn.drop._options[2][1], "Horn")
    warn.drop:SetValue("Horn")
    click(warn.play)
    assertEqual(played[1], "horn.ogg")
    warn.drop:SetValue("")
    assertEqual(Choices.Get(800, 101).soundWarn, nil)
    if RF.Sounds then -- saved by 0.2.10
      _G.RoomForty_SoundPack = { format = 1, voice = {}, alerts = { { "Siren", "Warning", "Alerts\\siren.ogg" } } }
      Choices.Set(800, 101, "soundWarn", "Toolkit: Siren")
      click(row("Smash"))
      click(row("Smash"))
      local shown, count = warn.drop.label:GetText(), #warn.drop._options
      _G.RoomForty_SoundPack = nil
      Choices.Set(800, 101, "soundWarn", nil)
      assertEqual(shown, "|cffe8b450Siren -Toolkit|r")
      assertEqual(count, 3, "None, ours and the file sound")
    end

    click(panel.countdown)
    assertEqual(Choices.Get(800, 101).countdown, true)
    panel.name:SetFocus()
    panel.name:SetText("  Big Hit ")
    panel.name:ClearFocus()
    assertEqual(Choices.Get(800, 101).name, "Big Hit")

    click(panel.reset)
    assertEqual(RF.Profile.GetActiveProfile().timerChoices, nil)
    assertEqual(panel.bar:GetValue(), true)
    assertEqual(panel.name:GetText(), "")

    row("Smash"):Fire("OnEnter")
    assertEqual(tipped, 101)
    click(row("Smash"))
    assertFalse(panel:IsShown())
  end)

  test("Choices window: a redraw keeps the open panel, another profile gets its own list", function()
    reset()
    data({ timerLengths = { ["800-16"] = { lengths = { sure(101) } } } })
    Choices.Set(952, 101, "bar", false)
    local ui = open(800)
    click(row("Smash"))
    local hides = 0
    ui.panel:HookScript("OnHide", function() hides = hides + 1 end)
    ui.panel.name:SetFocus()
    ui.panel.name:SetText("Half")
    RF.FireCallback("TIMERS_RESULT", {})
    assertEqual(hides, 0)
    assertEqual(ui.panel.name:GetText(), "Half")
    assertEqual(#Abilities.Raids(), 3)
    local profile = RF.Profile.GetActiveProfileName()
    assertTrue(RF.Profile.CreateProfile("Choices test", profile))
    RF.Profile.GetActiveProfile().timerChoices = nil
    RF.FireCallback("PROFILE_CHANGED", "Choices test")
    assertEqual(#Abilities.Raids(), 2)
    ui.frame:Hide()
    assertEqual(Choices.Get(800, 101).name, nil)
    RF.Profile.SelectProfile(profile)
    RF.Profile.DeleteProfile("Choices test")
  end)

  test("Choices window: a half-typed name goes to the ability it was typed for", function()
    reset()
    data({ timerLengths = { ["800-16"] = { lengths = { sure(101), sure(103) } } } })
    local ui = open(800)
    click(row("Smash"))
    ui.panel.name:SetFocus()
    ui.panel.name:SetText("First")
    click(row("Sky"))
    assertEqual(Choices.Get(800, 101).name, "First")
    assertEqual(Choices.Get(800, 103).name, nil)
    assertEqual(ui.panel.name:GetText(), "")
    ui.panel.name:SetFocus()
    ui.panel.name:SetText("Second")
    ui.frame:Hide()
    assertEqual(Choices.Get(800, 103).name, "Second")
  end)

  test("Choices window: own name and countdown wait until we know the ability", function()
    reset()
    local ui = open(800)
    click(row("Smash"))
    local panel = ui.panel
    click(panel.countdown)
    assertEqual(Choices.Get(800, 101).countdown, false)
    assertTrue(panel.reason:GetText():find("Works once we have logged this boss a few times.", 1, true) ~= nil)
    panel.name:SetText("Nope")
    panel.name:Fire("OnEditFocusLost")
    assertEqual(Choices.Get(800, 101).name, nil)
    -- An unsure row is not enough.
    data({ timerLengths = { ["800-16"] = { lengths = { { 10, 101, 0, 1, 1, 0 } } } } })
    Abilities.Reset()
    Window.Refresh()
    click(panel.countdown)
    assertEqual(Choices.Get(800, 101).countdown, false)
  end)

  test("Choices window: never-timed abilities are names only, and their old choices can go", function()
    reset()
    Choices.Set(800, 102, "bar", false)
    local ui = open(800)
    assertTrue(ui.neverButton:IsShown())
    click(ui.neverButton)
    local soak = row("Soak")
    click(soak)
    assertFalse(ui.panel:IsShown())
    click(row("Smash"))
    click(row("Soak"))
    assertTrue(ui.panel:IsShown(), "a name-only row leaves the open one alone")
    soak = row("Soak")
    assertEqual(soak.tags:GetText(), "")
    assertTrue(soak.reset:IsShown())
    click(soak.reset)
    assertEqual(RF.Profile.GetActiveProfile().timerChoices, nil)
    assertFalse(row("Soak").reset:IsShown())
  end)

  test("Choices window: resetting a boss asks once", function()
    reset()
    Choices.Set(800, 101, "bar", false)
    Choices.Set(801, 101, "bar", false)
    local ui = open(800)
    click(ui.resetBoss)
    assertEqual(Choices.Get(800, 101).bar, false)
    assertEqual(ui.resetBoss.label:GetText(), "Click again to reset all")
    Window.Select(801)
    Window.Select(800)
    click(ui.resetBoss) -- disarmed by leaving
    assertEqual(Choices.Get(800, 101).bar, false)
    click(ui.resetBoss)
    assertEqual(Choices.Get(800, 101).bar, true)
    assertEqual(Choices.Get(801, 101).bar, false)
  end)

  test("Choices window: other work in between takes the reset's second click back (#369 A2)", function()
    reset()
    Choices.Set(800, 101, "bar", false)
    local ui = open(800)
    click(ui.resetBoss)
    click(row("Smash"))
    assertEqual(ui.resetBoss.label:GetText(), "Reset this boss")
    click(ui.resetBoss)
    click(ui.panel.message)
    assertEqual(ui.resetBoss.label:GetText(), "Reset this boss")
    click(ui.resetBoss)
    assertEqual(Choices.Get(800, 101).bar, false, "asked anew each time")
    for what, act in pairs({
      never = function() click(ui.neverButton) end,
      panel = function() click(ui.panel.reset) end,
      row = function() ui.rows[1].reset:Fire("OnClick") end,
      profile = function() RF.FireCallback("PROFILE_CHANGED") end,
    }) do
      if ui.resetBoss.label:GetText() == "Reset this boss" then click(ui.resetBoss) end
      assertEqual(ui.resetBoss.label:GetText(), "Click again to reset all", what)
      act()
      assertEqual(ui.resetBoss.label:GetText(), "Reset this boss", what)
    end
    Choices.Set(800, 101, "bar", false)
    click(ui.resetBoss)
    click(ui.resetBoss)
    assertEqual(Choices.Get(800, 101).bar, true)
  end)

  test("Choices window: stats, and lines for module off, boss mods and combat", function()
    reset()
    RF.Profile.GetDB().bossStats = { ["800-15"] = { kills = 1, wipes = 3, best = 245 } }
    RF.SetModuleEnabled("Timers", false)
    local ui = open(800)
    assertEqual(ui.stats:GetText(), "Heroic: kills 1, wipes 3, best 4:05")
    assertTrue(ui.notice:GetText():find("Boss timers are off.", 1, true) ~= nil)
    assertTrue(ui.turnOn:IsShown())
    assertTrue(row("Smash") ~= nil)
    click(ui.turnOn)
    assertTrue(Timers.IsOn())
    assertFalse(ui.turnOn:IsShown())
    assertEqual(ui.notice:GetText(), "")
    world.combat = true
    _G.BigWigsLoader = { RegisterMessage = function() end }
    Window.Refresh()
    assertTrue(ui.notice:GetText():find("after the fight", 1, true) ~= nil)
    assertTrue(ui.notice:GetText():find("BigWigs or DBM", 1, true) ~= nil)
    click(row("Smash"))
    click(ui.panel.bar)
    assertEqual(Choices.Get(800, 101).bar, false)
    RF.SetModuleEnabled("Timers", false)
  end)

  test("Choices window: /tk timers bosses and the settings button open it", function()
    reset()
    SlashCmdList.ROOMFORTY("timers bosses 700")
    local ui, state = Window.Get()
    assertTrue(ui.frame:IsShown())
    assertEqual(state.boss, 700)
    ui.frame:Hide()
    local item = RF.Profile.QuerySchema({ search = "bosses and abilities" })
    local found = nil
    for _, i in ipairs(RF.Profile.QuerySchema({ page = "timers" })) do
      if i.kind == "button" then found = i end
    end
    assertTrue(found ~= nil and item ~= nil)
    RF.Settings.Open("timers")
    local settings = _G.RoomFortySettingsFrame
    local button = nil
    for _, r in ipairs(settings.rowPool) do
      if r:IsShown() and r.label:GetText() == found.label then button = r.action end
    end
    assertTrue(button ~= nil and button:IsShown(), "no button on the settings page")
    button:SetEnabledState(false)
    click(button)
    assertTrue(settings:IsShown(), "a button that is off does nothing (#369 A3)")
    button:SetEnabledState(true)
    click(button)
    assertTrue(ui.frame:IsShown())
    assertFalse(settings:IsShown())
  end)

  test("Choices window: every game API missing is still no error", function()
    reset()
    for _, name in ipairs(GLOBALS) do
      if name ~= "RoomFortyDB" then _G[name] = nil end
    end
    Timers.Native.ResetForTests()
    local ui = open()
    assertEqual(ui.title:GetText(), "No bosses yet")
    Window.Select(800)
    data({ bossTimelines = { ["800-16"] = { casts = { { 5, 101 }, "junk" }, abilities = "junk" } },
      timerLengths = { ["800-16"] = { lengths = { "junk", {} } } } })
    Abilities.Reset()
    Window.Refresh()
    local smash = row("Spell 101")
    smash:Fire("OnEnter")
    click(smash)
    click(ui.panel.bar)
    assertEqual(Choices.Get(800, 101).bar, false)
    ui.frame:Hide()
  end)

  local ui = Window.Get()
  if ui then ui.frame:Hide() end
  for _, name in ipairs(GLOBALS) do _G[name] = saved[name] end
end
