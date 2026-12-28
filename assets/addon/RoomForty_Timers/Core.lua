-- [RoomForty_Timers] Module bootstrap: the one on/off path and Blizzard's timeline events.
-- Switched off, it can still listen for the recorder and for learned phase starts.

local RF = _G.RoomForty
local Timers = RF.GetModule("Timers") or RF.RegisterModule("Timers", {})
RF.Timers = Timers

local EVENTS = {
  "ENCOUNTER_TIMELINE_EVENT_ADDED",
  "ENCOUNTER_TIMELINE_EVENT_STATE_CHANGED",
  "ENCOUNTER_TIMELINE_EVENT_REMOVED",
  "ENCOUNTER_TIMELINE_EVENT_BLOCK_STATE_CHANGED",
  "ENCOUNTER_TIMELINE_EVENT_COLOR_CHANGED",
  "ENCOUNTER_WARNING",
}
-- All that collecting lengths and learned phase starts need.
local QUIET = {
  ENCOUNTER_TIMELINE_EVENT_ADDED = true,
  ENCOUNTER_TIMELINE_EVENT_STATE_CHANGED = true,
  ENCOUNTER_TIMELINE_EVENT_REMOVED = true,
}

local frame = nil
local registered = {}
local running = false -- switched on and listening
local forTest = false -- `/tk timers test blizzard` listens while switched off
local quiet = false -- collecting, or phase starts were learned

function Timers.IsOn()
  return RF.IsModuleEnabled("Timers") == true
end

function Timers.HasBossMod()
  local bus = RF.EncounterBus
  if not bus then return false end
  -- At login we are asked before the bus has hooked them; hooking twice does nothing.
  bus.HookBossMods()
  return bus.HasBossMod()
end

--- Seconds Blizzard says a timer has left, or `fallback`.
function Timers.TimeLeft(id, fallback)
  local api = _G.C_EncounterTimeline
  local fn = type(api) == "table" and api.GetEventTimeRemaining
  if type(fn) ~= "function" then return fallback end
  local ok, value = pcall(fn, id)
  if not ok then return fallback end
  return RF.SafeNumber(value, fallback)
end

local function onEvent(_, event, arg1)
  local engine = Timers.Engine
  if event == "ENCOUNTER_TIMELINE_EVENT_ADDED" then
    engine.Added(arg1)
    Timers.Recorder.Added(arg1)
    Timers.Learned.Arrived(arg1)
  elseif event == "ENCOUNTER_TIMELINE_EVENT_STATE_CHANGED" then
    engine.StateChanged(arg1)
    Timers.Recorder.StateChanged(arg1)
  elseif event == "ENCOUNTER_TIMELINE_EVENT_REMOVED" then
    engine.Removed(arg1)
    Timers.Recorder.Removed(arg1)
  elseif event == "ENCOUNTER_TIMELINE_EVENT_BLOCK_STATE_CHANGED" then
    engine.BlockChanged(arg1)
  elseif event == "ENCOUNTER_TIMELINE_EVENT_COLOR_CHANGED" then
    engine.ColorChanged(arg1)
  elseif event == "ENCOUNTER_WARNING" then
    engine.Warning(arg1)
  end
end

local function listen()
  local all = running or forTest
  if (all or quiet) and not frame then
    if type(CreateFrame) ~= "function" then return end
    frame = CreateFrame("Frame")
    frame:SetScript("OnEvent", onEvent)
  end
  if not frame then return end
  for i = 1, #EVENTS do
    local event = EVENTS[i]
    local want = all or (quiet and QUIET[event] == true)
    if want and not registered[event] then
      registered[event] = pcall(frame.RegisterEvent, frame, event)
    elseif not want and registered[event] then
      pcall(frame.UnregisterEvent, frame, event)
      registered[event] = nil
    end
  end
end

function Timers.ListenForTest(on)
  forTest = on == true
  listen()
end

--- Apply the on/off switch and the settings. Safe to call at any time.
function Timers.Refresh()
  Timers.Recorder.Apply()
  quiet = Timers.Recorder.IsOn() or Timers.Learned.ListensForPhases()
  if Timers.IsOn() then
    running = true
    listen()
    Timers.Engine.ApplySettings()
    Timers.Engine.Resync()
    if Timers.Native then Timers.Native.Update() end
  else
    -- Only what was on gets cleared: a test also runs while switched off.
    if running then
      running = false
      Timers.Engine.Clear()
    end
    listen()
    if Timers.Native then Timers.Native.Release() end
  end
end

Timers.OnEnable = Timers.Refresh
Timers.OnDisable = Timers.Refresh

RF.RegisterCallback("CORE_READY", Timers, Timers.Refresh)
RF.RegisterCallback("PROFILE_CHANGED", Timers, Timers.Refresh)
RF.RegisterCallback("SETTING_CHANGED", Timers, function(_, key)
  key = tostring(key or "")
  -- `audio.*` too: Blizzard holds our sound files with the channel we gave it.
  if string.sub(key, 1, 7) == "timers." or string.sub(key, 1, 15) == "modules.Timers."
    or string.sub(key, 1, 6) == "audio." then
    Timers.Refresh()
  end
end)
