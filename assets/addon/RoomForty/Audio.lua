-- [RoomForty] Unified Audio Engine (Wave 6.1a — Midnight 12.1.7).
--
-- Probe-verified constraints (samples/probe-12.1.7-town.lua §6.1):
--   * Back-to-back C_VoiceChat.SpeakText calls overlap concurrently on 12.1.7
--     (neither queued nor interrupted by Blizzard). We therefore maintain our
--     own FIFO TTS queue keyed on VOICE_CHAT_TTS_PLAYBACK_FINISHED / FAILED
--     with a safety timeout fallback.
--   * Audio resolution order: LSM static .ogg pack > Native TTS > Sound fallback
--     (flippable via `audio.ttsOverSound` setting).
--   * Combat Dialogue / SFX muter cleanly restores original CVar state on
--     encounter end or logout.

local RF = _G.RoomForty
local Audio = {}
RF.Audio = Audio

Audio.AURA_SOUND_MAX_SECONDS = 5.0 -- Midnight 12.1.5 C_UnitAuras.AddAuraSound cutoff

local ttsQueue = {}
local ttsSpeaking = false
local ttsActiveUtterance = nil
local ttsWatchdogToken = 0
local savedCvars = nil

local function getSetting(key, fallback)
  if RF.Profile and RF.Profile.Get then
    local v = RF.Profile.Get(key)
    if v ~= nil then
      return v
    end
  end
  return fallback
end

function Audio.IsAudioAllowed(moduleName)
  if not getSetting("audio.enabled", true) then
    return false
  end
  if moduleName and getSetting("modules." .. moduleName .. ".muted", false) then
    return false
  end
  return true
end

function Audio.GetChannel()
  return getSetting("audio.channel", "Master")
end

-- ---- Sequential TTS Queue (zero overlap on 12.1.7) -------------------------

local function pumpTTS()
  if ttsSpeaking then
    return false
  end
  if #ttsQueue == 0 then
    return false
  end
  local item = table.remove(ttsQueue, 1)
  if not item or type(item.text) ~= "string" or item.text == "" then
    return pumpTTS()
  end
  ttsSpeaking = true
  ttsActiveUtterance = item
  ttsWatchdogToken = ttsWatchdogToken + 1
  local token = ttsWatchdogToken

  local voiceId = tonumber(getSetting("audio.ttsVoiceId", 0)) or 0
  local rate = tonumber(getSetting("audio.ttsRate", 0)) or 0
  local volume = tonumber(getSetting("audio.ttsVolume", 100)) or 100
  local dest = (Enum and Enum.VoiceTtsDestination and Enum.VoiceTtsDestination.LocalPlayback) or 0

  local spoke = false
  if type(C_VoiceChat) == "table" and type(C_VoiceChat.SpeakText) == "function" then
    local ok = pcall(C_VoiceChat.SpeakText, voiceId, item.text, dest, rate, volume)
    spoke = ok == true
  end

  if not spoke then
    -- Fallback in headless/no-TTS environments: mark finished cleanly.
    ttsSpeaking = false
    ttsActiveUtterance = nil
    return false
  end

  -- Safety watchdog so a missed playback-finished event can never wedge the queue.
  if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(6.0, function()
      if ttsSpeaking and ttsWatchdogToken == token then
        Audio.OnTTSFinished()
      end
    end)
  end
  return true
end

function Audio.Speak(text, opts)
  opts = opts or {}
  if not Audio.IsAudioAllowed(opts.module) then
    return false
  end
  if not getSetting("audio.ttsEnabled", true) then
    return false
  end
  local clean = RF.Trim(tostring(text or ""))
  if clean == "" then
    return false
  end
  -- Cap queue depth so stale raid callouts never pile up.
  if #ttsQueue >= 8 then
    table.remove(ttsQueue, 1)
  end
  if opts.priority then
    table.insert(ttsQueue, 1, { text = clean, module = opts.module })
  else
    ttsQueue[#ttsQueue + 1] = { text = clean, module = opts.module }
  end
  if not ttsSpeaking then
    return pumpTTS()
  end
  return true
end

function Audio.OnTTSFinished()
  ttsSpeaking = false
  ttsActiveUtterance = nil
  if #ttsQueue > 0 then
    pumpTTS()
  end
end

function Audio.ClearTTSQueue()
  ttsQueue = {}
  ttsSpeaking = false
  ttsActiveUtterance = nil
  if type(C_VoiceChat) == "table" and type(C_VoiceChat.StopSpeakingText) == "function" then
    pcall(C_VoiceChat.StopSpeakingText)
  end
end

function Audio.GetTTSState()
  return {
    speaking = ttsSpeaking,
    active = ttsActiveUtterance and ttsActiveUtterance.text or nil,
    queued = #ttsQueue,
  }
end

-- ---- Sound & OGG Pack Player (OGG > TTS > Sound pipeline) ------------------

function Audio.PlayFile(pathOrId, moduleName)
  if not Audio.IsAudioAllowed(moduleName) then
    return false
  end
  local ch = Audio.GetChannel()
  if type(pathOrId) == "number" then
    if type(PlaySound) == "function" then
      local ok = pcall(PlaySound, pathOrId, ch)
      return ok == true
    end
    return false
  end
  if type(pathOrId) == "string" and pathOrId ~= "" then
    if type(PlaySoundFile) == "function" then
      local ok = pcall(PlaySoundFile, pathOrId, ch)
      return ok == true
    end
  end
  return false
end

--- Resolve and play a reminder cue using `OGG > TTS > Sound` (or `TTS > OGG`
--- when `audio.ttsOverSound` is enabled). Returns the chosen mode:
--- `"ogg"`, `"tts"`, `"sound"`, or `nil`.
function Audio.PlayCue(opts)
  opts = opts or {}
  if not Audio.IsAudioAllowed(opts.module) then
    return nil
  end
  local ttsFirst = getSetting("audio.ttsOverSound", false)
  local oggPath = nil
  if type(opts.soundPath) == "string" and opts.soundPath ~= "" then
    oggPath = opts.soundPath
  elseif type(opts.soundName) == "string" and opts.soundName ~= "" and RF.Theme then
    oggPath = RF.Theme.FetchSound(opts.soundName)
  end

  local function tryOgg()
    if oggPath and Audio.PlayFile(oggPath, opts.module) then
      return "ogg"
    end
    return nil
  end

  local function tryTTS()
    if type(opts.ttsText) == "string" and RF.Trim(opts.ttsText) ~= "" then
      if Audio.Speak(opts.ttsText, { module = opts.module, priority = opts.priority }) then
        return "tts"
      end
    end
    return nil
  end

  local function tryFallbackSound()
    local fallbackId = opts.fallbackSoundId or (SOUNDKIT and SOUNDKIT.RAID_WARNING) or 8959
    if Audio.PlayFile(fallbackId, opts.module) then
      return "sound"
    end
    return nil
  end

  if ttsFirst then
    return tryTTS() or tryOgg() or tryFallbackSound()
  end
  return tryOgg() or tryTTS() or tryFallbackSound()
end

function Audio.PlayCountdownTick(sec, moduleName)
  if not getSetting("audio.countdownEnabled", true) then
    return nil
  end
  local n = tonumber(sec)
  if not n or n < 1 or n > 10 then
    return nil
  end
  local packSound = RF.Theme and RF.Theme.FetchSound("RF Countdown " .. tostring(n))
  return Audio.PlayCue({
    module = moduleName,
    soundPath = packSound,
    ttsText = tostring(n),
    priority = true,
  })
end

--- Helper for UI pickers: returns true when a sound exceeds Midnight 12.1.5's
--- 5.0-second C_UnitAuras.AddAuraSound cutoff.
function Audio.ExceedsAuraSoundLimit(durationSeconds)
  local d = tonumber(durationSeconds)
  return d ~= nil and d > Audio.AURA_SOUND_MAX_SECONDS
end

-- ---- Combat Dialogue & SFX Muter (preserves TTS clarity) -------------------

function Audio.ApplyCombatMute()
  local muteDialog = getSetting("audio.muteDialogueInCombat", false)
  local muteSfx = getSetting("audio.muteSfxInCombat", false)
  if not muteDialog and not muteSfx then
    return false
  end
  if type(GetCVar) ~= "function" or type(SetCVar) ~= "function" then
    return false
  end
  if not savedCvars then
    savedCvars = {
      dialog = GetCVar("Sound_EnableDialog"),
      sfx = GetCVar("Sound_EnableSFX"),
    }
  end
  if muteDialog then
    pcall(SetCVar, "Sound_EnableDialog", "0")
  end
  if muteSfx then
    pcall(SetCVar, "Sound_EnableSFX", "0")
  end
  return true
end

function Audio.RestoreCombatMute()
  if not savedCvars then
    return false
  end
  if type(SetCVar) == "function" then
    if savedCvars.dialog ~= nil then
      pcall(SetCVar, "Sound_EnableDialog", savedCvars.dialog)
    end
    if savedCvars.sfx ~= nil then
      pcall(SetCVar, "Sound_EnableSFX", savedCvars.sfx)
    end
  end
  savedCvars = nil
  return true
end

function Audio.ResetForTests()
  ttsQueue = {}
  ttsSpeaking = false
  ttsActiveUtterance = nil
  ttsWatchdogToken = 0
  savedCvars = nil
end

-- ---- Live WoW Event Registration -------------------------------------------

if RF.IsWoW then
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("VOICE_CHAT_TTS_PLAYBACK_FINISHED")
  frame:RegisterEvent("VOICE_CHAT_TTS_PLAYBACK_FAILED")
  frame:RegisterEvent("ENCOUNTER_START")
  frame:RegisterEvent("ENCOUNTER_END")
  frame:RegisterEvent("PLAYER_LOGOUT")
  frame:SetScript("OnEvent", function(_, event)
    if event == "VOICE_CHAT_TTS_PLAYBACK_FINISHED" or event == "VOICE_CHAT_TTS_PLAYBACK_FAILED" then
      Audio.OnTTSFinished()
    elseif event == "ENCOUNTER_START" then
      Audio.ApplyCombatMute()
    elseif event == "ENCOUNTER_END" or event == "PLAYER_LOGOUT" then
      Audio.RestoreCombatMute()
      if event == "ENCOUNTER_END" then
        Audio.ClearTTSQueue()
      end
    end
  end)
end

return Audio
