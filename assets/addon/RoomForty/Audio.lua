-- [RoomForty] Unified Audio Engine (Wave 6.1a — Midnight 12.1.7).
--
-- Probe-verified constraints (samples/probe-12.1.7-town.lua §6.1):
--   * Back-to-back C_VoiceChat.SpeakText calls overlap concurrently on 12.1.7
--     (neither queued nor interrupted by Blizzard). We therefore maintain our
--     own FIFO TTS queue keyed on VOICE_CHAT_TTS_PLAYBACK_FINISHED / FAILED
--     with a safety timeout fallback.
--   * Speech starts ~0.25s after SpeakText and a four-word callout lasts ~2s, so
--     countdown numbers can't share that queue: they are spoken on time or not at all.
--   * Audio resolution order: the line's own sound > its callout > Sound fallback
--     (flippable via `audio.ttsOverSound` setting). A callout is Windows speech, or our
--     voice clip where the raider chose the Toolkit voice (`audio.voice`).
--   * Combat Dialogue / SFX muter cleanly restores original CVar state on
--     encounter end or logout.

local RF = _G.RoomForty
local Audio = {}
RF.Audio = Audio

Audio.AURA_SOUND_MAX_SECONDS = 5.0 -- Midnight 12.1.5 C_UnitAuras.AddAuraSound cutoff

local ttsQueue = {}
local ttsSpeaking = false
local ttsActiveUtterance = nil
local ttsActiveUtteranceId = nil
local ttsAwaitingStart = false
local ttsWatchdogToken = 0
-- SpeakText calls whose STARTED event hasn't arrived yet, oldest first (STARTED events
-- arrive in call order). Tells a countdown number's events from a callout's.
local pendingStarts = {}
-- Our recorded numbers last this long, and a callout that comes in between waits.
local numberEndsAt = 0
local numberHandle = nil
local waitingForNumber = false
local numberWaitToken = 0 -- a stop makes the wait that ran then a stale one
local savedCvars = nil
local mutedSoundFiles = nil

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

-- A callout still waiting after this long would describe a moment that has passed.
local TTS_STALE_SECONDS = 4
local PENDING_START_SECONDS = 1
local COUNTDOWN_SPEECH_LEAD = 0.25
-- Another module's numbers stay quiet this long after one of a reminder's.
local REMINDER_COUNTDOWN_HOLD = 1.5
local reminderCountedAt = nil

-- Numbers whose STARTED event never came would otherwise pile up.
local function dropExpiredStarts()
  local now = RF.Now()
  while pendingStarts[1] and pendingStarts[1].kind == "countdown" and now - pendingStarts[1].at > PENDING_START_SECONDS do
    table.remove(pendingStarts, 1)
  end
end

local function speakNow(text, kind)
  if type(C_VoiceChat) ~= "table" or type(C_VoiceChat.SpeakText) ~= "function" then
    return false
  end
  local voiceId = tonumber(getSetting("audio.ttsVoiceId", 0)) or 0
  local rate = tonumber(getSetting("audio.ttsRate", 0)) or 0
  local volume = tonumber(getSetting("audio.ttsVolume", 100)) or 100
  dropExpiredStarts()
  local pending = { kind = kind, at = RF.Now() }
  pendingStarts[#pendingStarts + 1] = pending
  -- Retail 12.0+ / 12.1.7 signature: (voiceID, text, rate, volume[, overlap]).
  -- `destination` was removed in 12.0.0. Overlap is on because our own queue already
  -- keeps callouts apart, and a callout must not wait for a number's trailing silence.
  if pcall(C_VoiceChat.SpeakText, voiceId, text, rate, volume, true) then
    return true
  end
  for i = #pendingStarts, 1, -1 do
    if pendingStarts[i] == pending then
      table.remove(pendingStarts, i)
    end
  end
  return false
end

--- Kind of the oldest SpeakText call still waiting for its STARTED (or FAILED) event.
local function takePendingStart()
  dropExpiredStarts()
  local pending = table.remove(pendingStarts, 1)
  return pending and pending.kind
end

-- Silence between a clip and what waits behind it.
local CLIP_GAP = 0.05

--- The recorded clip for a queued callout: the one picked for it, or with the Toolkit
--- voice on, the one that says the same.
local function clipFor(item)
  if item.clip then
    return item.clip
  end
  if getSetting("audio.voice", "windows") == "toolkit" and RF.Sounds then
    return RF.Sounds.ClipFor(item.text)
  end
  return nil
end

local function stopActive(active)
  if active and active.playing then
    if active.handle and type(StopSound) == "function" then
      pcall(StopSound, active.handle)
    end
  elseif type(C_VoiceChat) == "table" and type(C_VoiceChat.StopSpeakingText) == "function" then
    pcall(C_VoiceChat.StopSpeakingText)
  end
end

local advanceTTSQueue, pumpTTS

--- Play the active callout from its clip. A clip has no events of its own, so its length
--- says when the next callout may start.
local function playClip(item, token)
  local clip = clipFor(item)
  if not clip or type(C_Timer) ~= "table" or type(C_Timer.After) ~= "function" then
    return false
  end
  -- No handle: the file is missing, or the game's sound is off while speech still works.
  local played, handle = Audio.PlayFile(clip.path, item.module, false)
  if not played or not handle then
    return false
  end
  item.playing, item.handle = true, handle
  ttsAwaitingStart = false
  C_Timer.After(clip.seconds + CLIP_GAP, function()
    if ttsSpeaking and ttsWatchdogToken == token then
      advanceTTSQueue()
    end
  end)
  return true
end

function pumpTTS()
  if ttsSpeaking then
    return false
  end
  if #ttsQueue == 0 then
    return false
  end
  if waitingForNumber then
    return true
  end
  local wait = numberEndsAt - RF.Now()
  if wait > 0 and wait < 2 and type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    waitingForNumber = true
    numberWaitToken = numberWaitToken + 1
    local token = numberWaitToken
    C_Timer.After(wait, function()
      if token ~= numberWaitToken then
        return
      end
      waitingForNumber = false
      numberEndsAt = 0
      pumpTTS()
    end)
    return true
  end
  local item = table.remove(ttsQueue, 1)
  if not item or type(item.text) ~= "string" or item.text == "" or RF.Now() - item.at > TTS_STALE_SECONDS then
    return pumpTTS()
  end
  ttsSpeaking = true
  ttsActiveUtterance = item
  ttsActiveUtteranceId = nil
  ttsAwaitingStart = true
  ttsWatchdogToken = ttsWatchdogToken + 1
  local token = ttsWatchdogToken

  if playClip(item, token) then
    return true
  end
  -- A picked clip that won't play is read out, unless callouts are off.
  local readOut = getSetting("audio.ttsEnabled", true)
  if not (readOut and speakNow(item.text, "callout")) then
    -- Fallback in headless/no-TTS environments: mark finished cleanly.
    ttsSpeaking = false
    ttsActiveUtterance = nil
    ttsActiveUtteranceId = nil
    ttsAwaitingStart = false
    return not readOut and pumpTTS()
  end

  -- Safety watchdog so a missed playback-finished event can never wedge the queue.
  if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(6.0, function()
      if ttsSpeaking and ttsWatchdogToken == token then
        Audio.OnTTSFinished(nil)
      end
    end)
  end
  return true
end

--- Say a callout, or wait for its turn. `opts.clip` is a clip the raider picked as the
--- line's sound: it plays with spoken callouts turned off too.
function Audio.Speak(text, opts)
  opts = opts or {}
  if not Audio.IsAudioAllowed(opts.module) then
    return false
  end
  if not opts.clip and not getSetting("audio.ttsEnabled", true) then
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
  local entry = { text = clean, module = opts.module, priority = opts.priority == true, owner = opts.owner, clip = opts.clip, at = RF.Now() }
  if entry.priority then
    -- Maintain FIFO order within the priority lane (ahead of normal callouts).
    local insertAt = 1
    while insertAt <= #ttsQueue and ttsQueue[insertAt].priority do
      insertAt = insertAt + 1
    end
    table.insert(ttsQueue, insertAt, entry)
  else
    ttsQueue[#ttsQueue + 1] = entry
  end
  if not ttsSpeaking then
    return pumpTTS()
  end
  return true
end

function Audio.OnTTSStarted(utteranceId)
  if takePendingStart() == "countdown" then
    return
  end
  if not ttsSpeaking or not ttsAwaitingStart then
    return
  end
  if utteranceId ~= nil and not RF.IsSecret(utteranceId) then
    ttsActiveUtteranceId = utteranceId
    ttsAwaitingStart = false
  end
end

-- Nothing of ours is being said any more.
local function forgetActive()
  ttsSpeaking = false
  ttsActiveUtterance = nil
  ttsActiveUtteranceId = nil
  ttsAwaitingStart = false
  -- A callout whose STARTED event never came must not claim a later one.
  for i = #pendingStarts, 1, -1 do
    if pendingStarts[i].kind == "callout" then
      table.remove(pendingStarts, i)
    end
  end
end

function advanceTTSQueue()
  forgetActive()
  if #ttsQueue > 0 then
    pumpTTS()
  end
end

function Audio.OnTTSFinished(utteranceId)
  -- Speech events say nothing about a clip: they are another addon's.
  if not ttsSpeaking or ttsActiveUtterance.playing then
    return
  end
  -- Ignore another addon's FINISHED event that fires before our own STARTED arrives (F5).
  -- Watchdog timeouts pass nil so they still recover cleanly.
  if ttsAwaitingStart and utteranceId ~= nil and not RF.IsSecret(utteranceId) then
    return
  end
  -- Ignore playback events from other addons (NSRT/BigWigs) when we captured our own utteranceId.
  if utteranceId ~= nil and not RF.IsSecret(utteranceId) and ttsActiveUtteranceId ~= nil then
    if utteranceId ~= ttsActiveUtteranceId then
      return
    end
  end
  advanceTTSQueue()
end

function Audio.OnTTSFailed()
  -- A failed countdown number never held the queue.
  if takePendingStart() == "countdown" then
    return
  end
  if not ttsSpeaking or ttsActiveUtterance.playing then
    return
  end
  -- VOICE_CHAT_TTS_PLAYBACK_FAILED fires without a prior STARTED event (and its
  -- arg1 is a status code, not an utteranceId), so always advance the queue (C2).
  advanceTTSQueue()
end

function Audio.ClearTTSQueue()
  local active = ttsActiveUtterance
  ttsQueue = {}
  pendingStarts = {}
  ttsSpeaking = false
  ttsActiveUtterance = nil
  ttsActiveUtteranceId = nil
  ttsAwaitingStart = false
  stopActive(active)
  if numberHandle and numberEndsAt > RF.Now() and type(StopSound) == "function" then
    pcall(StopSound, numberHandle)
  end
  numberEndsAt, numberHandle = 0, nil
  waitingForNumber = false
  numberWaitToken = numberWaitToken + 1
end

--- True while something spoken with `opts.owner` is being said or waits its turn.
function Audio.HasSpeech(owner)
  if ttsSpeaking and ttsActiveUtterance and ttsActiveUtterance.owner == owner then
    return true
  end
  for i = 1, #ttsQueue do
    if ttsQueue[i].owner == owner then
      return true
    end
  end
  return false
end

--- Stop only what was spoken with `opts.owner`. Everyone else's callouts stay, and
--- one that waited behind it is said now.
function Audio.StopSpeech(owner)
  if owner == nil then
    return
  end
  for i = #ttsQueue, 1, -1 do
    if ttsQueue[i].owner == owner then
      table.remove(ttsQueue, i)
    end
  end
  if ttsSpeaking and ttsActiveUtterance and ttsActiveUtterance.owner == owner then
    -- Forget it first: its FINISHED or FAILED may come from inside the stop call, and
    -- must not advance the queue a second time.
    local stopped = ttsActiveUtterance
    forgetActive()
    stopActive(stopped)
    pumpTTS()
  end
end

function Audio.GetTTSState()
  return {
    speaking = ttsSpeaking,
    active = ttsActiveUtterance and ttsActiveUtterance.text or nil,
    utteranceId = ttsActiveUtteranceId,
    queued = #ttsQueue,
    pendingStarts = #pendingStarts,
  }
end

-- ---- Sound & OGG Pack Player (OGG > TTS > Sound pipeline) ------------------

--- Play a sound file (path or FileDataID) or, when `isSoundKit` is true, a SOUNDKIT ID.
--- Without `isSoundKit`, a number is taken as a SOUNDKIT ID (the fallback IDs).
--- Returns whether it plays and then its sound handle, for `StopSound`.
function Audio.PlayFile(pathOrId, moduleName, isSoundKit)
  if not Audio.IsAudioAllowed(moduleName) then
    return false
  end
  local ch = Audio.GetChannel()
  if isSoundKit == nil then
    isSoundKit = type(pathOrId) == "number"
  end
  if isSoundKit and type(pathOrId) == "number" then
    if type(PlaySound) == "function" then
      local ok, willPlay, handle = pcall(PlaySound, pathOrId, ch)
      local played = ok == true and willPlay ~= false
      return played, played and handle or nil
    end
    return false
  end
  if (type(pathOrId) == "string" and pathOrId ~= "") or type(pathOrId) == "number" then
    if type(PlaySoundFile) == "function" then
      local ok, willPlay, handle = pcall(PlaySoundFile, pathOrId, ch)
      local played = ok == true and willPlay ~= false
      return played, played and handle or nil
    end
  end
  return false
end

--- Resolve and play a reminder cue using `OGG > TTS > Sound` (or `TTS > OGG`
--- when `audio.ttsOverSound` is enabled). Returns the chosen mode:
--- `"ogg"`, `"tts"` (speech, or one of our voice clips), `"sound"`, or `nil`, and the
--- sound handle when a sound plays.
function Audio.PlayCue(opts)
  opts = opts or {}
  if not Audio.IsAudioAllowed(opts.module) then
    return nil
  end
  local ttsFirst = getSetting("audio.ttsOverSound", false)
  local oggPath, oggIsKit = nil, nil
  -- A voice clip is something said: it waits its turn with the other callouts.
  local clip = RF.Sounds and not opts.soundPath and RF.Sounds.VoiceClip(opts.soundName)
  if type(opts.soundPath) == "string" and opts.soundPath ~= "" then
    oggPath = opts.soundPath
  elseif type(opts.soundName) == "string" and opts.soundName ~= "" and RF.Theme then
    oggPath, oggIsKit = RF.Theme.FetchSound(opts.soundName)
  end

  local handle -- of the sound, when that is what plays

  local function tryFile(path, isKit, mode)
    local played, id = Audio.PlayFile(path, opts.module, isKit)
    if played then
      handle = id
      return mode
    end
    return nil
  end

  local function tryOgg()
    if clip then
      return Audio.Speak(clip.text, { module = opts.module, priority = opts.priority, owner = opts.owner, clip = clip })
        and "tts" or nil
    end
    return oggPath and tryFile(oggPath, oggIsKit, "ogg") or nil
  end

  local function tryTTS()
    if opts.ttsDisabled == true then
      return nil
    end
    if type(opts.ttsText) == "string" and RF.Trim(opts.ttsText) ~= "" then
      if Audio.Speak(opts.ttsText, { module = opts.module, priority = opts.priority, owner = opts.owner }) then
        return "tts"
      end
    end
    return nil
  end

  local function tryFallbackSound()
    if opts.noFallback == true then
      return nil -- the raider chose no sound
    end
    local fallbackId = opts.fallbackSoundId or (SOUNDKIT and SOUNDKIT.RAID_WARNING) or 8959
    return tryFile(fallbackId, nil, "sound")
  end

  local mode
  if ttsFirst and not clip then -- a clip is a voice already
    mode = tryTTS() or tryOgg() or tryFallbackSound()
  else
    mode = tryOgg() or tryTTS() or tryFallbackSound()
  end
  return mode, handle
end

--- Sound pack file for a number, or nil when it should be spoken.
local function countdownSound(n)
  -- Ours always count; the setting is about another addon's numbers.
  local clip = RF.Sounds and RF.Sounds.Number(n)
  if clip then
    return clip.path, false
  end
  if getSetting("audio.ttsOverSound", false) and getSetting("audio.ttsEnabled", true) then
    return nil
  end
  if not RF.Theme then
    return nil
  end
  return RF.Theme.FetchSound("RF Countdown " .. tostring(n))
end

-- The engine asks for the lead 20 times a second, and looking for the sound isn't free.
local countdownLead = nil
local watchedMedia = nil

local function forgetCountdownLead()
  countdownLead = nil
end

RF.RegisterCallback("SETTING_CHANGED", Audio, forgetCountdownLead)
RF.RegisterCallback("PROFILE_CHANGED", Audio, forgetCountdownLead)

-- A sound pack may register its numbers after the lead was first asked for.
local function watchNewSounds()
  local ok, lsm = pcall(_G.LibStub, "LibSharedMedia-3.0", true)
  if ok and lsm and lsm ~= watchedMedia and type(lsm.RegisterCallback) == "function" then
    watchedMedia = lsm
    pcall(lsm.RegisterCallback, Audio, "LibSharedMedia_Registered", forgetCountdownLead)
  end
end

--- Seconds to ask for a number early, so its speech starts on the second.
--- Sound files start at once and need none.
function Audio.GetCountdownLead()
  if not countdownLead then
    watchNewSounds()
    countdownLead = countdownSound(1) and 0 or COUNTDOWN_SPEECH_LEAD
  end
  return countdownLead
end

--- Seconds our recorded number lasts, or 0 when something else says it.
function Audio.CountdownLength(n)
  local clip = RF.Sounds and RF.Sounds.Number(n)
  return clip and clip.seconds or 0
end

--- The 0 of a countdown that was heard: a sound, never a word. It plays with the callout
--- that is due then, so it doesn't wait for speech.
function Audio.PlayCountdownEnd(moduleName)
  if not getSetting("audio.countdownEnabled", true) or not Audio.IsAudioAllowed(moduleName) then
    return nil
  end
  if moduleName ~= "Reminders" and reminderCountedAt and RF.Now() - reminderCountedAt < REMINDER_COUNTDOWN_HOLD then
    return nil
  end
  local name = getSetting("audio.countdownEnd", "None")
  local path, isKit = nil, nil
  if RF.Theme and name ~= "None" then
    path, isKit = RF.Theme.FetchSound(name)
  end
  return path and Audio.PlayFile(path, moduleName, isKit) and "ogg" or nil
end

--- Play one countdown number now. It never waits: a late number is wrong, so it is
--- skipped while a callout is being spoken.
function Audio.PlayCountdownTick(sec, moduleName)
  if not getSetting("audio.countdownEnabled", true) then
    return nil
  end
  local n = tonumber(sec)
  if not n or n < 1 or n > 10 then
    return nil
  end
  if not Audio.IsAudioAllowed(moduleName) then
    return nil
  end
  if ttsSpeaking or waitingForNumber then
    return nil -- also when a callout is next, right after the number playing now
  end
  -- Two countdowns never mix, and your own reminder wins.
  local mine = moduleName == "Reminders"
  if not mine and reminderCountedAt and RF.Now() - reminderCountedAt < REMINDER_COUNTDOWN_HOLD then
    return nil
  end
  local packSound, packIsKit = countdownSound(n)
  local mode = nil
  local length = Audio.CountdownLength(n)
  local played, handle = false, nil
  if packSound then
    played, handle = Audio.PlayFile(packSound, moduleName, packIsKit)
  end
  -- Ours without a handle isn't heard (see `playClip`): then the number is spoken.
  if played and (handle or length == 0) then
    mode = "ogg"
    numberEndsAt, numberHandle = RF.Now() + length, length > 0 and handle or nil
  elseif getSetting("audio.ttsEnabled", true) then
    mode = speakNow(tostring(n), "countdown") and "tts" or nil
  end
  if mine and mode then
    reminderCountedAt = RF.Now()
  end
  return mode
end

--- Play the "Sound file" warning before a reminder (Warning Style = sound). Sound files
--- play over speech, so unlike a countdown number it never waits for a callout.
function Audio.PlayWarningSound(moduleName)
  if not getSetting("audio.countdownEnabled", true) then
    return nil
  end
  if not Audio.IsAudioAllowed(moduleName) then
    return nil
  end
  local snd, isKit = nil, nil
  if RF.Theme then
    snd, isKit = RF.Theme.FetchSound(getSetting("audio.warnSound", "Raid Warning"))
  end
  if snd and Audio.PlayFile(snd, moduleName, isKit) then
    return "ogg"
  end
  local fallback = (SOUNDKIT and SOUNDKIT.RAID_WARNING) or 8959
  return Audio.PlayFile(fallback, moduleName) and "sound" or nil
end

--- Helper for UI pickers: returns true when a sound exceeds Midnight 12.1.5's
--- 5.0-second C_UnitAuras.AddAuraSound cutoff.
function Audio.ExceedsAuraSoundLimit(durationSeconds)
  local d = tonumber(durationSeconds)
  return d ~= nil and d > Audio.AURA_SOUND_MAX_SECONDS
end

-- ---- Combat Dialogue & SFX Muter (per-file MuteSoundFile + CVar fallback) --

--- Mute explicit sound fileDataIDs without touching Dialog CVars (GQ-7: keeps
--- 12.1.7 C_VoiceChat.SpeakText audible on the Dialog channel).
function Audio.ApplySoundFileMutes(ids)
  if type(ids) ~= "table" or #ids == 0 or type(MuteSoundFile) ~= "function" then
    return false
  end
  mutedSoundFiles = mutedSoundFiles or {}
  for i = 1, #ids do
    local fid = tonumber(ids[i])
    if fid and fid > 0 then
      pcall(MuteSoundFile, fid)
      mutedSoundFiles[#mutedSoundFiles + 1] = fid
    end
  end
  return #mutedSoundFiles > 0
end

function Audio.RestoreSoundFileMutes()
  if not mutedSoundFiles then
    return false
  end
  if type(UnmuteSoundFile) == "function" then
    for i = 1, #mutedSoundFiles do
      pcall(UnmuteSoundFile, mutedSoundFiles[i])
    end
  end
  mutedSoundFiles = nil
  return true
end

function Audio.ApplyCombatMute()
  local muteDialog = getSetting("audio.muteDialogueInCombat", false)
  local muteSfx = getSetting("audio.muteSfxInCombat", false)
  if not muteDialog and not muteSfx then
    return false
  end
  local applied = false
  -- Prefer per-file MuteSoundFile list when provided in Data.lua (preserves 12.1.7 Dialog TTS).
  if muteDialog then
    local data = RF.GetData()
    if type(data) == "table" and type(data.muteSoundFileIds) == "table" and #data.muteSoundFileIds > 0 then
      applied = Audio.ApplySoundFileMutes(data.muteSoundFileIds) or applied
      muteDialog = false
    end
  end
  if not muteDialog and not muteSfx then
    return applied
  end
  if type(GetCVar) ~= "function" or type(SetCVar) ~= "function" then
    return applied
  end
  if not savedCvars then
    savedCvars = {}
  end
  if muteDialog and savedCvars.dialog == nil then
    savedCvars.dialog = GetCVar("Sound_EnableDialog")
  end
  if muteSfx and savedCvars.sfx == nil then
    savedCvars.sfx = GetCVar("Sound_EnableSFX")
  end
  -- Persist to RoomFortyDB so a crash/DC mid-pull recovers cleanly on next login (C12).
  local db = RF.Profile and RF.Profile.GetDB()
  if type(db) == "table" then
    db.savedAudioCvars = {
      dialog = savedCvars.dialog,
      sfx = savedCvars.sfx,
    }
  end
  if muteDialog then
    pcall(SetCVar, "Sound_EnableDialog", "0")
    applied = true
  end
  if muteSfx then
    pcall(SetCVar, "Sound_EnableSFX", "0")
    applied = true
  end
  return applied
end

function Audio.RestoreCombatMute()
  local restored = Audio.RestoreSoundFileMutes()
  local db = RF.Profile and RF.Profile.GetDB()
  local snap = savedCvars or (type(db) == "table" and type(db.savedAudioCvars) == "table" and db.savedAudioCvars or nil)
  if snap and type(SetCVar) == "function" then
    if snap.dialog ~= nil then
      pcall(SetCVar, "Sound_EnableDialog", snap.dialog)
      restored = true
    end
    if snap.sfx ~= nil then
      pcall(SetCVar, "Sound_EnableSFX", snap.sfx)
      restored = true
    end
  end
  savedCvars = nil
  if type(db) == "table" then
    db.savedAudioCvars = nil
  end
  return restored
end

--- Called on PLAYER_LOGIN: if a prior session crashed mid-pull while CVars were
--- muted, restore them whenever not currently in an encounter and still "0".
function Audio.RestoreStaleCombatMute()
  if RF.EncounterInProgress() then
    return false
  end
  local db = RF.Profile and RF.Profile.GetDB()
  local snap = type(db) == "table" and db.savedAudioCvars or nil
  if type(snap) ~= "table" then
    return false
  end
  local restored = false
  if type(GetCVar) == "function" and type(SetCVar) == "function" then
    if snap.dialog ~= nil and GetCVar("Sound_EnableDialog") == "0" then
      pcall(SetCVar, "Sound_EnableDialog", snap.dialog)
      restored = true
    end
    if snap.sfx ~= nil and GetCVar("Sound_EnableSFX") == "0" then
      pcall(SetCVar, "Sound_EnableSFX", snap.sfx)
      restored = true
    end
  end
  savedCvars = nil
  db.savedAudioCvars = nil
  return restored
end

function Audio.ResetForTests()
  ttsQueue = {}
  pendingStarts = {}
  ttsSpeaking = false
  ttsActiveUtterance = nil
  ttsActiveUtteranceId = nil
  ttsAwaitingStart = false
  ttsWatchdogToken = 0
  savedCvars = nil
  mutedSoundFiles = nil
  reminderCountedAt = nil
  countdownLead = nil
  watchedMedia = nil
  numberEndsAt, numberHandle = 0, nil
  waitingForNumber = false
end

-- ---- Live WoW Event Registration -------------------------------------------

if RF.IsWoW then
  -- Also a fight left early, which sends no `ENCOUNTER_END`: the mutes must not follow the raider out.
  RF.RegisterCallback("ENCOUNTER_ENDED", Audio, function()
    Audio.RestoreCombatMute()
  end)

  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("VOICE_CHAT_TTS_PLAYBACK_STARTED")
  frame:RegisterEvent("VOICE_CHAT_TTS_PLAYBACK_FINISHED")
  frame:RegisterEvent("VOICE_CHAT_TTS_PLAYBACK_FAILED")
  frame:RegisterEvent("ENCOUNTER_START")
  frame:RegisterEvent("ENCOUNTER_END")
  frame:RegisterEvent("PLAYER_LOGOUT")
  frame:SetScript("OnEvent", function(_, event, arg1)
    if event == "PLAYER_LOGIN" then
      Audio.RestoreStaleCombatMute()
    elseif event == "VOICE_CHAT_TTS_PLAYBACK_STARTED" then
      Audio.OnTTSStarted(arg1)
    elseif event == "VOICE_CHAT_TTS_PLAYBACK_FINISHED" then
      Audio.OnTTSFinished(arg1)
    elseif event == "VOICE_CHAT_TTS_PLAYBACK_FAILED" then
      Audio.OnTTSFailed()
    elseif event == "ENCOUNTER_START" then
      forgetCountdownLead() -- also picks up a sound library loaded since it was asked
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
