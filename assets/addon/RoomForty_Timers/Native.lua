-- [RoomForty_Timers] What we hand to Blizzard before a fight: colors and sounds per
-- ability, hiding its displays, and the game settings that needs. All of it is undone
-- when switched off, and none of it happens with BigWigs or DBM, which own these.

local RF = _G.RoomForty
local Timers = RF.Timers
local Native = {}
Timers.Native = Native

-- choice field -> trigger. Colors: warning text, bar, last seconds.
local COLOR_FLAGS = { message = 0, bar = 1, emphasize = 2 }
-- Sounds: warning shown, cast, last seconds.
local SOUNDS = { soundWarn = 0, soundCast = 1, soundSoon = 2 }
local HIDE_EVENTS = { "EDIT_MODE_LAYOUTS_UPDATED", "PLAYER_ENTERING_WORLD" }

-- Changes handed to Blizzard in one frame; the rest follow in the next ones.
local PER_FRAME = 50
local HIGHLIGHT = 2 -- the last-seconds color, which also says whether big text shows

-- What we set, by eventId * 4 + trigger: `{ before, value }`. No value: set before a
-- /reload in a fight, and still to be set again or put back.
local colors, sounds = {}, {}
local mild = {} -- eventId -> below Blizzard's highest level (read once a session)
local slicer, clear = nil, nil
local refused = {} -- keys the game wouldn't take, left alone until the next change
local bySpell, byName = nil, nil
-- What was there before we hid Blizzard's displays. `early`: only its timeline yet, after
-- a /reload in a fight; its warnings follow when that is over.
local hidden = nil
local pending = false
local frame = nil

local function call(api, name, ...)
  local fn = type(api) == "table" and api[name]
  if type(fn) ~= "function" then return false end
  return pcall(fn, ...)
end

local function answer(api, name, ...)
  local ok, value = call(api, name, ...)
  if ok and not RF.IsSecret(value) then return value end
  return nil
end

local function inFight()
  if type(InCombatLockdown) == "function" and InCombatLockdown() then return true end
  if type(IsEncounterInProgress) == "function" and IsEncounterInProgress() then return true end
  return RF.EncounterBus ~= nil and RF.EncounterBus.GetState().inEncounter == true
end

-- ---- Which of Blizzard's events belong to a spell ---------------------------

local function nameOfSpell(spellId)
  local name = answer(_G.C_Spell, "GetSpellName", spellId)
  return type(name) == "string" and name ~= "" and name or nil
end

local function buildMap()
  if bySpell then return true end
  local ids = answer(_G.C_EncounterEvents, "GetEventList")
  if type(ids) ~= "table" or #ids == 0 then return false end
  bySpell = {}
  for i = 1, #ids do
    local spellId = Timers.Sealed.EventSpell(ids[i])
    if spellId then
      bySpell[spellId] = bySpell[spellId] or {}
      table.insert(bySpell[spellId], ids[i])
    end
  end
  return true
end

--- Blizzard's event ids for a spell (by id, else by the same spell name), or nil.
function Native.EventIds(spellId)
  if not buildMap() then return nil end
  if bySpell[spellId] then return bySpell[spellId] end
  local name = nameOfSpell(spellId)
  if not name then return nil end
  if not byName then
    byName = {}
    for id, events in pairs(bySpell) do
      local other = nameOfSpell(id)
      if other then
        byName[other] = byName[other] or {}
        for i = 1, #events do table.insert(byName[other], events[i]) end
      end
    end
  end
  return byName[name]
end

local function isMild(eventId)
  local known = mild[eventId]
  if known == nil then
    known = Timers.Sealed.EventIsMild(eventId)
    mild[eventId] = known
  end
  return known == true
end

--- True when Blizzard marks none of a spell's events at its highest level. What we
--- can't read counts as the highest, so it shows.
function Native.IsMild(spellId)
  local events = Native.EventIds(spellId)
  if not events then return false end
  for i = 1, #events do
    if not isMild(events[i]) then return false end
  end
  return true
end

-- ---- Colors and sounds -------------------------------------------------------

local function colorOf(r, g, b, a)
  if type(CreateColor) == "function" then return CreateColor(r, g, b, a) end
  return { r = r, g = g, b = b, a = a }
end

local function wanted(hide)
  local wantColors, wantSounds = {}, {}
  local muted = not RF.Audio.IsAudioAllowed("Timers")
  -- Big text is for the worst only, unless you say otherwise. Changing this color
  -- would also change Blizzard's own bars, so only while those are hidden.
  if hide and RF.Profile.Get("timers.big") ~= false then
    local ids = answer(_G.C_EncounterEvents, "GetEventList")
    clear = clear or colorOf(1, 1, 1, 0)
    for i = 1, type(ids) == "table" and #ids or 0 do
      if isMild(ids[i]) then wantColors[ids[i] * 4 + HIGHLIGHT] = clear end
    end
  end
  Timers.Choices.Each(function(encounterId, spellId)
    local events = Native.EventIds(spellId)
    if not events then return end
    local choice = Timers.Choices.Get(encounterId, spellId)
    for i = 1, #events do
      local base = events[i] * 4
      for flag, trigger in pairs(COLOR_FLAGS) do
        local color, on = choice.color, choice[flag]
        -- Unset big text keeps what the level said above.
        if on == nil and wantColors[base + trigger] then on = false end
        if on == true and flag == "emphasize" then wantColors[base + trigger] = nil end
        -- Transparent is how "don't show this one" reaches the game.
        if color or on == false then
          wantColors[base + trigger] = colorOf(color and color.r or 1, color and color.g or 1,
            color and color.b or 1, on == false and 0 or 1)
        end
      end
      for field, trigger in pairs(SOUNDS) do
        if choice[field] and not muted then
          local file, isKit = RF.Theme.FetchSound(choice[field])
          if file and not isKit then
            wantSounds[base + trigger] = { file = file, channel = RF.Audio.GetChannel(), volume = 1 }
          end
        end
      end
    end
  end)
  return wantColors, wantSounds
end

--- The same color or sound? Should the game keep ours over a /reload, it must not
--- pass for somebody else's.
local function same(a, b)
  if type(a) ~= "table" or type(b) ~= "table" then return false end
  if a.file or b.file then return not RF.IsSecret(a.file) and a.file == b.file end
  for _, k in ipairs({ "r", "g", "b", "a" }) do
    local x, y = RF.SafeNumber(a[k]), RF.SafeNumber(b[k])
    if not x or not y or math.abs(x - y) > 0.01 then return false end
  end
  return true
end

local function unchanged(a, b)
  if a == nil then return false end
  if b.file then return a.file == b.file and a.channel == b.channel end
  return a == b or same(a, b)
end

-- Make what Blizzard holds from us match `want`, touching only what we set, and
-- put back what was there. A key whose reset failed is kept, to be tried again.
-- Returns what is left of `budget`, below zero when there is more to do.
local function sync(set, want, what, budget)
  local api = _G.C_EncounterEvents
  for key, mine in pairs(set) do
    if not want[key] and not refused[mine] then
      budget = budget - 1
      if budget < 0 then return budget end
      if call(api, "Set" .. what, math.floor(key / 4), key % 4, mine.before) then
        set[key] = nil
      else
        refused[mine] = true
      end
    end
  end
  for key, value in pairs(want) do
    local mine = set[key]
    if not (mine and unchanged(mine.value, value)) and not refused[what .. key] then
      budget = budget - 1
      if budget < 0 then return budget end
      local id, trigger = math.floor(key / 4), key % 4
      if not mine then
        local before = answer(api, "Get" .. what, id, trigger)
        mine = { before = not same(before, value) and before or nil }
      end
      if call(api, "Set" .. what, id, trigger, value) then
        mine.value = value
        set[key] = mine
      else
        refused[what .. key] = true
      end
    end
  end
  return budget
end

-- The rest of a long change, one slice a frame.
local function later()
  if not slicer then
    if type(CreateFrame) ~= "function" then return end
    slicer = CreateFrame("Frame")
    slicer:SetScript("OnUpdate", function() Native.Update(true) end)
  end
  slicer:Show()
end

--- True when Blizzard plays our sound for this spell, so we must not.
function Native.IsBound(spellId, trigger)
  local events = next(sounds) and Native.EventIds(spellId)
  for i = 1, events and #events or 0 do
    local mine = sounds[events[i] * 4 + trigger]
    if mine and mine.value then return true end
  end
  return false
end

-- ---- Game settings ----------------------------------------------------------

local function getCvar(name)
  if type(GetCVar) ~= "function" then return nil end
  local ok, value = pcall(GetCVar, name)
  return ok and value or nil
end

local function setCvar(name, value)
  if type(SetCVar) == "function" then pcall(SetCVar, name, value) end
end

local function stored()
  local db = RF.Profile.GetDB()
  return type(db.timersCvars) == "table" and db.timersCvars or nil
end

-- Raised once: if the player turns it off again afterwards, that stays.
local function raise(name)
  local saved = stored()
  if (saved and saved[name] ~= nil) or getCvar(name) ~= "0" then return end
  local db = RF.Profile.GetDB()
  db.timersCvars = saved or {}
  db.timersCvars[name] = "0"
  setCvar(name, "1")
end

local function restore(name)
  local saved = stored()
  if not saved or saved[name] == nil then return end
  if getCvar(name) == "1" then setCvar(name, saved[name]) end
  saved[name] = nil
  if not next(saved) then RF.Profile.GetDB().timersCvars = nil end
end

-- ---- Hiding Blizzard's displays (by transparency, never by removing them) ----

local function views()
  local timeline = _G.EncounterTimeline
  if not timeline then return nil end
  return timeline.TrackView, timeline.TimerView
end

local function fade(view)
  if not view or not view.SetAlpha then return end
  if hidden.alpha[view] == nil then
    local ok, alpha = pcall(view.GetAlpha, view)
    hidden.alpha[view] = ok and alpha or 1
  end
  pcall(view.SetAlpha, view, 0)
end

-- Faded isn't gone: under the mouse, each timer on it would still show its tooltip.
local FRAME_ADDED = "EncounterTimeline.OnEventFrameAcquired"
local quiet = setmetatable({}, { __mode = "k" }) -- the timers we took the mouse from
local watching = false

local function setMouse(timer, on)
  local fn = type(timer) == "table" and timer.SetMouseMotionEnabled
  if type(fn) ~= "function" then return end
  if type(InCombatLockdown) == "function" and InCombatLockdown() and answer(timer, "IsProtected", timer) ~= false then
    return -- not ours to touch in combat
  end
  if pcall(fn, timer, on) then quiet[timer] = not on or nil end
end

-- Blizzard hands the same few frames out again and again, also after we stopped hiding.
local function timerAdded(_, view, timer)
  local track, timers = views()
  if view ~= track and view ~= timers then return end
  if hidden then
    setMouse(timer, false)
  elseif quiet[timer] then
    setMouse(timer, true)
  end
end

local function hush(view)
  local registry = _G.EventRegistry
  if not watching and type(registry) == "table" and type(registry.RegisterCallback) == "function" then
    watching = pcall(registry.RegisterCallback, registry, FRAME_ADDED, timerAdded, Native)
  end
  local each = view and view.EnumerateEventFrames
  if type(each) ~= "function" then return end
  pcall(function()
    for timer in each(view) do setMouse(timer, false) end
  end)
end

local function fadeTimeline()
  local track, timer = views()
  fade(track)
  fade(timer)
  hush(track)
  hush(timer)
end

local function applyHiding()
  fadeTimeline()
  local api = _G.C_EncounterWarnings
  call(api, "SetPlayCustomSoundsWhenHidden", true)
  call(api, "SetWarningsShown", false)
end

-- What was there is also saved: after a crash nothing else remembers it.
local function restoreWarnings()
  local db = RF.Profile.GetDB()
  local was = hidden and not hidden.early and hidden or db.timersWarnings
  if type(was) ~= "table" then return end
  local api = _G.C_EncounterWarnings
  local sounded = call(api, "SetPlayCustomSoundsWhenHidden", was.sounds == true)
  local shown = call(api, "SetWarningsShown", was.shown ~= false)
  -- A failed restore keeps the saved copy, to be tried again.
  if sounded and shown then db.timersWarnings = nil end
end

local function show()
  restoreWarnings()
  if not hidden then return end
  for view, alpha in pairs(hidden.alpha) do pcall(view.SetAlpha, view, alpha) end
  hidden = nil
  for timer in pairs(quiet) do setMouse(timer, true) end
end

function Native.IsHidingWarnings()
  return hidden ~= nil and not hidden.early
end

-- ---- Leaving the game --------------------------------------------------------

-- The parts of a color or sound that SavedVariables can hold, or false.
local function plain(before)
  if type(before) ~= "table" then return false end
  if before.file then
    if RF.IsSecret(before.file) or RF.IsSecret(before.channel) or RF.IsSecret(before.volume) then return false end
    return { file = before.file, channel = before.channel, volume = before.volume }
  end
  local r, g, b = RF.SafeNumber(before.r), RF.SafeNumber(before.g), RF.SafeNumber(before.b)
  return r and g and b and { r = r, g = g, b = b, a = RF.SafeNumber(before.a, 1) } or false
end

--- Blizzard may keep what we set over a /reload, and after it BigWigs may be on or
--- we may be gone, so it all goes back now. What can't, as in a fight, is saved for
--- the next time we run.
local function leave()
  restoreWarnings()
  local calm, left = not inFight(), nil
  for what, set in pairs({ EventColor = colors, EventSound = sounds }) do
    for key, mine in pairs(set) do
      if calm and call(_G.C_EncounterEvents, "Set" .. what, math.floor(key / 4), key % 4, mine.before) then
        set[key] = nil
      else
        left = left or {}
        left[what] = left[what] or {}
        left[what][key] = plain(mine.before)
      end
    end
  end
  RF.Profile.GetDB().timersEvents = left
end

-- Take over what the last session could not put back.
local function adopt()
  local db = RF.Profile.GetDB()
  local left = db.timersEvents
  if left == nil then return end
  db.timersEvents = nil
  for what, set in pairs({ EventColor = colors, EventSound = sounds }) do
    local list = type(left) == "table" and left[what]
    for key, before in pairs(type(list) == "table" and list or {}) do
      if type(key) == "number" and not set[key] then
        if type(before) ~= "table" then
          before = nil
        elseif not before.file then
          before = colorOf(before.r, before.g, before.b, before.a)
        end
        set[key] = { before = before }
      end
    end
  end
end

-- ---- One path ----------------------------------------------------------------

local function listen(event, on)
  if not frame then
    if not on or type(CreateFrame) ~= "function" then return end
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", function(_, name)
      -- Update hides again, and in a fight waits for its end.
      if name == "PLAYER_REGEN_ENABLED" then
        if pending then Native.Update() end
      elseif hidden then
        Native.Update()
      end
    end)
  end
  if on then
    pcall(frame.RegisterEvent, frame, event)
  else
    pcall(frame.UnregisterEvent, frame, event)
  end
end

local function hideEvents(on)
  for i = 1, #HIDE_EVENTS do listen(HIDE_EVENTS[i], on) end
end

--- Bring Blizzard's side in line with the switch and the choices. In a fight it
--- waits for the end. `more`: the next slice of the same change.
function Native.Update(more)
  if slicer then slicer:Hide() end
  if more ~= true then refused = {} end
  adopt()
  local active = Timers.IsOn() and not Timers.HasBossMod()
  if not active and not (next(colors) or next(sounds) or hidden or stored() or RF.Profile.GetDB().timersWarnings) then
    pending = false
    listen("PLAYER_REGEN_ENABLED", false)
    return
  end
  local hide = active and RF.Profile.Get("timers.hideBlizzard") == true
  if inFight() then
    pending = true
    listen("PLAYER_REGEN_ENABLED", true)
    -- After a /reload in a fight its timers would be there twice. The game lets addons
    -- change transparency in combat; the rest waits.
    if hide and (not hidden or hidden.early) then
      hidden = hidden or { alpha = {}, early = true }
      fadeTimeline()
      hideEvents(true)
    end
    return
  end
  pending = false
  listen("PLAYER_REGEN_ENABLED", false)

  local wantColors, wantSounds = {}, {}
  if active then wantColors, wantSounds = wanted(hide) end
  local budget = sync(colors, wantColors, "EventColor", PER_FRAME)
  if budget >= 0 then budget = sync(sounds, wantSounds, "EventSound", budget) end
  if budget < 0 then later() end

  if active then raise("combatWarningsEnabled") else restore("combatWarningsEnabled") end
  if hide then
    raise("encounterTimelineEnabled")
    raise("encounterWarningsEnabled")
    local db = RF.Profile.GetDB()
    if not hidden or hidden.early then
      local api, was = _G.C_EncounterWarnings, db.timersWarnings
      -- A saved copy means the switches still read as we left them.
      if type(was) ~= "table" then
        was = { sounds = answer(api, "GetPlayCustomSoundsWhenHidden"), shown = answer(api, "GetWarningsShown") }
      end
      hidden = { alpha = hidden and hidden.alpha or {}, sounds = was.sounds, shown = was.shown }
    end
    db.timersWarnings = { sounds = hidden.sounds, shown = hidden.shown }
    applyHiding()
  else
    show()
    restore("encounterTimelineEnabled")
    restore("encounterWarningsEnabled")
  end
  hideEvents(hide)
end

function Native.ResetForTests()
  bySpell, byName, pending = nil, nil, false
  mild, colors, sounds = {}, {}, {}
  if slicer then slicer:Hide() end
end

--- Switched off. `Update` sees that and undoes everything of ours.
function Native.Release()
  Native.Update()
end

RF.RegisterCallback("ENCOUNTER_STARTED", Native, function()
  if hidden then Native.Update() end -- marks it to be hidden again after the fight
end)
RF.RegisterCallback("ENCOUNTER_ENDED", Native, function()
  if pending then Native.Update() end
end)
RF.RegisterCallback("CORE_LOGOUT", Native, leave)
