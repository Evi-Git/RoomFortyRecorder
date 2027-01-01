-- [RoomForty_Timers] Tests, loaded by test_lua.lua (which passes
-- `test` and the asserts, and calls what this returns inside its mocked WoW).
-- Blizzard's timeline is faked here; no real boss data.

local h = ...
local test, assertEqual, assertTrue, assertFalse = h.test, h.assertEqual, h.assertTrue, h.assertFalse

local FOLDER = "assets/addon/RoomForty_Timers/"
local FILES = { "Core", "Sealed", "Choices", "Saved", "Learned", "Recorder", "Engine", "Native", "Display", "Warnings", "Results", "Test" }

-- A value like the ones the game hides: every operation on it raises.
local hiddenBase = newproxy(true)
do
  local mt = getmetatable(hiddenBase)
  local function refuse() error("touched a hidden value", 2) end
  for _, op in ipairs({ "__eq", "__lt", "__le", "__concat", "__add", "__sub", "__mul", "__div", "__unm",
    "__call", "__index", "__newindex", "__tostring", "__len" }) do
    mt[op] = refuse
  end
end
local hiddenSet = setmetatable({}, { __mode = "k" })
local function hidden()
  local value = newproxy(hiddenBase)
  hiddenSet[value] = true
  return value
end
local function isHidden(value)
  return type(value) == "userdata" and hiddenSet[value] == true
end

return function(env)
  local RF = env.RF
  local world, chat, spoken, files, kits, frames, calls, cvars, lsm, saved

  local GLOBALS = { "C_EncounterTimeline", "C_EncounterEvents", "C_EncounterWarnings", "C_Spell", "EncounterTimeline",
    "C_VoiceChat", "PlaySoundFile", "PlaySound", "LibStub", "GetCVar", "SetCVar", "GetTime", "GetServerTime",
    "DEFAULT_CHAT_FRAME", "issecretvalue", "BigWigsLoader", "DBM", "CreateColor", "Enum", "IsEncounterInProgress",
    "RoomFortyDB", "RoomForty_Data", "CreateFrame", "InCombatLockdown" }
  saved = {}
  for _, name in ipairs(GLOBALS) do saved[name] = _G[name] end

  local create = _G.CreateFrame
  _G.issecretvalue = isHidden
  _G.GetTime = function() return world.now end
  _G.GetServerTime = function() return 1800000000 + math.floor(world.now) end
  _G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) chat[#chat + 1] = m end }

  frames = {}
  _G.CreateFrame = function(...)
    local f = create(...)
    frames[#frames + 1] = f
    return f
  end
  for _, name in ipairs(FILES) do
    local chunk = assert(loadfile(FOLDER .. name .. ".lua"))
    chunk("RoomForty_Timers", {})
  end
  local Timers = RF.Timers
  local Engine, Choices, Saved, Sealed = Timers.Engine, Timers.Choices, Timers.Saved, Timers.Sealed

  local function count(name) calls[name] = (calls[name] or 0) + 1 end

  local function left(e)
    if e.state == 1 then return e.left end
    return math.max(0, e.endsAt - world.now)
  end

  local function timelineApi()
    return {
      GetEventState = function(id) count("timeline"); local e = world.events[id]; return e and e.state end,
      GetEventTimeRemaining = function(id) count("timeline"); local e = world.events[id]; if e then return left(e) end end,
      IsEventBlocked = function(id) count("timeline"); local e = world.events[id]; return e and e.blocked == true end,
      GetEventList = function()
        count("timeline")
        local ids = {}
        for id in pairs(world.events) do ids[#ids + 1] = id end
        table.sort(ids)
        return ids
      end,
      GetEventInfo = function(id) count("timeline"); return world.events[id].info end,
      GetEventCountBySource = function(source)
        count("timeline")
        local n = 0
        for _, e in pairs(world.events) do if e.info.source == source then n = n + 1 end end
        return n
      end,
      GetEventTimer = function(id) count("timeline"); return world.events[id].timer end,
      GetEventColor = function(id, trigger) count("timeline"); return world.events[id].colors[trigger] end,
      IsFeatureAvailable = function() return true end,
      IsFeatureEnabled = function() return false end,
      AddEditModeEvents = function() count("editAdd"); return 20 end,
      CancelEditModeEvents = function() count("editCancel") end,
    }
  end

  local function eventsApi()
    local api = {}
    api.GetEventList = function() count("events"); return world.encounterEvents.ids end
    api.GetEventInfo = function(id) count("events"); return world.encounterEvents.info[id] end
    api.GetEventColor = function(id, trigger) count("events"); return world.colors[id * 4 + trigger] end
    api.SetEventColor = function(id, trigger, color) count("setColor"); world.colors[id * 4 + trigger] = color end
    api.SetEventSound = function(id, trigger, sound) count("setSound"); world.sounds[id * 4 + trigger] = sound end
    return api
  end

  local function warningsApi()
    return {
      GetPlayCustomSoundsWhenHidden = function() return world.customWhenHidden end,
      SetPlayCustomSoundsWhenHidden = function(v) count("warnings"); world.customWhenHidden = v end,
      GetWarningsShown = function() return world.warningsShown end,
      SetWarningsShown = function(v) count("warnings"); world.warningsShown = v end,
      PlaySound = function(severity) count("warningSound"); world.lastSeverity = severity end,
    }
  end

  local function view()
    local v = { alpha = 1 }
    function v:GetAlpha() return self.alpha end
    function v:SetAlpha(a) self.alpha = a end
    return v
  end

  local function fire(event, ...)
    for i = 1, #frames do
      local f = frames[i]
      if f._events and f._events[event] then f:Fire("OnEvent", event, ...) end
    end
  end

  local function listening()
    local n = 0
    for i = 1, #frames do
      for _ in pairs(frames[i]._events or {}) do n = n + 1 end
    end
    return n
  end

  local function ticking()
    local n = 0
    for i = 1, #frames do
      if frames[i]._scripts.OnUpdate and frames[i]:IsShown() then n = n + 1 end
    end
    return n
  end

  local function advance(seconds)
    for _ = 1, math.floor(seconds / 0.05 + 0.5) do
      world.now = world.now + 0.05
      for i = 1, #frames do
        local f = frames[i]
        if f._scripts.OnUpdate and f:IsShown() then f:Fire("OnUpdate", 0.05) end
      end
    end
  end

  -- Everything back to a fresh login with the module off.
  local function reset()
    if Timers.Test.IsRunning() then Timers.Test.Stop() end
    Engine.ResetForTests()
    Timers.Native.ResetForTests()
    Timers.Display.ResetForTests()
    Timers.Warnings.Clear()
    RF.EncounterBus.ResetForTests()
    world = {
      now = 1000, events = {}, colors = {}, sounds = {}, customWhenHidden = false, warningsShown = true,
      encounterEvents = { ids = {}, info = {} },
    }
    chat, spoken, files, kits, calls, lsm = {}, {}, {}, {}, {}, {}
    cvars = {}
    _G.RoomFortyDB, _G.RoomForty_Data = nil, nil
    _G.BigWigsLoader, _G.DBM, _G.IsEncounterInProgress = nil, nil, nil
    _G.Enum = { StatusBarInterpolation = { Immediate = 0 }, StatusBarTimerDirection = { RemainingTime = 1 } }
    _G.InCombatLockdown = function() return false end
    _G.C_EncounterTimeline, _G.C_EncounterEvents, _G.C_EncounterWarnings = timelineApi(), eventsApi(), warningsApi()
    _G.C_Spell = { GetSpellName = function(id) return world.spellNames and world.spellNames[id] end }
    _G.EncounterTimeline = { TrackView = view(), TimerView = view() }
    _G.C_VoiceChat = { SpeakText = function(_, text) spoken[#spoken + 1] = text end, StopSpeakingText = function() end }
    _G.PlaySoundFile = function(path) files[#files + 1] = path; return true, 1 end
    _G.PlaySound = function(id) kits[#kits + 1] = id; return true, 1 end
    -- One table: building it on each call would count against the tick's garbage.
    local media = { Fetch = function(_, kind, name) if kind == "sound" then return lsm[name] end end }
    _G.LibStub = function() return media end
    _G.GetCVar = function(name) return cvars[name] end
    _G.SetCVar = function(name, value) count("setCvar"); cvars[name] = value end
    RF.Profile.Init()
    RF.Audio.ResetForTests()
    -- Collecting listens while off (test_timer_log.lua); here off means silent.
    RF.Profile.SetOverride("timers.collect", false)
    Timers.Recorder.ResetForTests()
    Timers.Refresh()
    calls = {}
  end

  local function on()
    RF.SetModuleEnabled("Timers", true)
  end

  local function set(key, value)
    RF.Profile.SetOverride(key, value)
  end

  local function said(text)
    local n = 0
    for i = 1, #chat do
      if string.find(chat[i], text, 1, true) then n = n + 1 end
    end
    return n
  end

  local function noFailures()
    assertEqual(said("failed"), 0, table.concat(chat, "\n"))
  end

  local heard -- TIMERS_* callbacks, in order
  local owner = {}
  for _, name in ipairs({ "STARTED", "UPDATED", "SOON", "ENDED", "WARNING", "RESULT" }) do
    RF.RegisterCallback("TIMERS_" .. name, owner, function(_, rec, reason)
      heard[#heard + 1] = { name = name, rec = rec, key = rec.key, reason = reason }
    end)
  end
  local function seen(name, key, reason)
    local n = 0
    for _, e in ipairs(heard) do
      if e.name == name and (key == nil or e.key == key) and (reason == nil or e.reason == reason) then n = n + 1 end
    end
    return n
  end

  local function fresh()
    reset()
    heard = {}
  end

  -- A timer as Blizzard would add it.
  local function addTimer(id, duration, extra)
    extra = extra or {}
    local info = { id = id, source = extra.source or 0, duration = duration, maxQueueDuration = 6 }
    for k, v in pairs(extra.info or {}) do info[k] = v end
    world.events[id] = { info = info, state = 0, endsAt = world.now + duration, colors = {} }
    fire("ENCOUNTER_TIMELINE_EVENT_ADDED", info)
    return world.events[id]
  end

  local function state(id, value)
    local e = world.events[id]
    e.left = left(e)
    if value == 0 and e.state == 1 then e.endsAt = world.now + e.left end
    e.state = value
    fire("ENCOUNTER_TIMELINE_EVENT_STATE_CHANGED", id)
  end

  local function startBoss()
    RF.EncounterBus.StartEncounter(3420, "Test Boss", 16, 20)
  end

  local function endBoss(success, health)
    RF.EncounterBus.EndEncounter(3420, "Test Boss", 16, 20, success or 0, health)
  end

  local function timeline(casts, abilities, phases)
    _G.RoomForty_Data = { bossTimelines = { ["3420-16"] = {
      casts = casts, abilities = abilities or {}, phases = phases or { { n = 1, t = 0, label = "P1" } },
    } } }
  end

  local NAMES = { [1001] = { name = "Soak" }, [1002] = { name = "Spread" }, [1003] = { name = "Adds" }, [1004] = { name = "Rage" } }

  local function lfrTimeline()
    timeline({ { 6.25, 1001 }, { 36.25, 1002 }, { 48.75, 1003 }, { 65.01, 1001 }, { 94.98, 1002 }, { 107.49, 1003 },
      { 125, 1004 } }, NAMES)
  end

  local function widget()
    local w = { got = {} }
    for _, m in ipairs({ "SetText", "SetFormattedText", "SetTexture", "SetStatusBarColor", "SetAlpha",
      "SetTimerDuration", "SetMinMaxValues", "SetValue" }) do
      w[m] = function(self, ...) self.got[m] = { ... } end
    end
    return w
  end

  -- ---- 1-3: hidden values ----

  test("Timers 1: hidden values reach widgets untouched, and a widget that refuses gets the fallback", function()
    fresh()
    local name, icon, duration = hidden(), hidden(), hidden()
    local r, g, b, a = hidden(), hidden(), hidden(), hidden()
    local color = { a = a, GetRGB = function() return r, g, b end }
    local e = { info = { spellName = name, iconFileID = icon }, state = 0, endsAt = world.now + 10, timer = duration,
      colors = { [1] = color, [2] = color } }
    world.events[5] = e
    local rec = { id = 5, sealed = e.info, duration = 10, remaining = 10 }
    local w = widget()
    Sealed.PutName(w, rec)
    assertTrue(rawequal(w.got.SetText[1], name))
    Sealed.PutIcon(w, rec)
    assertTrue(rawequal(w.got.SetTexture[1], icon))
    Sealed.PutBar(w, rec)
    assertTrue(rawequal(w.got.SetTimerDuration[1], duration))
    assertEqual(w.got.SetValue, nil)
    Sealed.PutColor(w, rec)
    assertTrue(rawequal(w.got.SetStatusBarColor[1], r) and rawequal(w.got.SetStatusBarColor[3], b))
    for _, which in ipairs({ "bar", "big" }) do
      w.got.SetAlpha = nil
      Sealed.PutShown(w, rec, which)
      assertTrue(rawequal(w.got.SetAlpha[1], a), which)
    end
    local text, caster, target = hidden(), hidden(), hidden()
    Sealed.PutWarning(w, { sealed = { text = text, casterName = caster, targetName = target } })
    local got = w.got.SetFormattedText
    assertTrue(rawequal(got[1], text) and rawequal(got[2], caster) and rawequal(got[3], target))

    local stubborn = widget()
    for _, m in ipairs({ "SetText", "SetTexture", "SetStatusBarColor", "SetAlpha" }) do
      stubborn[m] = function(self, value) assert(not isHidden(value), "no"); self.got[m] = { value } end
    end
    stubborn.SetFormattedText = function() error("no") end
    stubborn.SetTimerDuration = function() error("no") end
    Sealed.PutName(stubborn, rec)
    assertEqual(stubborn.got.SetText[1], "Boss ability")
    Sealed.PutIcon(stubborn, rec)
    assertEqual(stubborn.got.SetTexture[1], "Interface\\Icons\\INV_Misc_QuestionMark")
    Sealed.PutBar(stubborn, rec)
    assertEqual(stubborn.got.SetValue[1], 10)
    Sealed.PutColor(stubborn, rec)
    assertEqual(stubborn.got.SetStatusBarColor[1], RF.Theme.GetColor("accentCyan")[1])
    Sealed.PutShown(stubborn, rec, "bar")
    assertEqual(stubborn.got.SetAlpha[1], 1)
    Sealed.PutWarning(stubborn, { sealed = { text = text } })
    assertEqual(stubborn.got.SetText[1], "Boss warning")

    -- Nothing there at all, and our own records.
    Sealed.PutName(w, { id = 5, sealed = {} })
    assertEqual(w.got.SetText[1], "Boss ability")
    Sealed.PutName(w, { label = "Pull" })
    assertEqual(w.got.SetText[1], "Pull")
  end)

  test("Timers 1: from 12.2 the icon comes from the hidden spell, else from the timeline", function()
    fresh()
    local spell, icon, marked = hidden(), hidden(), hidden()
    local realSpell, realCaps, asked = _G.C_Spell, Enum.SecretCapability, nil
    _G.C_Spell = { GetSpellTexture = function(id) asked = id; return marked end }
    -- As 12.2 does it: a hidden icon without the game's mark is refused.
    local strict = widget()
    strict.SetTexture = function(self, value) assert(not rawequal(value, icon), "no"); self.got.SetTexture = { value } end
    local rec = { id = 5, sealed = { iconFileID = icon, spellID = spell } }

    Enum.SecretCapability = { Asset = 64 }
    Sealed.PutIcon(strict, rec)
    assertTrue(rawequal(asked, spell) and rawequal(strict.got.SetTexture[1], marked))
    _G.C_Spell.GetSpellTexture = function() end
    Sealed.PutIcon(strict, rec)
    assertEqual(strict.got.SetTexture[1], "Interface\\Icons\\INV_Misc_QuestionMark")
    local own = widget()
    Sealed.PutIcon(own, { icon = 1234 })
    assertEqual(own.got.SetTexture[1], 1234, "a timer of our own keeps its icon")

    Enum.SecretCapability, asked = nil, nil
    _G.C_Spell.GetSpellTexture = function(id) asked = id; return marked end
    local today = widget()
    Sealed.PutIcon(today, rec)
    assertTrue(rawequal(today.got.SetTexture[1], icon) and asked == nil, "12.1.7 as before")
    _G.C_Spell, Enum.SecretCapability = realSpell, realCaps
  end)

  test("Timers 2: only Sealed.lua names the fields the game hides", function()
    local words = { "spellID", "spellName", "iconFileID", "icons", "isApproximate", "casterName", "targetName",
      "casterGUID", "targetGUID", "tooltipSpellID", "isDeadly", "severity" }
    for _, name in ipairs(FILES) do
      if name ~= "Sealed" then
        local fh = assert(io.open(FOLDER .. name .. ".lua", "r"))
        local code = fh:read("*a"):gsub("%-%-[^\n]*", "")
        fh:close()
        -- A warning's severity is plain, and the record Sealed made carries it.
        code = code:gsub("warning%.severity", "")
        for _, word in ipairs(words) do
          assertFalse(code:find("%f[%w_]" .. word .. "%f[^%w_]"), name .. ".lua names " .. word)
        end
        for _, pattern in ipairs({ "sealed%.", "sealed%[", "info%.color", "info%.text" }) do
          assertFalse(code:find(pattern), name .. ".lua opens " .. pattern)
        end
      end
    end
  end)

  local function findHidden(value, path, done)
    if isHidden(value) then return path end
    if type(value) ~= "table" or done[value] then return nil end
    done[value] = true
    for k, v in pairs(value) do
      if isHidden(k) then return path .. " (key)" end
      local found = findHidden(v, path .. "." .. tostring(k), done)
      if found then return found end
    end
    return nil
  end

  test("Timers 3: a whole hidden fight runs clean and saves and prints nothing hidden", function()
    fresh()
    on()
    set("timers.useGuesses", true)
    set("timers.hideBlizzard", true)
    Choices.Set(3420, 1001, "countdown", true)
    timeline({ { 10, 1001 } }, NAMES)
    local function info()
      return { spellID = hidden(), spellName = hidden(), iconFileID = hidden(), icons = hidden(),
        severity = hidden(), isApproximate = hidden() }
    end
    addTimer(1, 10, { info = info() })
    startBoss()
    addTimer(2, 30, { info = info() })
    advance(1)
    state(1, 1)
    advance(1)
    state(1, 0)
    world.events[2].blocked = true
    fire("ENCOUNTER_TIMELINE_EVENT_BLOCK_STATE_CHANGED", 2)
    fire("ENCOUNTER_TIMELINE_EVENT_COLOR_CHANGED", 2)
    fire("ENCOUNTER_WARNING", { duration = 3, severity = 1, shouldPlaySound = true, shouldShowWarning = false,
      text = hidden(), casterName = hidden(), targetName = hidden(), casterGUID = hidden(), targetGUID = hidden(),
      iconFileID = hidden(), tooltipSpellID = hidden(), isDeadly = hidden(), color = hidden() })
    local w = widget()
    for _, rec in ipairs(Engine.List()) do
      Sealed.PutName(w, rec)
      Sealed.PutIcon(w, rec)
    end
    advance(40)
    state(1, 2)
    fire("ENCOUNTER_TIMELINE_EVENT_REMOVED", 2)
    advance(1)
    endBoss(1)
    SlashCmdList.ROOMFORTY("timers check")
    SlashCmdList.ROOMFORTY("timers check guesses")
    noFailures()
    assertEqual(seen("WARNING"), 1)
    assertEqual(findHidden(_G.RoomFortyDB, "RoomFortyDB", {}), nil)
    assertEqual(findHidden(chat, "chat", {}), nil)
    assertEqual(said("userdata"), 0)
  end)

  -- ---- 4-5: on and off ----

  test("Timers 4: off means off, and on twice changes nothing", function()
    fresh()
    assertFalse(Timers.IsOn(), "off by default")
    Timers.OnEnable()
    Timers.Refresh()
    startBoss()
    RF.EncounterBus.StartPull(10)
    fire("ENCOUNTER_TIMELINE_EVENT_ADDED", { id = 1, source = 0, duration = 5 })
    endBoss(1)
    assertEqual(listening(), 0)
    assertEqual(ticking(), 0)
    assertEqual(next(calls), nil, "no Blizzard call")
    assertEqual(#Engine.List(), 0)
    assertEqual(_G.RoomFortyDB.bossStats, nil)

    on()
    local events = listening()
    assertTrue(events >= 6)
    on()
    Timers.Refresh()
    assertEqual(listening(), events)
    RF.SetModuleEnabled("Timers", false)
    RF.SetModuleEnabled("Timers", false)
    assertEqual(listening(), 0)
    on()
    assertEqual(listening(), events)
    addTimer(1, 20)
    assertEqual(seen("STARTED", 1), 1)
    RF.SetModuleEnabled("Timers", false)
    assertEqual(#Engine.List(), 0)
    assertEqual(seen("ENDED", 1, "cleared"), 1)
    advance(0.1)
    assertEqual(ticking(), 0)
  end)

  test("Timers 5: a profile switch turns it on and off", function()
    fresh()
    RF.Profile.CreateProfile("Raid", "Default")
    set("modules.Timers.enabled", true)
    Timers.Refresh()
    assertTrue(listening() > 0)
    addTimer(1, 20)
    RF.Profile.SelectProfile("Default")
    assertEqual(listening(), 0)
    assertEqual(#Engine.List(), 0)
    RF.Profile.SelectProfile("Raid")
    assertTrue(listening() > 0)
    assertEqual(#Engine.List(), 1, "picked up again")
  end)

  -- ---- 6-10: the timeline ----

  test("Timers 6: timers that arrive before ENCOUNTER_START are kept, once", function()
    fresh()
    on()
    addTimer(1, 6.25)
    addTimer(2, 36.25)
    startBoss()
    advance(0.1)
    assertEqual(#Engine.List(), 2)
    assertEqual(seen("STARTED"), 2)
    assertEqual(seen("ENDED"), 0)
    assertEqual(Engine.LastPull().seen, 2)
  end)

  test("Timers 7: our LFR kill replayed", function()
    fresh()
    on()
    lfrTimeline()
    for id, duration in ipairs({ 125, 6.25, 48.75, 36.25 }) do addTimer(id, duration) end
    startBoss()
    advance(0.1)
    assertEqual(Engine.Get(1).guess, 1004)
    assertEqual(Engine.Get(2).guess, 1001)
    assertEqual(Engine.List()[1].key, 2, "soonest first")
    advance(6.15)
    addTimer(5, 58.75)
    advance(0.75)
    state(2, 2)
    advance(29.2)
    addTimer(6, 58.75)
    advance(0.95)
    state(4, 2)
    advance(11.55)
    addTimer(7, 58.75)
    advance(0.4)
    assertEqual(Engine.Get(3).state, "queued")
    assertEqual(seen("ENDED", 3), 0, "queued is not ended")
    advance(0.35)
    state(3, 2)
    advance(0.1)
    assertEqual(seen("ENDED", 3, "cast"), 1)
    assertEqual(Engine.Get(5).guess, 1001)
    assertEqual(Engine.Get(6).guess, 1002)
    assertEqual(Engine.Get(7).guess, 1003)
    advance(10)
    assertEqual(#Engine.List(), 4)
    -- Blizzard closes everything in the same instant as the fight.
    state(1, 2)
    state(5, 2)
    state(6, 3)
    state(7, 2)
    endBoss(1)
    advance(0.2)
    assertEqual(#Engine.List(), 0)
    assertEqual(seen("ENDED", nil, "cast"), 3)
    assertEqual(seen("ENDED", nil, "cleared"), 4)
    assertEqual(seen("STARTED"), 7)
    local pull = Engine.LastPull()
    assertEqual(pull.seen, 7)
    assertEqual(pull.finished, 3)
    assertEqual(pull.guessed, 7)
    assertEqual(pull.unguessed, 0)
    assertTrue(pull.lateMax > 0.5 and pull.lateMax < 1, tostring(pull.lateMax))
    noFailures()
  end)

  test("Timers 8: pause, resume, cancel and removed", function()
    fresh()
    on()
    startBoss()
    addTimer(1, 20)
    addTimer(2, 30)
    addTimer(3, 40)
    advance(5)
    state(1, 1)
    assertEqual(Engine.Get(1).state, "paused")
    local frozen = Engine.Get(1).remaining
    advance(4)
    assertEqual(Engine.Get(1).remaining, frozen)
    assertTrue(math.abs(Engine.Get(1).endsAt - world.now - frozen) < 0.001, "endsAt follows")
    state(1, 0)
    assertEqual(Engine.Get(1).state, "active")
    advance(1)
    assertTrue(Engine.Get(1).remaining < frozen - 0.9)
    state(2, 3)
    fire("ENCOUNTER_TIMELINE_EVENT_REMOVED", 2)
    world.events[3] = nil
    fire("ENCOUNTER_TIMELINE_EVENT_REMOVED", 3)
    advance(0.1)
    assertEqual(seen("ENDED", 2), 1)
    assertEqual(seen("ENDED", 2, "canceled"), 1)
    assertEqual(seen("ENDED", 3, "canceled"), 1)
    assertEqual(seen("UPDATED", 1), 2)
  end)

  test("Timers 9: a reload in a fight finds the running timers once", function()
    fresh()
    set("modules.Timers.enabled", true)
    for id, duration in ipairs({ 20, 30 }) do
      world.events[id] = { info = { id = id, source = 0, duration = 60 }, state = id == 2 and 1 or 0,
        endsAt = world.now + duration, left = duration, colors = {} }
    end
    world.events[3] = { info = { id = 3, source = 0, duration = 9 }, state = 2, endsAt = world.now, colors = {} }
    timeline({ { 60, 1001 } }, NAMES)
    Timers.Refresh()
    startBoss()
    RF.FireCallback("ENCOUNTER_RECOVERED", RF.EncounterBus.GetState())
    Timers.Refresh()
    advance(5)
    assertEqual(#Engine.List(), 2)
    assertEqual(seen("STARTED"), 2)
    assertEqual(Engine.Get(2).state, "paused")
    assertEqual(Engine.Get(1).guess, nil, "a half-run timer's duration says nothing")
    fire("ENCOUNTER_TIMELINE_EVENT_ADDED", world.events[1].info)
    assertEqual(seen("STARTED"), 2)
  end)

  test("Timers 10: other addons' timers are ignored; Edit Mode's only in the Blizzard test", function()
    fresh()
    on()
    addTimer(1, 20, { source = 1 })
    addTimer(2, 20, { source = 2 })
    Engine.Resync()
    assertEqual(#Engine.List(), 0)
    world.events = {}
    SlashCmdList.ROOMFORTY("timers test blizzard")
    assertEqual(calls.editAdd, 1)
    addTimer(3, 8, { source = 2 })
    addTimer(4, 8, { source = 1 })
    assertEqual(#Engine.List(), 1)
    assertEqual(Engine.Get(3).kind, "test")
    advance(20.2)
    assertEqual(calls.editCancel, 1)
    assertEqual(#Engine.List(), 0)
    addTimer(5, 8, { source = 2 })
    assertEqual(#Engine.List(), 0)

    -- It listens while switched off, and stops again.
    fresh()
    SlashCmdList.ROOMFORTY("timers test blizzard")
    addTimer(6, 8, { source = 2 })
    addTimer(7, 8)
    assertEqual(#Engine.List(), 1, "a boss timer stays none of ours while off")
    SlashCmdList.ROOMFORTY("timers test cancel")
    assertEqual(listening(), 0)
    assertEqual(#Engine.List(), 0)
  end)

  -- ---- 11-14: saved times ----

  test("Timers 11: estimates only when Blizzard sends nothing", function()
    fresh()
    on()
    Choices.Set(3420, 1001, "soundSoon", "Horn")
    lsm.Horn = "horn.ogg"
    set("audio.countdownFrom", 5)
    lfrTimeline()
    startBoss()
    addTimer(1, 30)
    advance(4)
    assertEqual(#Engine.List(), 1, "one timer came: no estimates")
    endBoss(0)

    fresh()
    on()
    lsm.Horn = "horn.ogg"
    lfrTimeline()
    set("timers.useGuesses", true)
    Choices.Set(3420, 1001, "countdown", true)
    Choices.Set(3420, 1001, "soundSoon", "Horn")
    Choices.Set(3420, 1001, "soundCast", "Horn")
    startBoss()
    advance(2.9)
    assertEqual(#Engine.List(), 0)
    advance(0.2)
    assertEqual(#Engine.List(), 4)
    local soak = Engine.Get("est:1001")
    assertEqual(soak.kind, "estimate")
    assertEqual(soak.label, "Soak")
    assertTrue(math.abs(soak.remaining - 3.15) < 0.2, tostring(soak.remaining))
    advance(5)
    assertTrue(math.abs(Engine.Get("est:1001").remaining - 56.9) < 0.3, "renewed for the next cast")
    assertEqual(#spoken + #files, 0, "estimates are silent")
    addTimer(1, 30)
    assertEqual(#Engine.List(), 1)
    advance(60)
    assertEqual(#Engine.List(), 1, "gone for the whole pull")

    -- A timer that came and went before the 3 s still counts as Blizzard sending.
    fresh()
    on()
    lfrTimeline()
    startBoss()
    addTimer(1, 1)
    advance(1.1)
    state(1, 2)
    world.events[1] = nil
    advance(3)
    assertEqual(#Engine.List(), 0)

    fresh()
    on()
    startBoss()
    advance(4)
    assertEqual(#Engine.List(), 0, "no saved data")
    fresh()
    on()
    lfrTimeline()
    set("timers.estimates", false)
    startBoss()
    advance(4)
    assertEqual(#Engine.List(), 0)
  end)

  test("Timers 12: estimates follow the phase", function()
    local function twoPhases()
      timeline({ { 30, 1001 }, { 130, 1002 }, { 150, 1001 } }, NAMES,
        { { n = 1, t = 0 }, { n = 2, t = 100 } })
    end
    fresh()
    on()
    twoPhases()
    startBoss()
    advance(3.2)
    assertEqual(#Engine.List(), 2)
    assertTrue(math.abs(Engine.Get("est:1002").endsAt - 1130) < 0.01, "no boss mod: the saved time")
    advance(116.8)
    RF.EncounterBus.SetPhase(2, "timeline")
    assertTrue(math.abs(Engine.Get("est:1002").endsAt - 1150) < 0.01, "moved 20 s")
    assertTrue(math.abs(Engine.Get("est:1001").endsAt - 1170) < 0.01)

    fresh()
    on()
    twoPhases()
    startBoss()
    RF.EncounterBus.SetPhase(1, "bigwigs")
    advance(3.2)
    assertEqual(#Engine.List(), 1)
    assertEqual(Engine.Get("est:1002"), nil, "a phase not begun has no time")
    advance(116.8)
    RF.EncounterBus.SetPhase(2, "bigwigs")
    assertTrue(math.abs(Engine.Get("est:1002").endsAt - 1150) < 0.01)
  end)

  test("Combat N2: the tick rests once every estimate is past, and the next phase wakes it", function()
    fresh()
    on()
    timeline({ { 10, 1001 }, { 130, 1002 } }, NAMES, { { n = 1, t = 0 }, { n = 2, t = 100 } })
    startBoss()
    RF.EncounterBus.SetPhase(1, "bigwigs")
    advance(5)
    assertEqual(#Engine.List(), 1)
    assertTrue(ticking() > 0)
    advance(10)
    assertEqual(#Engine.List(), 0)
    assertEqual(ticking(), 0, "nothing left to count down in this phase")
    RF.EncounterBus.SetPhase(2, "bigwigs")
    assertEqual(#Engine.List(), 1)
    assertTrue(ticking() > 0)
    advance(40)
    assertEqual(ticking(), 0)
    endBoss(0)
  end)

  test("Timers 13: guesses are all or nothing", function()
    local index = Saved.Index({ casts = { { 10, 1001 }, { 20, 1002 }, { 40, 1001 }, { 42, 1002 } } })
    local ids = Saved.Guess(index, 0, 0, { 10.5, 20 })
    assertEqual(ids[1], 1001)
    assertEqual(ids[2], 1002)
    assertEqual(Saved.Guess(index, 0, 0, { 10, 60 }), nil, "one stranger")
    assertEqual(Saved.Guess(index, 0, 0, { 40 }), nil, "two abilities close together")
    assertEqual(Saved.Guess(index, 0, 0, { 15, 25 }), nil, "drifted 5 s")
    assertEqual(Saved.Guess(index, 0, 0, { 10, 10.2 }), nil, "one cast, two timers")
    assertEqual(Saved.Guess(index, 0, 4, { 6 })[1], 1001, "added into the phase")

    fresh()
    on()
    timeline({ { 10, 1001 }, { 20, 1002 }, { 30, 1001 }, { 110, 1002 } }, NAMES,
      { { n = 1, t = 0 }, { n = 2, t = 100 } })
    startBoss()
    addTimer(1, 10)
    addTimer(2, 55)
    advance(0.1)
    assertEqual(Engine.Get(1).guess, nil)
    advance(9.9)
    addTimer(3, 20)
    advance(0.1)
    assertEqual(Engine.Get(3).guess, nil, "stays stopped")
    RF.EncounterBus.SetPhase(2, "bigwigs")
    addTimer(4, 10)
    advance(0.1)
    assertEqual(Engine.Get(4).guess, 1002, "resumes next phase")
    assertEqual(Engine.Get(4).ability, nil, "useGuesses is off")
    assertEqual(Engine.Get(4).label, nil)
    set("timers.useGuesses", true)
    assertEqual(Engine.Get(4).ability, 1002)
    assertEqual(Engine.Get(4).label, "Spread")
    Choices.Set(3420, 1002, "name", "Move out")
    assertEqual(Engine.Get(4).label, "Move out")
    set("timers.useGuesses", false)
    assertEqual(Engine.Get(4).ability, nil)
  end)

  test("Timers 14: a cast start and its success are one cast", function()
    local index = Saved.Index({ casts = { { 13, 1001 }, { 10, 1001, 1 }, { 30, 1001 }, { 50, 1002, 1 }, { 70, 1002 } },
      abilities = { ["1001"] = { name = "Soak" } } })
    assertEqual(#index.byId[1001].casts, 2)
    assertEqual(index.byId[1001].casts[1].t, 10)
    assertEqual(index.byId[1001].name, "Soak")
    assertEqual(#index.byId[1002].casts, 2, "a success 20 s later is its own")
    assertEqual(Saved.Index(nil), nil)
    assertEqual(Saved.Index({ casts = {} }), nil)
    assertEqual(Saved.Index({ casts = { "x", { 1 } } }), nil)
  end)

  -- ---- 15-18: countdowns and the pull ----

  local function words()
    return table.concat(spoken, " ")
  end

  test("Timers 15: the countdown says each number once, for the soonest only", function()
    fresh()
    on()
    set("timers.useGuesses", true)
    timeline({ { 8, 1001 }, { 12, 1002 } }, NAMES)
    Choices.Set(3420, 1001, "countdown", true)
    Choices.Set(3420, 1002, "countdown", true)
    startBoss()
    addTimer(1, 8)
    addTimer(2, 12)
    advance(4)
    state(1, 1)
    assertEqual(words(), "5 4")
    advance(0.9)
    assertEqual(words(), "5 4", "quiet while paused")
    state(1, 0)
    advance(9)
    -- The second timer joins at 3: its earlier numbers passed while the first was the soonest.
    assertEqual(words(), "5 4 3 2 1 3 2 1")

    fresh()
    on()
    lfrTimeline()
    Choices.Set(3420, 1001, "countdown", true)
    startBoss()
    advance(8)
    assertEqual(#spoken, 0, "estimates never count")

    for _, mute in ipairs({ "modules.Timers.muted", "audio.countdownEnabled" }) do
      fresh()
      on()
      set("timers.useGuesses", true)
      set(mute, mute == "modules.Timers.muted")
      timeline({ { 8, 1001 } }, NAMES)
      Choices.Set(3420, 1001, "countdown", true)
      startBoss()
      addTimer(1, 8)
      advance(9)
      assertEqual(#spoken, 0, mute)
    end
  end)

  test("Timers 15b (6.8): the sound at 0 ends a countdown; a picked voice clip waits its turn", function()
    fresh()
    on()
    _G.RoomForty_SoundPack = { format = 1,
      voice = { { "Rally", 0.5, "Voice\\Rally.ogg", "rally" } },
      alerts = { { "Target (low)", "On you", "Alerts\\target-low.ogg" } } }
    local real, played = _G.PlaySoundFile, {}
    _G.PlaySoundFile = function(path) played[#played + 1] = string.match(path, "([^\\]+)%.ogg$"); return true, #played end
    timeline({ { 8, 1001 }, { 20, 1002 } }, NAMES)
    set("timers.useGuesses", true)
    Choices.Set(3420, 1001, "countdown", true)
    Choices.Set(3420, 1002, "soundSoon", "Rally -Toolkit voice")
    startBoss()
    addTimer(1, 8)
    advance(9)
    assertEqual(words(), "5 4 3 2 1", "spoken: this pack has no numbers")
    assertEqual(table.concat(played, " "), "target-low")

    local speak, queued = RF.Audio.Speak, {}
    RF.Audio.Speak = function(text, opts) queued[#queued + 1] = text .. "/" .. opts.module .. "/" .. opts.clip.text end
    addTimer(2, 11)
    advance(7)
    RF.Audio.Speak = speak
    assertEqual(table.concat(queued, " "), "Rally/Timers/Rally", "through the queue callouts wait in")
    assertEqual(table.concat(played, " "), "target-low", "and not past it")

    fresh()
    _G.PlaySoundFile = function(path) played[#played + 1] = string.match(path, "([^\\]+)%.ogg$"); return true, #played end
    on()
    set("timers.useGuesses", true)
    timeline({ { 8, 1001 } }, NAMES)
    Choices.Set(3420, 1001, "countdown", true)
    startBoss()
    addTimer(1, 8)
    advance(7.6)
    world.now = world.now + 1.2 -- the game froze
    advance(1)
    assertEqual(words(), "5 4 3 2 1")
    assertEqual(table.concat(played, " "), "target-low", "no late one")
    _G.PlaySoundFile, _G.RoomForty_SoundPack = real, nil
  end)

  test("Timers 16: a reminder's countdown wins", function()
    fresh()
    assertEqual(RF.Audio.PlayCountdownTick(5, "Timers"), "tts")
    assertEqual(RF.Audio.PlayCountdownTick(5, "Reminders"), "tts")
    world.now = world.now + 1.4
    assertEqual(RF.Audio.PlayCountdownTick(4, "Timers"), nil)
    assertEqual(RF.Audio.PlayCountdownTick(4, "Reminders"), "tts")
    assertEqual(RF.Audio.PlayCountdownTick(3, "Reminders"), "tts")
    world.now = world.now + 1.6
    assertEqual(RF.Audio.PlayCountdownTick(3, "Timers"), "tts")
  end)

  test("Timers 17: a pull that arrives three times is one timer", function()
    fresh()
    on()
    set("timers.pullCount", true)
    RF.EncounterBus.StartPull(10)
    advance(0.3)
    RF.EncounterBus.StartPull(10)
    advance(6)
    RF.EncounterBus.StartPull(4)
    assertEqual(seen("STARTED", "pull"), 1)
    assertEqual(#Engine.List(), 1)
    advance(5)
    assertEqual(words(), "5 4 3 2 1")
    assertEqual(seen("ENDED", "pull", "cast"), 1)

    RF.EncounterBus.StartPull(10)
    RF.EncounterBus.StartPull(0)
    assertEqual(seen("ENDED", "pull", "canceled"), 1)
    RF.EncounterBus.StartPull(10)
    startBoss()
    assertEqual(Engine.Get("pull"), nil)
    endBoss(0)

    -- Counted by default; quiet with a boss mod or when switched off.
    for _, case in ipairs({ { words = "5 4 3 2 1" }, { words = "", bossMod = true }, { words = "", off = true } }) do
      fresh()
      spoken = {}
      on()
      if case.off then set("timers.pullCount", false) end
      if case.bossMod then _G.BigWigsLoader = { RegisterMessage = function() end } end
      RF.EncounterBus.StartPull(6)
      advance(7)
      assertEqual(words(), case.words)
    end
  end)

  test("Timers 18: hidden pull numbers don't cancel a running pull", function()
    fresh()
    local before = #frames
    local bus = RF.EncounterBus
    assert(loadfile("assets/addon/RoomForty/EncounterBus.lua"))("RoomForty", {})
    local f = frames[before + 1]
    f:Fire("OnEvent", "START_PLAYER_COUNTDOWN", "x", 10, 10)
    local endAt = RF.EncounterBus.GetState().pullEndAt
    assertTrue(endAt > world.now)
    f:Fire("OnEvent", "START_PLAYER_COUNTDOWN", hidden(), hidden(), hidden())
    assertEqual(RF.EncounterBus.GetState().pullEndAt, endAt)
    f._events = {}
    RF.EncounterBus = bus
  end)

  -- ---- 19-21: choices and Blizzard's side ----

  test("Timers 19: choices are sparse and safe", function()
    fresh()
    local c = Choices.Get(3420, 1001)
    assertTrue(c.bar and c.emphasize == nil and c.message and c.countdown == false and c.color == nil and c.name == nil)
    assertTrue(Choices.Set(3420, 1001, "bar", true))
    assertEqual(RF.Profile.GetActiveProfile().timerChoices, nil, "a default is not stored")
    assertTrue(Choices.Set(3420, 1001, "bar", false))
    assertTrue(Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0, extra = 1 }))
    local entry = RF.Profile.GetActiveProfile().timerChoices["3420"][1001]
    assertEqual(entry.color.extra, nil)
    assertEqual(Choices.Get(3420, 1001).color.r, 1)

    assertFalse(Choices.Set(3420, 1001, "nope", true))
    assertFalse(Choices.Set(3420, 1001, "bar", "no"))
    assertFalse(Choices.Set(3420, 1001, "color", { r = 2, g = 0, b = 0 }))
    assertFalse(Choices.Set(3420, 1001, "name", string.rep("a", 61)))
    assertTrue(Choices.Set(3420, 1001, "name", string.rep("\195\169", 60)), "60 characters, not bytes")
    local ok, reason = Choices.Set(3420, 1001, "soundCast", "Raid Warning")
    assertFalse(ok)
    assertEqual(reason, "This sound can't be used for boss timers.")

    RF.Profile.CreateProfile("Copy", "Default")
    Choices.Set(3420, 1001, "bar", nil)
    assertEqual(Choices.Get(3420, 1001).bar, true)
    RF.Profile.SelectProfile("Default")
    assertEqual(Choices.Get(3420, 1001).bar, false, "the copy is its own")

    Choices.Reset(3420, 1001)
    assertEqual(RF.Profile.GetActiveProfile().timerChoices, nil)
    Choices.Set(3420, 1001, "bar", false)
    Choices.Set(3420, 1002, "bar", false)
    Choices.Reset(3420)
    assertEqual(RF.Profile.GetActiveProfile().timerChoices, nil)

    for _, broken in ipairs({ "x", { ["3420"] = "x" }, { ["3420"] = { [1001] = "x" } },
      { ["3420"] = { [1001] = { bar = "no", color = { r = "a" }, name = 5, countdown = 1 } } } }) do
      RF.Profile.GetActiveProfile().timerChoices = broken
      local got = Choices.Get(3420, 1001)
      assertTrue(got.bar == true and got.color == nil and got.name == nil and got.countdown == false)
    end
  end)

  local function encounterEvents()
    world.encounterEvents = { ids = { 11, 12, 13 },
      info = { [11] = { spellID = 1001 }, [12] = { spellID = 1001 }, [13] = { spellID = 1002 } } }
    world.spellNames = { [1002] = "Spread", [5002] = "Spread" }
  end

  local function sizeOf(t)
    local n = 0
    for _ in pairs(t) do n = n + 1 end
    return n
  end

  test("Timers 20: colors and sounds go to Blizzard, and only ours come back", function()
    fresh()
    encounterEvents()
    lsm.Horn = "horn.ogg"
    local theirs = { r = 0, g = 1, b = 0, a = 1 }
    world.colors[13 * 4 + 0] = theirs
    Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
    Choices.Set(3420, 1001, "emphasize", false)
    Choices.Set(3420, 1001, "soundWarn", "Horn")
    Choices.Set(3420, 1001, "soundSoon", "Horn")
    Choices.Set(3420, 5002, "bar", false) -- matched by spell name
    assertEqual(sizeOf(world.sounds), 0, "nothing while off")
    assertEqual(calls.setColor, nil)
    on()
    for _, id in ipairs({ 11, 12 }) do
      for trigger = 0, 2 do
        local color = world.colors[id * 4 + trigger]
        assertEqual(color.r, 1, id .. "/" .. trigger)
        assertEqual(color.a, trigger == 2 and 0 or 1, id .. "/" .. trigger)
      end
      assertEqual(world.sounds[id * 4 + 0].file, "horn.ogg")
      assertEqual(world.sounds[id * 4 + 1], nil)
      assertEqual(world.sounds[id * 4 + 2].channel, "Master")
    end
    assertEqual(world.colors[13 * 4 + 1].a, 0)
    assertEqual(world.colors[13 * 4 + 1].r, 1, "no color set: white")
    assertEqual(world.colors[13 * 4 + 2], nil)
    assertTrue(Timers.Native.IsBound(1001, 2))
    assertFalse(Timers.Native.IsBound(1001, 1))

    set("audio.enabled", false)
    assertEqual(sizeOf(world.sounds), 0, "muted")
    set("audio.enabled", true)
    assertEqual(sizeOf(world.sounds), 4)

    _G.InCombatLockdown = function() return true end
    Choices.Set(3420, 1001, "color", { r = 0, g = 0, b = 1 })
    assertEqual(world.colors[11 * 4 + 0].r, 1, "waits in combat")
    _G.InCombatLockdown = function() return false end
    fire("PLAYER_REGEN_ENABLED")
    assertEqual(world.colors[11 * 4 + 0].b, 1)

    RF.SetModuleEnabled("Timers", false)
    assertEqual(sizeOf(world.sounds), 0)
    assertEqual(sizeOf(world.colors), 1)
    assertTrue(world.colors[13 * 4 + 0] == theirs, "not ours to undo")

    for _, bossMod in ipairs({ "BigWigsLoader", "DBM" }) do
      fresh()
      encounterEvents()
      _G[bossMod] = bossMod == "DBM" and { RegisterCallback = function() end } or { RegisterMessage = function() end }
      cvars.combatWarningsEnabled = "0"
      set("timers.hideBlizzard", true)
      Choices.Set(3420, 1001, "bar", false)
      on()
      assertEqual(calls.setColor, nil, bossMod)
      assertEqual(calls.setCvar, nil, bossMod)
      assertEqual(calls.warnings, nil, bossMod)
      assertEqual(_G.EncounterTimeline.TrackView.alpha, 1, bossMod)
    end
  end)

  test("Timers 20b: a used guess plays only what Blizzard wasn't given", function()
    for _, bound in ipairs({ true, false }) do
      fresh()
      if bound then encounterEvents() end
      lsm.Horn = "horn.ogg"
      set("timers.useGuesses", true)
      timeline({ { 8, 1001 } }, NAMES)
      Choices.Set(3420, 1001, "soundSoon", "Horn")
      Choices.Set(3420, 1001, "soundCast", "Horn")
      on()
      startBoss()
      addTimer(1, 8)
      advance(8.1)
      state(1, 2)
      advance(0.1)
      assertEqual(#files, bound and 0 or 2, "bound " .. tostring(bound))
      endBoss(1)
    end
  end)

  test("Timers 21: hiding and the game settings are put back", function()
    fresh()
    cvars = { combatWarningsEnabled = "0", encounterTimelineEnabled = "0", encounterWarningsEnabled = "0" }
    local views = _G.EncounterTimeline
    views.TimerView.alpha = 0.8
    set("timers.hideBlizzard", false)
    on()
    assertEqual(cvars.combatWarningsEnabled, "1")
    assertEqual(cvars.encounterTimelineEnabled, "0", "not hiding")
    assertEqual(views.TrackView.alpha, 1)
    set("timers.hideBlizzard", true)
    assertEqual(cvars.encounterTimelineEnabled, "1")
    assertEqual(cvars.encounterWarningsEnabled, "1")
    assertEqual(views.TrackView.alpha, 0)
    assertEqual(views.TimerView.alpha, 0)
    assertEqual(world.warningsShown, false)
    assertEqual(world.customWhenHidden, true)

    views.TrackView.alpha = 1
    startBoss()
    assertEqual(views.TrackView.alpha, 1, "Blizzard's displays are left alone in a fight")
    fire("EDIT_MODE_LAYOUTS_UPDATED")
    assertEqual(views.TrackView.alpha, 1)
    fire("ENCOUNTER_WARNING", { duration = 3, severity = 2, shouldPlaySound = true })
    fire("ENCOUNTER_WARNING", { duration = 3, severity = 2, shouldPlaySound = true })
    assertEqual(calls.warningSound, 1, "at most one per half second")
    assertEqual(world.lastSeverity, 2)
    endBoss(0)
    assertEqual(views.TrackView.alpha, 0, "hidden again after the fight")

    RF.FireCallback("CORE_LOGOUT")
    assertEqual(world.warningsShown, true)
    assertEqual(world.customWhenHidden, false)

    Timers.Refresh()
    cvars.encounterTimelineEnabled = "0" -- the player turns it off again
    Timers.Refresh()
    assertEqual(cvars.encounterTimelineEnabled, "0", "not raised twice")
    cvars.encounterWarningsEnabled = "1"
    cvars.combatWarningsEnabled = "2" -- a value of the player's own
    RF.SetModuleEnabled("Timers", false)
    assertEqual(views.TrackView.alpha, 1)
    assertEqual(views.TimerView.alpha, 0.8)
    assertEqual(world.warningsShown, true)
    assertEqual(cvars.encounterTimelineEnabled, "0", "what the player set stays")
    assertEqual(cvars.encounterWarningsEnabled, "0")
    assertEqual(cvars.combatWarningsEnabled, "2", "what the player set stays")
    assertEqual(_G.RoomFortyDB.timersCvars, nil)
    assertEqual(listening(), 0)

    -- Login with the module off restores what an earlier session raised.
    cvars.combatWarningsEnabled = "1"
    _G.RoomFortyDB.timersCvars = { combatWarningsEnabled = "0" }
    Timers.Refresh()
    assertEqual(cvars.combatWarningsEnabled, "0")
    assertEqual(_G.RoomFortyDB.timersCvars, nil)
  end)

  -- Blizzard's timers on a view: a pool that hands the same frames out again.
  local function eventFrames(view)
    local registry = { callbacks = {} }
    function registry:RegisterCallback(event, fn, owner) self.callbacks[event] = { fn, owner } end
    _G.EventRegistry = registry
    local used = {}
    function view:EnumerateEventFrames() return pairs(used) end
    return function(frame, protected)
      if not frame then
        frame = { mouse = true }
        function frame:SetMouseMotionEnabled(on) self.mouse = on end
        function frame:IsProtected() return protected == true, false end
      end
      used[frame] = true
      local cb = registry.callbacks["EncounterTimeline.OnEventFrameAcquired"]
      if cb then cb[1](cb[2], view, frame, 1, true) end
      return frame
    end, function(frame) used[frame] = nil end
  end

  test("Combat N3: Blizzard's faded timers show no tooltip under the mouse", function()
    fresh()
    local add, remove = eventFrames(_G.EncounterTimeline.TrackView)
    local early = add()
    on()
    assertEqual(_G.EncounterTimeline.TrackView.alpha, 0)
    assertEqual(early.mouse, false, "there when we hid it")
    _G.InCombatLockdown = function() return true end
    startBoss()
    local later = add()
    assertEqual(later.mouse, false, "came in the fight")
    assertEqual(add(nil, true).mouse, true, "a frame the game protects is left alone in combat")
    remove(early)
    endBoss(0)
    _G.InCombatLockdown = function() return false end
    set("timers.hideBlizzard", false)
    assertEqual(early.mouse, true, "given back, also while it waits in the pool")
    assertEqual(later.mouse, true)
    assertEqual(add(early).mouse, true)
    _G.EventRegistry = nil
  end)

  test("Combat N3: after a /reload in a fight Blizzard's timeline is hidden at once, its warnings afterwards", function()
    fresh()
    local views = _G.EncounterTimeline
    views.TimerView.alpha = 0.8
    _G.InCombatLockdown = function() return true end
    _G.IsEncounterInProgress = function() return true end
    on()
    assertEqual(views.TrackView.alpha, 0)
    assertEqual(views.TimerView.alpha, 0)
    assertEqual(world.warningsShown, true, "the switches wait")
    assertFalse(Timers.Native.IsHidingWarnings(), "so their sound stays Blizzard's")
    views.TrackView.alpha = 1 -- Edit Mode puts its layout on a moment after a /reload
    fire("EDIT_MODE_LAYOUTS_UPDATED")
    assertEqual(views.TrackView.alpha, 0)
    _G.InCombatLockdown = function() return false end
    _G.IsEncounterInProgress = nil
    fire("PLAYER_REGEN_ENABLED")
    assertEqual(world.warningsShown, false)
    assertTrue(Timers.Native.IsHidingWarnings())
    RF.SetModuleEnabled("Timers", false)
    assertEqual(views.TrackView.alpha, 1)
    assertEqual(views.TimerView.alpha, 0.8)
    assertEqual(world.warningsShown, true)
  end)

  -- ---- 22-25 ----

  test("Timers 22: results", function()
    fresh()
    local results = {}
    RF.RegisterCallback("TIMERS_RESULT", results, function(_, r) results[#results + 1] = r end)
    on()
    local function pull(seconds, success, health)
      startBoss()
      world.now = world.now + seconds
      endBoss(success, health)
    end
    pull(29, 1)
    assertEqual(Timers.Results.Get(3420, 16), nil)
    pull(192, 0, { { creatureName = "Boss", remainingHealthPercent = 0.244 } })
    assertEqual(said("Wipe on Test Boss after 3:12, 24% left."), 1)
    pull(350, 1)
    assertEqual(said("Victory: Test Boss down in 5:50."), 1)
    assertEqual(said("New best"), 0)
    pull(332, 1)
    assertEqual(said("Victory: Test Boss down in 5:32. New best (was 5:50)."), 1)
    endBoss(1) -- a second ENCOUNTER_END
    local stats = Timers.Results.Get(3420, 16)
    assertEqual(stats.kills, 2)
    assertEqual(stats.wipes, 1)
    assertEqual(stats.best, 332)
    assertTrue(stats.firstKillAt < stats.lastAt)
    assertEqual(#results, 3)

    pull(100, 0, { { creatureName = "Ann", remainingHealthPercent = 0.5 }, { creatureName = "Ben", remainingHealthPercent = 0 },
      { creatureName = "Cat", remainingHealthPercent = 0.001 }, { creatureName = "Dee", remainingHealthPercent = 0.9 } })
    assertEqual(said("after 1:40, Ann 50%, Cat 1% left."), 1)
    for _, health in ipairs({ false, {}, { { remainingHealthPercent = hidden() } }, { { remainingHealthPercent = 24 } }, hidden() }) do
      chat = {}
      pull(100, 0, health or nil)
      assertEqual(said("Wipe on Test Boss after 1:40."), 1)
    end

    -- A reload mid-fight: counted, but no best time.
    startBoss()
    world.now = world.now + 40
    RF.FireCallback("ENCOUNTER_RECOVERED", RF.EncounterBus.GetState())
    endBoss(1)
    assertEqual(stats.kills, 3)
    assertEqual(stats.best, 332)

    chat = {}
    set("timers.resultLines", false)
    pull(100, 1)
    assertEqual(said("Victory"), 0)
    set("timers.resultLines", true)
    _G.BigWigsLoader = { RegisterMessage = function() end }
    pull(100, 1)
    assertEqual(said("Victory"), 0)
    assertEqual(stats.kills, 5, "still counted")

    SlashCmdList.ROOMFORTY("timers stats 3420")
    assertEqual(said("Test Boss (Mythic): 5 kills, 7 wipes, best 1:40."), 1)
    RF.UnregisterCallback("TIMERS_RESULT", results)
    noFailures()
  end)

  test("Timers 23: the tick creates no garbage", function()
    fresh()
    on()
    set("audio.enabled", false)
    set("timers.useGuesses", true)
    local casts = {}
    for i = 1, 12 do
      casts[i] = { 20 + i * 4, 2000 + i }
      Choices.Set(3420, 2000 + i, "countdown", true)
    end
    timeline(casts)
    startBoss()
    for i = 1, 12 do addTimer(i, 20 + i * 4) end
    advance(10) -- the 100 ticks below cross no "soon", which would call listeners
    assertTrue(Engine.Get(1).ability == 2001)
    local function tick()
      world.now = world.now + 0.05
      Engine.Tick()
    end
    for _ = 1, 10 do tick() end
    collectgarbage("collect")
    collectgarbage("stop")
    local before = collectgarbage("count")
    for _ = 1, 100 do tick() end
    local grown = collectgarbage("count") - before
    collectgarbage("restart")
    if os.getenv("RF_SHOW_GARBAGE") then print(string.format("        timers: %.1f KB / 5 s", grown)) end
    assertTrue(grown < 4, string.format("100 ticks allocated %.1f KB (budget 4 KB)", grown))
  end)

  test("Timers 24: /tk timers test and cancel", function()
    fresh()
    cvars.combatWarningsEnabled = "0"
    SlashCmdList.ROOMFORTY("timers test")
    assertEqual(#Engine.List(), 4)
    advance(3.2)
    local frozen = Engine.Get("test:soak").remaining
    advance(2)
    assertEqual(Engine.Get("test:soak").remaining, frozen, "our own timer stands still too")
    advance(20.8)
    for _, line in ipairs({ "Test Smash: started, 8 s.", "Test Smash in 5", "Test Smash: cast.", "Test Soak: paused.",
      "Test Soak: running.", "Test Dodge: canceled.", "Test Adds: waiting for the cast.", "Test Adds: cast.",
      "Timer test finished." }) do
      assertTrue(said(line) >= 1, "missing: " .. line)
    end
    assertEqual(words(), "5 4 3 2 1")
    assertEqual(kits[1], 8959, "one test sound")
    assertEqual(#Engine.List(), 0)
    assertEqual(ticking(), 0)
    assertEqual(listening(), 0)
    assertEqual(_G.RoomFortyDB.bossStats, nil)
    assertEqual(calls.setCvar, nil)
    assertEqual(calls.setColor, nil)

    for _, stopper in ipairs({ "cancel", "combat", "ready", "pull", "escape" }) do
      fresh()
      SlashCmdList.ROOMFORTY("timers test")
      advance(2)
      if stopper == "cancel" then
        SlashCmdList.ROOMFORTY("timers test cancel")
      elseif stopper == "combat" then
        fire("PLAYER_REGEN_DISABLED")
      elseif stopper == "ready" then
        fire("READY_CHECK")
      elseif stopper == "pull" then
        RF.EncounterBus.StartPull(10)
      else
        _G.RoomFortyTestBar:Hide()
      end
      assertFalse(Timers.Test.IsRunning(), stopper)
      assertEqual(#Engine.List(), 0, stopper)
      advance(0.1)
      assertEqual(ticking(), 0, stopper)
      assertEqual(listening(), 0, stopper)
      assertEqual(said("Timer test stopped."), 1, stopper)
    end

    fresh()
    _G.InCombatLockdown = function() return true end
    SlashCmdList.ROOMFORTY("timers test")
    assertEqual(#Engine.List(), 0)
    assertEqual(said("Can't run the boss timer test in combat"), 1)
    noFailures()

    fresh()
    local module = RF.Modules.Timers
    RF.Modules.Timers = nil
    SlashCmdList.ROOMFORTY("timers test")
    RF.Modules.Timers = module
    assertEqual(said("Boss timers need a full WoW restart after the update."), 1)

    fresh()
    SlashCmdList.ROOMFORTY("timers on")
    assertTrue(Timers.IsOn())
    SlashCmdList.ROOMFORTY("timers off")
    assertFalse(Timers.IsOn())
  end)

  test("Timers 25: /tk timers check", function()
    fresh()
    _G.C_EncounterTimeline, _G.C_EncounterEvents, _G.C_EncounterWarnings = nil, nil, nil
    _G.C_Spell, _G.EncounterTimeline, _G.GetCVar, _G.SetCVar = nil, nil, nil, nil
    on()
    lfrTimeline()
    SlashCmdList.ROOMFORTY("timers check")
    SlashCmdList.ROOMFORTY("timers check guesses")
    SlashCmdList.ROOMFORTY("timers test blizzard")
    startBoss()
    advance(4)
    endBoss(0)
    noFailures()
    assertEqual(said("available unknown"), 1)
    assertEqual(said("0 of 4 abilities known"), 1)
    assertEqual(said("Transparent color test: not available."), 1)
    assertEqual(said("No boss pull since you logged in."), 1)

    fresh()
    encounterEvents()
    lfrTimeline()
    local was = { r = 0.2, g = 0.3, b = 0.4, a = 1 }
    world.colors[11 * 4 + 1] = was
    SlashCmdList.ROOMFORTY("timers check")
    assertEqual(said("2 of 4 abilities known to Blizzard."), 1)
    assertEqual(said("Transparent color test: came back transparent."), 1)
    assertTrue(world.colors[11 * 4 + 1] == was, "put back")
    assertEqual(calls.setColor, 2)

    on()
    startBoss()
    for id, duration in ipairs({ 6.25, 36.25 }) do addTimer(id, duration) end
    advance(0.1)
    endBoss(0)
    chat = {}
    SlashCmdList.ROOMFORTY("timers check")
    SlashCmdList.ROOMFORTY("timers check guesses")
    assertEqual(said("Last boss pull: 2 timers seen"), 1)
    assertEqual(said("Guessed 2, not guessed 0."), 1)
    assertEqual(said("0:06 Soak"), 1)
    noFailures()
  end)

  -- ---- Audit fixes ----

  test("Timers audit F4: the Edit Mode samples are cancelled after combat, not in it", function()
    fresh()
    SlashCmdList.ROOMFORTY("timers test blizzard")
    _G.InCombatLockdown = function() return true end
    fire("PLAYER_REGEN_DISABLED")
    assertFalse(Timers.Test.IsRunning())
    assertEqual(calls.editCancel, nil)
    _G.InCombatLockdown = function() return false end
    fire("PLAYER_REGEN_ENABLED")
    fire("PLAYER_REGEN_ENABLED")
    assertEqual(calls.editCancel, 1)
    assertEqual(listening(), 0)
  end)

  local INTERMISSION = { { n = 1, t = 0, label = "P1" }, { n = 2, t = 60, label = "P2" },
    { n = 3, t = 120, label = "Intermission" }, { n = 4, t = 160, label = "P3" } }

  test("Timers audit F5: saved phases are keyed as the clock counts them", function()
    local index = Saved.Index({ casts = { { 130, 1001 }, { 180, 1002 } }, phases = INTERMISSION })
    assertEqual(index.phaseAt[2.5], 120)
    assertEqual(index.phaseAt[3], 160)
    assertEqual(index.byId[1001].casts[1].phase, 2.5)
    assertEqual(index.byId[1002].casts[1].phase, 3)
  end)

  test("Timers audit F5: with Reminders off, Timers gives the bus the saved phases", function()
    fresh()
    RF.SetModuleEnabled("Reminders", false)
    on()
    timeline({ { 180, 1001 } }, NAMES, INTERMISSION)
    startBoss()
    local phases = RF.EncounterBus.GetState().savedPhases
    endBoss(0)
    RF.SetModuleEnabled("Reminders", true)
    assertEqual(phases and #phases, 4)
    assertEqual(phases[3].stage, 2.5)
  end)

  test("Timers audit F11: the warning switches are saved while hidden and restored after a crash", function()
    fresh()
    on()
    set("timers.hideBlizzard", true)
    assertEqual(_G.RoomFortyDB.timersWarnings.shown, true)
    assertEqual(_G.RoomFortyDB.timersWarnings.sounds, false)
    RF.SetModuleEnabled("Timers", false)
    assertEqual(_G.RoomFortyDB.timersWarnings, nil)

    -- A crash left the switches off and only the saved copy knows what was there.
    local function crashed()
      fresh()
      _G.RoomFortyDB.timersWarnings = { shown = true, sounds = false }
      world.warningsShown, world.customWhenHidden = false, true
    end
    crashed()
    Timers.Refresh()
    assertEqual(world.warningsShown, true)
    assertEqual(world.customWhenHidden, false)
    assertEqual(_G.RoomFortyDB.timersWarnings, nil)

    crashed()
    on()
    set("timers.hideBlizzard", true)
    set("timers.hideBlizzard", false)
    assertEqual(world.warningsShown, true, "what we read while hidden was our own")
    assertEqual(world.customWhenHidden, false)
  end)

  test("Timers: a warning switch that could not be put back is tried again", function()
    for _, broken in ipairs({ "SetPlayCustomSoundsWhenHidden", "SetWarningsShown" }) do
      fresh()
      on()
      set("timers.hideBlizzard", true)
      local api = _G.C_EncounterWarnings
      local real = api[broken]
      api[broken] = function() error("blocked in combat") end
      RF.FireCallback("CORE_LOGOUT")
      assertTrue(_G.RoomFortyDB.timersWarnings ~= nil, broken)
      api[broken] = real
      RF.SetModuleEnabled("Timers", false)
      assertEqual(world.warningsShown, true, broken)
      assertEqual(world.customWhenHidden, false, broken)
      assertEqual(_G.RoomFortyDB.timersWarnings, nil, broken)
    end
  end)

  test("Timers audit F11: another addon's color and sound come back", function()
    fresh()
    encounterEvents()
    lsm.Horn = "horn.ogg"
    _G.C_EncounterEvents.GetEventSound = function(id, trigger) return world.sounds[id * 4 + trigger] end
    local color, sound = { r = 0, g = 1, b = 0, a = 1 }, { file = "theirs.ogg" }
    world.colors[11 * 4 + 1], world.sounds[11 * 4 + 0] = color, sound
    Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
    Choices.Set(3420, 1001, "soundWarn", "Horn")
    on()
    Timers.Refresh() -- a second pass must not take our own for theirs
    assertEqual(world.colors[11 * 4 + 1].r, 1)
    assertEqual(world.sounds[11 * 4 + 0].file, "horn.ogg")
    RF.SetModuleEnabled("Timers", false)
    assertTrue(world.colors[11 * 4 + 1] == color)
    assertTrue(world.sounds[11 * 4 + 0] == sound)
  end)

  test("Timers audit F11: our own color and sound, should the game keep them over a /reload, are cleared", function()
    fresh()
    encounterEvents()
    lsm.Horn = "horn.ogg"
    _G.C_EncounterEvents.GetEventSound = function(id, trigger) return world.sounds[id * 4 + trigger] end
    world.colors[11 * 4 + 1] = { r = 1, g = 0, b = 0, a = 1 }
    world.sounds[11 * 4 + 0] = { file = "horn.ogg" }
    Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
    Choices.Set(3420, 1001, "soundWarn", "Horn")
    on()
    RF.SetModuleEnabled("Timers", false)
    assertEqual(world.colors[11 * 4 + 1], nil)
    assertEqual(world.sounds[11 * 4 + 0], nil)
  end)

  test("Timers audit F11: a reset the game refuses is tried again", function()
    fresh()
    encounterEvents()
    Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
    on()
    local real = _G.C_EncounterEvents.SetEventColor
    _G.C_EncounterEvents.SetEventColor = function() error("not now") end
    RF.SetModuleEnabled("Timers", false)
    assertEqual(world.colors[11 * 4 + 0].r, 1)
    _G.C_EncounterEvents.SetEventColor = real
    Timers.Refresh()
    assertEqual(world.colors[11 * 4 + 0], nil)
  end)

  -- A new session: our tables are gone, what the game and SavedVariables hold stays.
  local function reload()
    RF.FireCallback("CORE_LOGOUT")
    Timers.Native.ResetForTests()
  end

  test("Timers #367 A1: colors and sounds go back before a /reload, so BigWigs never meets them", function()
    fresh()
    encounterEvents()
    lsm.Horn = "horn.ogg"
    _G.C_EncounterEvents.GetEventSound = function(id, trigger) return world.sounds[id * 4 + trigger] end
    local color = { r = 0, g = 1, b = 0, a = 1 }
    world.colors[11 * 4 + 1] = color
    Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
    Choices.Set(3420, 1001, "soundWarn", "Horn")
    on()
    assertEqual(world.colors[11 * 4 + 0].r, 1)
    reload()
    assertTrue(world.colors[11 * 4 + 1] == color)
    assertEqual(world.colors[11 * 4 + 0], nil)
    assertEqual(world.sounds[11 * 4 + 0], nil)
    assertEqual(_G.RoomFortyDB.timersEvents, nil)
    -- Still on: set again.
    Timers.Refresh()
    assertEqual(world.colors[11 * 4 + 0].r, 1)
    assertEqual(world.sounds[11 * 4 + 0].file, "horn.ogg")
  end)

  test("Timers #367 A1: a /reload in a fight leaves them, and the next session puts them back", function()
    for _, bigWigs in ipairs({ true, false }) do
      fresh()
      encounterEvents()
      lsm.Horn = "horn.ogg"
      _G.C_EncounterEvents.GetEventSound = function(id, trigger) return world.sounds[id * 4 + trigger] end
      world.colors[11 * 4 + 1] = { r = 0, g = 1, b = 0, a = 1 }
      world.sounds[11 * 4 + 0] = { file = "theirs.ogg", channel = "Master", volume = 1 }
      Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
      Choices.Set(3420, 1001, "soundWarn", "Horn")
      on()
      _G.InCombatLockdown = function() return true end
      reload()
      assertEqual(world.colors[11 * 4 + 1].r, 1, "still ours")
      assertEqual(_G.RoomFortyDB.timersEvents.EventColor[11 * 4 + 0], false)
      if bigWigs then _G.BigWigsLoader = { RegisterMessage = function() end } end
      Timers.Refresh()
      assertEqual(world.colors[11 * 4 + 1].r, 1, "waits for the end of the fight")
      assertFalse(Timers.Native.IsBound(1001, 0), "nobody knows whether the game still plays it")
      -- Another one in the same fight forgets nothing.
      reload()
      Timers.Refresh()
      _G.InCombatLockdown = function() return false end
      fire("PLAYER_REGEN_ENABLED")
      assertEqual(world.sounds[11 * 4 + 0].file, bigWigs and "theirs.ogg" or "horn.ogg")
      if not bigWigs then
        assertTrue(Timers.Native.IsBound(1001, 0))
        assertEqual(world.colors[11 * 4 + 0].r, 1)
        RF.SetModuleEnabled("Timers", false)
      end
      assertEqual(world.colors[11 * 4 + 1].r, 0)
      assertEqual(world.colors[11 * 4 + 1].g, 1)
      assertEqual(world.colors[11 * 4 + 0], nil)
      assertEqual(world.sounds[11 * 4 + 0].file, "theirs.ogg")
      assertEqual(_G.RoomFortyDB.timersEvents, nil)
      noFailures()
    end
  end)

  test("Timers #367 A1: a color that can't be put back at logout is saved; a broken list is ignored", function()
    fresh()
    encounterEvents()
    Choices.Set(3420, 1001, "color", { r = 1, g = 0, b = 0 })
    on()
    local real = _G.C_EncounterEvents.SetEventColor
    _G.C_EncounterEvents.SetEventColor = function() error("not now") end
    reload()
    _G.C_EncounterEvents.SetEventColor = real
    assertTrue(_G.RoomFortyDB.timersEvents ~= nil)
    RF.SetModuleEnabled("Timers", false)
    assertEqual(world.colors[11 * 4 + 0], nil)
    for _, broken in ipairs({ "x", { EventColor = 3 }, { EventSound = { x = 1 } } }) do
      _G.RoomFortyDB.timersEvents = broken
      Timers.Refresh()
      assertEqual(_G.RoomFortyDB.timersEvents, nil)
    end
    noFailures()
  end)

  -- The bars and texts are tested in a file of their own, against the same fake game.
  if h.more then
    h.more({
      RF = RF, fresh = fresh, addTimer = addTimer, state = state, startBoss = startBoss, endBoss = endBoss,
      advance = advance, on = on, set = set, fire = fire, said = said, noFailures = noFailures, ticking = ticking,
      listening = listening, hidden = hidden, isHidden = isHidden, timeline = timeline, names = NAMES,
      world = function() return world end, calls = function() return calls end,
    })
  end

  -- Hand the game back as it was.
  for _, name in ipairs({ "STARTED", "UPDATED", "SOON", "ENDED", "WARNING", "RESULT" }) do
    RF.UnregisterCallback("TIMERS_" .. name, owner)
  end
  for _, name in ipairs(GLOBALS) do _G[name] = saved[name] end
end
