-- [RoomForty_Reminders] The reminder editor in `/tk timeline` (6.1b part c): a
-- panel over the timeline that adds a reminder of your own or changes one line,
-- with a live preview, and saves it as one undoable step. TimelineEdit opens it
-- and does a saved edit's bookkeeping (history, rebuild, engine reload).
--
-- Your own and pasted lines can change everything the engine plays; a plan line
-- only what an override stores. Nothing is built before the first open. When the
-- window closes under a changed draft (combat, a pull timer, another boss) it is
-- kept for this session and comes back with its boss, or with the interface after
-- Alt-Z. Also the "Deleted. Undo" note that follows a delete.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Editor = {}
Reminders.TimelineEditor = Editor

local Canvas = Reminders.TimelineCanvas
local Spellbook = Reminders.TimelineSpellbook

local WIDTH, PAD, GAP = 440, 8, 4
local HEADER_H, PREVIEW_H, FOOT_H = 30, 112, 44
local FORM_W, SECTION_W = 408, 392
local FIELD_X = 96
local TIME_MAX = 3600
local NEW_LINE = { kind = "personal", absT = 0 } -- for ClampTime: only its -1:00 floor
local DURATION_MIN, DURATION_MAX = 1, 60
local EARLY_MAX = 30
local LOOP_MAX, AFTER_NOW = 10, 1.2 -- the preview's loop
local TOAST_SECONDS = 6
local SOUND_SECONDS = 5 -- Play reads "Stop" this long: the game doesn't say when a sound ends
local SPEECH = "editor" -- whose speech Play's is, so stopping it leaves the rest alone
local SECTION_HEAD = 30 -- from a fold-out's top to its first row
local CLASSES = { -- one click to a class color, in the game's order
  "WARRIOR", "PALADIN", "HUNTER", "ROGUE", "PRIEST", "DEATHKNIGHT", "SHAMAN", "MAGE", "WARLOCK", "MONK",
  "DRUID", "DEMONHUNTER", "EVOKER",
}
local STYLE_NAMES = { icontext = "Big Text + Icon", text = "Big Text", icon = "Icon", bar = "Bar", circle = "Circle" }
local STYLES = { "icontext", "text", "icon", "bar", "circle" }
-- The sound dropdown's "None" over a plan's sound: no sound's name, stored as "".
local NO_SOUND = "\1none"
Editor.NO_SOUND = NO_SOUND
-- What turns each style off in `/tk`, as Display reads it.
local GROUPS = {
  bar = { "reminders.groupBarsEnabled", "Bars are" },
  icon = { "reminders.groupIconsEnabled", "Icons are" },
  text = { "reminders.groupTextEnabled", "Big Text is" },
  icontext = { "reminders.groupTextEnabled", "Big Text is" },
  circle = { "reminders.groupCirclesEnabled", "Circles are" },
}
local REFUSED = {
  read_only = "that line is view only",
  gone = "that line was removed since",
  bad_time = "that time can't be used",
  bad_value = "a value can't be stored",
  no_bucket = "there is nowhere to store it",
}

local host -- the window's: `ui`, `state`, `above`, `below`
local ui, state
local w = {} -- our frames
local draft -- nil while closed: `{ new, ref, bossKey, plan, pasted, shared, fixed, orig, cur }`
local kept -- a changed draft put away by a close you didn't choose; never saved to disk

local function TM()
  return Reminders.TimelineModel
end

local function Edit()
  return Reminders.TimelineEdit
end

local function inCombat()
  return type(InCombatLockdown) == "function" and InCombatLockdown() == true
end

local function pullRunning()
  local bus = RF.EncounterBus and RF.EncounterBus.GetState()
  return bus ~= nil and bus.pullEndAt > RF.Now()
end

local function setting(key, fallback)
  local v = RF.Profile and RF.Profile.Get and RF.Profile.Get(key)
  if v == nil then
    return fallback
  end
  return v
end

local function copy(t)
  local out = {}
  for k, v in pairs(t) do
    out[k] = v
  end
  return out
end

-- ---- Values -------------------------------------------------------------------

--- "1:30", "1:30.5", "90" or "-0:05" in seconds (0.1 s); nil when it is none of these.
function Editor.ParseTime(s)
  local rest, sign = RF.Trim(s or ""), 1
  if string.sub(rest, 1, 1) == "-" then
    rest, sign = string.sub(rest, 2), -1
  end
  local value
  local minutes, seconds, fraction = string.match(rest, "^(%d+):(%d%d?)(%.?%d*)$")
  if minutes then
    -- One or two digits of seconds: "1:055" is a slip, not 55 s.
    if fraction == "" or string.sub(fraction, 1, 1) == "." then
      seconds = tonumber(seconds .. fraction)
      value = seconds < 60 and tonumber(minutes) * 60 + seconds or nil
    end
  elseif string.match(rest, "^%d+%.?%d*$") then
    value = tonumber(rest)
  end
  return value and sign * math.floor(value * 10 + 0.5) / 10
end

-- A character name with an optional realm. Names are letters of any script; a realm
-- may hold digits ("Area52"), an apostrophe or a hyphen.
local function badName(token)
  local name, realm = string.match(token, "^([^%-]+)%-(.+)$")
  name = name or token
  return #token > 64 * 4 or Reminders.NoteParser.CharCount(token) > 64 or string.find(name, "[%c%d%p]") ~= nil
    or (realm ~= nil and string.find((string.gsub(realm, "['%-]", "")), "[%c%p]") ~= nil)
end

--- The names in `s` (spaces or commas between them), or nil and why not.
function Editor.GlowList(s)
  local list = {}
  for token in string.gmatch(s or "", "[^%s,]+") do
    if badName(token) then
      return nil, "Not a name: " .. token
    end
    list[#list + 1] = token
  end
  local max = Reminders.NoteParser.MAX_GLOW_UNITS
  if #list > max then
    return nil, "At most " .. max .. " names"
  end
  return list
end

-- A color is kept as "rrggbb", "" for none.
local function rgbOf(hex)
  local r, g, b = string.match(hex or "", "^(%x%x)(%x%x)(%x%x)$")
  if not r then
    return nil
  end
  return { tonumber(r, 16) / 255, tonumber(g, 16) / 255, tonumber(b, 16) / 255, 1 }
end

local function hexOf(colors)
  if not colors then
    return ""
  end
  local function byte(v)
    return math.floor(math.max(0, math.min(1, tonumber(v) or 0)) * 255 + 0.5)
  end
  return string.format("%02x%02x%02x", byte(colors[1]), byte(colors[2]), byte(colors[3]))
end

local function number(v)
  v = tonumber(v)
  return v and tostring(v) or "" -- every digit: "%g" would turn a spell id into 1.2e+06
end

-- What the widgets show for a new reminder at `T`.
local function blank(T)
  return {
    time = Canvas.FormatTime(T, true), text = "", kind = "spell", spell = "", duration = "", display = "", color = "",
    spec = "", voice = true, tts = "", early = "", sound = "", countdown = "", glow = "", glowOff = false,
  }
end

-- What they show for a line: what the engine plays, "" where it uses its default.
local function valuesOf(line, model)
  local PlanMerge = Reminders.PlanMerge
  local v = blank(line.absT)
  local override = PlanMerge.GetOverride(line.bucketKey, line.id, model.db) or {}
  v.sound, v.tts = line.soundName or "", line.ttsText or ""
  if line.kind ~= "personal" then
    v.text = line.text or ""
    v.countdown = number(override.countdown)
    v.spec = override.tag or ""
    if override.soundName == "" and line.base.soundName then
      v.sound = NO_SOUND
    end
    v.glowOff = override.glowOff == true
  else
    local entry = PlanMerge.GetCustom(line.bucketKey, line.id, model.db) or {}
    v.text = override.text or entry.text or ""
    v.countdown = number(line.countdown)
    v.spec = entry.tag and tostring(entry.tag) or ""
  end
  v.kind = line.itemId and "item" or "spell"
  v.spell = number(line.spellId or line.itemId)
  v.duration, v.early = number(line.duration), number(line.ttsTimer)
  v.display = line.displayType or ""
  v.color = hexOf(line.colors)
  v.voice = not line.ttsDisabled
  v.glow = line.glowUnits and table.concat(line.glowUnits, " ") or ""
  return v
end

-- What an emptied field of a plan line goes back to, and what isn't edited here.
local function fixedOf(line)
  return {
    base = line.kind ~= "personal" and line.base or nil,
    text = line.kind ~= "personal" and not line.autoText and line.base.text or nil,
    countdown = line.base.countdown, muted = line.muted, hidden = line.hidden,
  }
end

-- "Plan's (...)" for what an emptied field of a plan line goes back to, nil when the
-- plan says nothing there and the raider's own default applies.
local function plans(field)
  local v
  if draft.plan then
    v = draft.fixed.base[field]
  end
  if v == nil then
    return nil
  end
  if field == "countdown" and v == 0 then
    v = "Off"
  elseif field == "displayType" then
    v = STYLE_NAMES[v] or v
  elseif field == "glowUnits" then
    v = table.concat(v, " ")
  elseif field == "soundName" and RF.Sounds then
    v = RF.Sounds.Label(v)
  end
  return "Plan's (" .. v .. ")"
end

-- What a line without a countdown of its own does, or `off` when it stays silent.
local function usualCountdown(off)
  local from = Reminders.Engine.DefaultCountdown()
  return from >= 1 and "from " .. from or off
end

-- The spec tag TagMatcher matches for you; "" with no spec to name.
local function mySpec()
  local id = ui.identity and tonumber(ui.identity.specId) or 0
  return id > 13 and tostring(id) or ""
end

-- Times compare as times: "0:40" is "0:40.0".
local function sameValue(key, a, b)
  if a == b then
    return true
  end
  if key ~= "time" then
    return false
  end
  local T = Editor.ParseTime(a)
  return T ~= nil and T == Editor.ParseTime(b)
end

local function dirty()
  if not draft then
    return false
  end
  for k, v in pairs(draft.cur) do
    -- Spell or item means nothing without an ID.
    local moot = k == "kind" and draft.cur.spell == draft.orig.spell and RF.Trim(v and draft.cur.spell) == ""
    if not moot and not sameValue(k, v, draft.orig[k]) then
      return true
    end
  end
  return false
end

local function currentLine()
  return draft.ref and Edit().Find(draft.ref) or nil
end

-- Why each field can't be saved. Only what you changed is judged, so a stored
-- value the editor wouldn't take doesn't block the rest.
local function validate()
  local c, errors = draft.cur, {}
  local cap, chars = TM().TEXT_CAP, Reminders.NoteParser.CharCount
  local function changed(key)
    return draft.new or not sameValue(key, c[key], draft.orig[key])
  end
  local function seconds(key, low, high)
    local s = RF.Trim(c[key])
    local n = string.match(s, "^%d+%.?%d*$") and tonumber(s)
    if changed(key) and s ~= "" and not (n and n >= low and n <= high) then
      errors[key] = low .. " to " .. high .. " seconds"
    end
  end
  if changed("time") then
    local T = Editor.ParseTime(c.time)
    if not T then
      errors.time = "Use m:ss.s, like 1:30"
    elseif T > TIME_MAX then
      errors.time = "Not after " .. Canvas.FormatTime(TIME_MAX, true)
    else
      -- Where a drag stops: -1:00, the pull, or the start of the line's phase.
      local floor = TM().ClampTime(ui.model, currentLine() or NEW_LINE, T)
      floor = math.floor(floor * 10 + 0.5) / 10 -- as it is shown and stored
      if floor > T then
        errors.time = "Not before " .. Canvas.FormatTime(floor, true)
      end
    end
  end
  local spell = RF.Trim(c.spell)
  if changed("spell") and spell ~= "" and not (string.match(spell, "^%d%d?%d?%d?%d?%d?%d?%d?%d?$") and tonumber(spell) > 0) then
    errors.spell = c.kind == "item" and "An item ID is a number" or "A spell ID is a number"
  end
  if changed("text") and chars(RF.Trim(c.text)) > cap then
    errors.text = "Max " .. cap .. " characters"
  elseif not draft.plan and (changed("text") or changed("spell")) and RF.Trim(c.text) == "" and spell == "" then
    errors.text = "Add a text, a spell or an item"
  end
  if changed("tts") and chars(RF.Trim(c.tts)) > cap then
    errors.tts = "Max " .. cap .. " characters"
  end
  seconds("duration", DURATION_MIN, DURATION_MAX)
  seconds("early", 0, EARLY_MAX)
  if changed("glow") then
    errors.glow = select(2, Editor.GlowList(c.glow))
  end
  return errors
end

--- What Save hands TimelineModel: only what you changed. `REMOVE` puts a field
--- back to its default.
local function fieldsOf()
  local c, o = draft.cur, draft.orig
  local out = {}
  local function put(key, field, value)
    if c[key] ~= o[key] then
      if value ~= nil then
        out[field] = value
      elseif not draft.new then
        out[field] = Reminders.PlanMerge.REMOVE
      end
    end
  end
  local text, tts = RF.Trim(c.text), RF.Trim(c.tts)
  local id = tonumber(RF.Trim(c.spell))
  local fixed = draft.fixed
  if draft.plan and not fixed.text and text == Canvas.SourceName(fixed.base.spellId, fixed.base.itemId) then
    text = "" -- only its spell's name: not a text of yours
  end
  put("text", "text", text ~= "" and text or nil)
  if c.kind == "item" and id and text == "" and not fixed.text then
    -- Kept with the line: a client that has never seen the item can't name it.
    local name, known = Reminders.PlanMerge.ItemName(id)
    out.text = known and name or out.text
  end
  put("tts", "ttsText", tts ~= "" and tts or nil)
  local sound = c.sound ~= "" and c.sound or nil
  put("sound", "soundName", sound == NO_SOUND and "" or sound)
  put("countdown", "countdown", tonumber(c.countdown))
  if not draft.new and not sameValue("time", c.time, o.time) then
    out.time = Editor.ParseTime(c.time)
  end
  local glow = Editor.GlowList(c.glow)
  if c.spell ~= o.spell or (c.kind ~= o.kind and id) then
    local field, other = "spellId", "itemId"
    if c.kind == "item" then
      field, other = other, field
    end
    if id then
      out[field] = id
    elseif not draft.new then
      out[field] = Reminders.PlanMerge.REMOVE
    end
    if c.kind ~= o.kind and not draft.new then
      out[other] = Reminders.PlanMerge.REMOVE
    end
  end
  put("duration", "duration", tonumber(RF.Trim(c.duration)))
  put("display", "displayType", c.display ~= "" and c.display or nil)
  put("color", "colors", rgbOf(c.color))
  put("spec", "tag", c.spec ~= "" and c.spec or nil)
  local voiceOff = (not c.voice) or nil
  if c.voice and draft.plan and fixed.base.ttsDisabled then
    voiceOff = false -- the plan has it off: "the plan's" would leave it off
  end
  put("voice", "ttsDisabled", voiceOff)
  put("early", "ttsTimer", tonumber(RF.Trim(c.early)))
  put("glow", "glowUnits", glow and #glow > 0 and glow or nil)
  put("glowOff", "glowOff", c.glowOff or nil)
  if out.glowOff == true then
    out.glowUnits = Reminders.PlanMerge.REMOVE -- names of your own go too
  end
  return out
end

-- ---- The preview ---------------------------------------------------------------

-- The spell or item, and the label, the draft (or the plan line under it) shows.
local function shown()
  local c, fixed = draft.cur, draft.fixed
  local spellId, itemId
  local id = tonumber(RF.Trim(c.spell))
  if not id and draft.plan then
    spellId, itemId = fixed.base.spellId, fixed.base.itemId
  elseif c.kind == "item" then
    itemId = id
  else
    spellId = id
  end
  local text = RF.Trim(c.text)
  if text == "" then
    text = fixed.text or Canvas.SourceName(spellId, itemId) or "Reminder"
  end
  return spellId, text, itemId
end

local function paintPreview(rem)
  local p = w.preview
  local urgent = rem <= 3 and setting("reminders.iconGlow", true) == true
  local text = RF.Preview.FormatRemaining(rem, setting("reminders.decimalsThreshold", 3))
  if p.urgent ~= urgent then
    p.urgent = urgent
    local custom = p.colors
    local col = custom or RF.Theme.GetColor(urgent and "statusRed" or "accentCyan")
    p.bar.fill:SetStatusBarColor(col[1], col[2], col[3], urgent and 0.62 or 0.48)
    col = (urgent and RF.Theme.GetColor("statusRed")) or custom or RF.Theme.GetColor("borderHairline")
    p.icon:SetBackdropBorderColor(col[1], col[2], col[3], 1)
    col = custom or RF.Theme.GetColor(urgent and "statusAmber" or "textPrimary")
    p.cell.ring:SetSwipeColor(col[1], col[2], col[3], 1)
    col = custom or RF.Theme.GetColor(urgent and "statusRed" or "textPrimary")
    p.big.label:SetTextColor(col[1], col[2], col[3], 1)
  end
  if p.mode == "bar" then
    p.bar.fill:SetValue(math.max(0, math.min(1, 1 - rem / p.lead)))
    p.bar.timer:SetText(text)
  elseif p.mode == "icon" then
    p.icon.timer:SetText(text)
  elseif p.mode == "text" or p.mode == "icontext" then
    p.big.label:SetText(p.prefix .. p.label .. "  (" .. text .. ")")
  else
    p.cell.ring:SetRemaining(math.max(rem, 0), p.lead)
    p.cell.label:SetText(RF.Widgets.FormatRingLabel(p.ringIcon, p.label, text))
  end
end

-- Is something Play started still going?
local function playing()
  if draft.speaking and not RF.Audio.HasSpeech(SPEECH) then
    draft.speaking = false
  end
  return draft.speaking or (draft.sound ~= nil and RF.Now() < draft.soundEnds)
end

local function playLabel()
  w.playBtn:SetLabel(playing() and "Stop" or "Play")
end

local function tickPreview()
  local p = w.preview
  paintPreview(p.lead - ((RF.Now() - p.from) % (p.lead + AFTER_NOW)))
  playLabel()
end

local function stylePreview()
  local c, fixed, p = draft.cur, draft.fixed, w.preview
  local base = fixed.base or {}
  local mode, duration = c.display, tonumber(RF.Trim(c.duration)) or base.duration
  local colors = rgbOf(c.color) or base.colors
  if mode == "" then
    mode = base.displayType
  end
  if not STYLE_NAMES[mode] then
    mode = setting("reminders.displayMode", "icontext")
  end
  local lead = math.max(1, math.min(tonumber(duration) or tonumber(setting("reminders.lookahead", 8)) or 8, LOOP_MAX))
  if mode ~= p.mode or lead ~= p.lead then
    p.from = RF.Now()
  end
  p.mode, p.lead, p.colors, p.urgent = mode, lead, colors, nil
  local spellId, text, itemId = shown()
  p.label = Reminders.NoteParser.FormatText(text)
  local icon = RF.Theme.ResolveReminderIcon(spellId, text, itemId)
  p.ringIcon = (spellId or itemId) and icon or nil
  p.prefix = mode == "icontext" and RF.Widgets.InlineIcon(p.ringIcon) or ""
  p.bar.icon:SetTexture(icon)
  p.bar.label:SetText(p.label)
  p.icon.tex:SetTexture(icon)
  p.icon.label:SetText(p.label)
  p.bar[mode == "bar" and "Show" or "Hide"](p.bar)
  p.icon[mode == "icon" and "Show" or "Hide"](p.icon)
  local big = mode == "text" or mode == "icontext"
  p.big[big and "Show" or "Hide"](p.big)
  p.cell[(mode ~= "bar" and mode ~= "icon" and not big) and "Show" or "Hide"](p.cell)
  local countdown = tonumber(c.countdown) or (draft.plan and fixed.countdown) or Reminders.Engine.DefaultCountdown()
  countdown = tonumber(countdown) or 0
  local silent = not setting("audio.countdownEnabled", true) or not RF.Audio.IsAudioAllowed("Reminders")
  w.caption:SetText(countdown < 1 and "No " .. string.lower(Reminders.Engine.WarningName())
    or (Reminders.Engine.WarningName() .. " from " .. countdown .. (silent and ": off in /tk" or "")))
  local group = GROUPS[mode]
  local off = group ~= nil and setting(group[1], true) == false
  w.offRow[off and "Show" or "Hide"](w.offRow)
  w.off:SetText(off and (group[2] .. " turned off in /tk, so this won't show.") or "")
  tickPreview()
end

-- Stop what Play started, and only that: a callout may be waiting behind it.
local function stopPlay()
  if not draft then
    return
  end
  if draft.sound and type(StopSound) == "function" then
    pcall(StopSound, draft.sound)
  end
  if draft.speaking then
    RF.Audio.StopSpeech(SPEECH)
  end
  draft.sound, draft.speaking = nil, false
end

--- Play or say the draft's cue once, as the engine would; again to stop.
function Editor.Play()
  if not draft or not RF.Audio then
    return
  end
  local was = playing()
  stopPlay() -- also a long sound the button no longer reads "Stop" for
  if was then
    playLabel()
    return
  end
  local c = draft.cur
  local _, text = shown()
  local base = draft.fixed.base or {}
  local speech = RF.Trim(c.tts)
  if speech == "" then
    speech = base.ttsText or Reminders.NoteParser.ToSpeechText(text)
  end
  local soundName
  if c.sound ~= NO_SOUND then
    soundName = c.sound ~= "" and c.sound or base.soundName
  end
  local mode, sound = RF.Audio.PlayCue({
    module = "Reminders",
    soundName = soundName,
    noFallback = c.sound == NO_SOUND or nil,
    ttsText = speech,
    ttsDisabled = not c.voice,
    owner = SPEECH,
  })
  draft.speaking = mode == "tts"
  draft.sound, draft.soundEnds = sound, RF.Now() + SOUND_SECONDS
  w.message:SetText(mode and "" or c.sound == NO_SOUND and not c.voice and "Nothing to play: no sound, no voice."
    or "Nothing played: sound is off in /tk settings.")
  playLabel()
end

-- ---- What the form shows -------------------------------------------------------

local function paintBox(box)
  local c = RF.Theme.GetColor(box.bad and "statusRed" or box:HasFocus() and "accentCyan" or "borderHairline")
  box:SetBackdropBorderColor(c[1], c[2], c[3], c[4] or 1)
end

local function mark(key, reason, hint)
  local fs = w.hints[key]
  if fs then
    fs:SetText(reason or hint or "")
    local c = RF.Theme.GetColor(reason and "statusRed" or "textMuted")
    fs:SetTextColor(c[1], c[2], c[3], 1)
  end
  local box = w.boxes[key]
  if box then
    box.bad = reason ~= nil
    paintBox(box)
  end
end

local function count(key, text)
  local n, cap = Reminders.NoteParser.CharCount(RF.Trim(text)), TM().TEXT_CAP
  local fs = w.counters[key]
  fs:SetText(n .. "/" .. cap)
  local c = RF.Theme.GetColor(n > cap and "statusRed" or "textMuted")
  fs:SetTextColor(c[1], c[2], c[3], 1)
end

local function phaseText(T, line)
  if line and (line.kind ~= "personal" or line.phaseMissing) then
    local n = line.ph or 1
    if n > 1 then
      return "Phase " .. n .. (line.phaseMissing and " (this log never reached it)" or " (the plan's)")
    end
    return "From the pull"
  end
  if T < 0 then
    return "Before the pull"
  end
  local phases = ui.model.phases
  local phase = #phases > 1 and Canvas.PhaseAt(phases, T) or nil
  if phase then
    return Canvas.PhaseName(phase) .. "  +" .. Canvas.FormatTime(T - phase.t, true)
  end
  return "From the pull"
end

-- What the audio settings come to: what plays, how early, and both in a sentence.
local function heard()
  if not RF.Audio.IsAudioAllowed("Reminders") then
    return "off in /tk", "", "You hear nothing: sound is off in /tk."
  end
  local c, base = draft.cur, draft.fixed.base or {}
  local sound = c.sound ~= NO_SOUND and (c.sound ~= "" and c.sound or base.soundName) or nil
  local clip = sound and RF.Sounds and RF.Sounds.VoiceClip(sound)
  local spoken = c.voice and setting("audio.ttsEnabled", true)
  local voice = spoken and (not sound or (not clip and setting("audio.ttsOverSound", false)))
  local label = sound and (RF.Sounds and RF.Sounds.Label(sound) or sound)
  local what = voice and "voice" or label or c.sound == NO_SOUND and "off" or "raid warning sound"
  local early = tonumber(RF.Trim(c.early)) or tonumber(base.ttsTimer) or 0
  local from = tonumber(c.countdown) or (draft.plan and draft.fixed.countdown) or Reminders.Engine.DefaultCountdown()
  local when = what ~= "off" and early > 0 and (", " .. early .. " s early") or ""
  local whole
  if what == "off" then
    whole = "You hear nothing when it's due."
  else
    whole = "You hear the " .. (voice and "voice" or label and "sound " .. label or what)
      .. (sound and spoken and not voice and " instead of the voice" or "")
      .. (early > 0 and " " .. early .. " s before it's due." or " when it's due.")
  end
  if c.voice and not spoken and not sound then
    whole = whole .. " The voice is off in /tk."
  end
  if from >= 1 and early >= from and setting("audio.countdownEnabled", true) then
    whole = whole .. " No " .. (setting("audio.warnStyle", "countdown") == "sound" and "warning sound" or "countdown")
      .. ": it would come after that."
  end
  return what, when, whole
end

local function relayout()
  local y = 0
  for i = 1, #w.rows do
    local row = w.rows[i]
    if row:IsShown() then
      row:ClearAllPoints()
      row:SetPoint("TOPLEFT", w.scroll.child, "TOPLEFT", 0, -y)
      row.rfY = y
      y = y + row:GetHeight() + GAP
    end
  end
  w.scroll.child:SetHeight(math.max(y, 10))
  w.scroll.UpdateScrollRange()
end

-- A row `y` down a fold-out's content.
local function place(row, content, y)
  row:ClearAllPoints()
  row:SetPoint("TOPLEFT", content, "TOPLEFT", 0, -y)
  row.rfY = y
end

-- After any change: marks, counters, titles, the preview and whether Save can.
local function refresh()
  local c = draft.cur
  local errors = validate()
  local T = Editor.ParseTime(c.time)
  mark("time", errors.time, T and phaseText(T, currentLine()) or "")
  mark("text", errors.text)
  count("text", c.text)
  local spellId, text, itemId = shown()
  local used = spellId or itemId
  mark("spell", errors.spell, Canvas.SourceName(spellId, itemId) or "Text only: no icon")
  w.spellIcon[used and "Show" or "Hide"](w.spellIcon)
  if used then
    w.spellIcon:SetTexture(RF.Theme.ResolveReminderIcon(spellId, nil, itemId))
  end
  local isItem = c.kind == "item"
  w.kindSpell:SetActiveState(not isItem)
  w.kindItem:SetActiveState(isItem)
  w.pickBtn:SetLabel(isItem and "Bags" or "Spellbook")
  w.pickBtn[(isItem or draft.spells) and "Show" or "Hide"](w.pickBtn)
  mark("duration", errors.duration, "seconds. Empty uses "
    .. (plans("duration") or "your setting (" .. setting("reminders.lookahead", 8) .. ")"))
  mark("early", errors.early, "seconds before it's due" .. (plans("ttsTimer") and ". Empty: " .. plans("ttsTimer") or ""))
  local base = draft.fixed.base or {}
  w.boxes.early.placeholder:SetText(tostring(base.ttsTimer or "0"))
  mark("tts", errors.tts)
  count("tts", c.tts)
  if draft.plan then
    w.boxes.text.placeholder:SetText(text) -- what it says while the box is empty
  end
  w.boxes.tts.placeholder:SetText(plans("ttsText") or Reminders.NoteParser.ToSpeechText(text))
  local names = Editor.GlowList(c.glow)
  mark("glow", errors.glow, "Their raid frames glow. Up to " .. Reminders.NoteParser.MAX_GLOW_UNITS .. " names.")
  w.boxes.glow.placeholder:SetText(c.glowOff and "Nobody" or plans("glowUnits") or "Names, space separated")
  -- Also a "No glow" left over from a glow the plan has since lost: it can go off.
  local canMute = draft.plan and (draft.fixed.base.glowUnits ~= nil or c.glowOff or draft.orig.glowOff)
  w.toggles.glowOff:SetValue(c.glowOff, true)
  w.glowOffRow[canMute and "Show" or "Hide"](w.glowOffRow)
  place(w.glowRow, w.sections.glow.content, canMute and 28 or 0)
  w.sections.glow:SetContentHeight(canMute and 72 or 44)

  local mine = mySpec()
  w.toggles.voice:SetValue(c.voice, true)
  w.toggles.spec:SetValue(c.spec ~= "", true)
  w.toggles.spec:SetEnabledState(mine ~= "" or c.spec ~= "")
  local hint = ""
  if c.spec ~= "" and c.spec ~= mine then
    hint = "Set for another spec or group"
  elseif mine == "" then
    hint = "No spec chosen"
  end
  w.hints.spec:SetText(hint)

  local chosen = rgbOf(c.color)
  local face = chosen or base.colors or RF.Theme.GetColor("textPrimary")
  w.colorFill:SetColorTexture(face[1], face[2], face[3], 1)
  w.colorReset:SetLabel(base.colors and "Plan's" or "Reset")
  w.colorReset[chosen and "Show" or "Hide"](w.colorReset)
  for hex, b in pairs(w.swatches) do
    local col = RF.Theme.GetColor(c.color == hex and "textPrimary" or "borderHairline")
    b:SetBackdropBorderColor(col[1], col[2], col[3], col[4] or 1)
  end

  local what, when, whole = heard()
  w.sections.audio.title:SetText("Audio: " .. what .. when)
  w.heard:SetText(whole)
  local glowing = c.glowOff and "nobody" or (names and #names > 0) and (#names .. " named")
    or (RF.Trim(c.glow) ~= "" and "check the names") or base.glowUnits and "Plan's (" .. #base.glowUnits .. " named)" or "nobody"
  w.sections.glow.title:SetText("Glow: " .. glowing)

  local quiet = draft.fixed.hidden and "Hidden: it won't show or play."
    or draft.fixed.muted and "Muted: it shows, but makes no sound."
  w.stateRow[quiet and "Show" or "Hide"](w.stateRow)
  w.state:SetText(quiet or "")

  local first = errors.time or errors.text or errors.spell or errors.duration or errors.tts or errors.early or errors.glow
  w.message:SetText(first or "")
  w.saveBtn:SetEnabledState(first == nil)
  stylePreview()
  relayout() -- the lines that come and go
end

local function setText(box, text)
  if box:GetText() ~= text then
    box:SetText(text)
    box:SetCursorPosition(0) -- a long text shows from its start
  end
end

-- A text that only names the spell or item goes when that does.
local function dropSourceName()
  local c = draft.cur
  local id = tonumber(RF.Trim(c.spell))
  local isItem = c.kind == "item"
  if id and c.text ~= "" and c.text == Canvas.SourceName(not isItem and id or nil, isItem and id or nil) then
    c.text = ""
    setText(w.boxes.text, "")
    w.boxes.text.placeholder:Show()
  end
end

local function typed(key, value)
  if draft then
    if key == "sound" and RF.Sounds and value == RF.Sounds.Listed(draft.orig.sound) then
      value = draft.orig.sound -- picked again: no change, also when it was saved under an old name
    end
    if key == "spell" and value ~= draft.cur.spell then
      dropSourceName()
    end
    draft.cur[key] = value
    if key == "glow" and RF.Trim(value) ~= "" then
      draft.cur.glowOff = false -- names of your own: someone glows
    end
    refresh()
  end
end

-- On empties the names box; off puts back what was typed there.
local function setGlowOff(on)
  if not draft then
    return
  end
  local c = draft.cur
  if on then
    draft.glowText = c.glow ~= draft.orig.glow and c.glow or nil
    c.glow = ""
  elseif c.glow == "" then
    c.glow = draft.glowText or draft.orig.glow
  end
  c.glowOff = on
  setText(w.boxes.glow, c.glow)
  w.boxes.glow.placeholder[c.glow == "" and "Show" or "Hide"](w.boxes.glow.placeholder)
  refresh()
end

local function withValue(options, value, label)
  if value == "" then
    return options
  end
  for i = 1, #options do
    if options[i][1] == value then
      return options
    end
  end
  options[#options + 1] = { value, label or value }
  return options
end

local function fillOptions()
  local c = draft.cur
  local planned = plans("soundName")
  -- One "None" only: with no sound in the plan it is whichever the draft holds.
  local sounds = { { not planned and c.sound == NO_SOUND and NO_SOUND or "", planned or "None" } }
  if planned then
    sounds[2] = { NO_SOUND, "None" }
  end
  local list = RF.Theme.SoundOptions(true)
  for i = 1, #list do
    sounds[#sounds + 1] = list[i]
  end
  w.drops.sound:SetOptions(withValue(sounds, RF.Sounds and RF.Sounds.Listed(c.sound) or c.sound))
  local default = plans("countdown") or "Default (" .. usualCountdown("Off") .. ")"
  local counts = { { "", default }, { "0", "Off" } }
  for i = 1, 10 do
    counts[#counts + 1] = { tostring(i), "From " .. i }
  end
  w.drops.countdown:SetOptions(withValue(counts, c.countdown, "From " .. c.countdown))
  -- "Default" says which style that is now.
  local styles = { { "", plans("displayType")
    or "Default (" .. (STYLE_NAMES[setting("reminders.displayMode", "icontext")] or "Bar") .. ")" } }
  for i = 1, #STYLES do
    styles[#styles + 1] = { STYLES[i], STYLE_NAMES[STYLES[i]] }
  end
  w.drops.display:SetOptions(withValue(styles, c.display))
end

local function fill()
  local c = draft.cur
  for key, box in pairs(w.boxes) do
    setText(box, c[key])
    box.placeholder[c[key] == "" and "Show" or "Hide"](box.placeholder)
  end
  fillOptions()
  w.drops.display:SetValue(c.display, true)
  w.drops.sound:SetValue(RF.Sounds and RF.Sounds.Listed(c.sound) or c.sound, true)
  w.drops.countdown:SetValue(c.countdown, true)
  refresh()
end

-- ---- Closing --------------------------------------------------------------------

local function hideAsk()
  if draft then
    draft.asking, draft.after = false, nil
  end
  w.ask:Hide()
end

-- The game's own color wheel. It belongs to the draft it was opened for.
local wheelFor, wheelStrata, hookedWheel

-- It is the game's and other addons' too: give it back as it was.
local function releaseWheel(wheel)
  if wheelStrata then
    wheel:SetFrameStrata(wheelStrata)
  end
  wheelFor, wheelStrata = nil, nil
end

-- Okay, Cancel, Escape and our own Hide. Still shown means only the whole
-- interface is hidden.
local function wheelHidden(wheel)
  if wheelFor and not wheel:IsShown() then
    releaseWheel(wheel)
  end
end

local function closeWheel()
  local wheel = ColorPickerFrame
  if wheelFor and wheel then
    if wheel:IsShown() then
      wheel:Hide()
    end
    releaseWheel(wheel) -- a hidden interface sends no OnHide
  end
  wheelFor = nil
end

local function openWheel()
  local wheel = ColorPickerFrame
  if not draft or not wheel or type(wheel.SetupColorPickerAndShow) ~= "function" then
    return
  end
  RF.Widgets.CloseAllDropdowns()
  Spellbook.Hide()
  Editor.ClearFocus()
  local mine, before = draft, draft.cur.color
  local start = rgbOf(before) or RF.Theme.GetColor("textPrimary")
  wheelFor = nil -- setting it up may call back at once: that is no pick
  wheel:SetupColorPickerAndShow({
    r = start[1], g = start[2], b = start[3], hasOpacity = false,
    swatchFunc = function()
      if wheelFor == mine and draft == mine then
        typed("color", hexOf({ wheel:GetColorRGB() }))
      end
    end,
    cancelFunc = function()
      -- Also just after the wheel closed, whichever the game does first.
      if (wheelFor == mine or not wheelFor) and draft == mine then
        typed("color", before)
      end
    end,
  })
  if hookedWheel ~= wheel and wheel.HookScript then
    hookedWheel = wheel
    wheel:HookScript("OnHide", wheelHidden)
  end
  wheelStrata = wheelStrata or (wheel.GetFrameStrata and wheel:GetFrameStrata())
  wheel:SetFrameStrata("FULLSCREEN_DIALOG") -- over our window
  wheel:Raise()
  wheelFor = mine
end

--- Take the cursor out of every box.
function Editor.ClearFocus()
  for _, box in pairs(w.boxes or {}) do
    box:ClearFocus()
  end
  Spellbook.ClearFocus()
end

--- Close without saving or asking.
function Editor.Close()
  if not draft then
    return
  end
  stopPlay()
  Spellbook.Hide()
  closeWheel()
  hideAsk()
  RF.Widgets.CloseAllDropdowns()
  Editor.ClearFocus()
  draft = nil
  w.preview:SetScript("OnUpdate", nil)
  w.frame:Hide()
  w.esc:Hide()
  RF.Widgets.PopDialog(w.esc)
end

--- Close because something else needs the window. Changes aren't lost: they are
--- kept, in memory only, until their boss is on show again. `withUI`: the whole
--- interface was hidden (Alt-Z) and they come back with it, so nothing is said.
function Editor.PutAway(withUI)
  if draft then
    if dirty() then
      if kept then
        RF.Print("An older unsaved reminder was discarded for this one.")
      end
      kept = draft -- one is enough: the latest
      kept.away = true -- not said yet
    end
    Editor.Close()
  end
  -- Also a draft that left with the interface and won't come back by itself now.
  if kept and kept.away and not withUI then
    kept.away = nil
    RF.Print("Your unsaved reminder is kept: it comes back in /tk timeline.")
  end
end

local function lineGone()
  RF.Print("Your unsaved reminder changes were discarded.")
end

local function ask(after)
  Spellbook.Hide()
  RF.Widgets.CloseAllDropdowns()
  draft.asking, draft.after = true, after
  w.ask:Show()
end

local function confirmDiscard()
  local after = draft and draft.after
  Editor.Close()
  if after then
    after()
  end
end

--- The X, Cancel and Escape: asks once before changes are lost.
function Editor.RequestClose()
  if not draft then
    return
  end
  if Spellbook.IsShown() then
    Spellbook.Hide()
  elseif draft.asking then
    Editor.Close() -- closing again: discard, and whatever else was waiting
  elseif dirty() then
    ask(nil)
  else
    Editor.Close()
  end
end

--- True when a draft with changes is in the way of `action`: the editor asks, and
--- runs it once the draft is discarded. An unchanged one just closes.
function Editor.Guard(action)
  if not draft then
    return false
  end
  if dirty() then
    ask(action)
    return true
  end
  Editor.Close()
  return false
end

--- Escape hides our invisible frame while it tops the dialog stack, and the spell
--- list while that is open. The list of edits to removed lines lies over us and goes
--- first. Call again after another dialog opens.
function Editor.Retop()
  if draft then
    w.esc:Show()
    RF.Widgets.PushDialog(w.esc)
    Spellbook.Retop()
  end
  Edit().RetopOrphans()
end

-- ---- Saving and deleting ---------------------------------------------------------

function Editor.Save()
  if not draft or Edit().Locked() then
    return
  end
  if next(validate()) then
    refresh()
    return
  end
  local record, why, name
  if draft.new then
    local _, text = shown()
    name = Reminders.NoteParser.FormatText(text)
    record, why = TM().Add(ui.model, fieldsOf(), Editor.ParseTime(draft.cur.time))
  else
    local line = currentLine()
    if not line or line.readOnly then
      w.message:SetText("Not saved: " .. REFUSED.gone .. ".")
      return
    end
    local fields = fieldsOf()
    if next(fields) == nil then
      Editor.Close()
      return
    end
    name = Canvas.LineText(line)
    record, why = TM().SetFields(ui.model, line, fields)
  end
  if record then
    local verb = draft.new and "Add " or "Edit "
    Editor.Close()
    Edit().Commit(record, verb .. name)
  elseif why == "no_change" then
    Editor.Close()
  else
    w.message:SetText("Not saved: " .. (REFUSED[why] or tostring(why)) .. ".")
  end
end

function Editor.HideToast()
  if w.toast then
    w.toast:SetScript("OnUpdate", nil)
    w.toast:Hide()
  end
end

local function showToast()
  if not w.toast then
    local toast = CreateFrame("Frame", nil, ui.frame, "BackdropTemplate")
    toast:SetSize(184, 34)
    toast:SetPoint("BOTTOM", ui.frame, "BOTTOM", 0, host.below + 6)
    toast:SetFrameLevel(ui.mouse:GetFrameLevel() + 40)
    toast:EnableMouse(true)
    RF.Theme.ApplyGlassFrame(toast, "bgShell", { hairlineKey = "accentCyan" })
    local fs = toast:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    RF.Theme.StyleFontString(fs, 13, "textPrimary", "window")
    fs:SetPoint("LEFT", toast, "LEFT", 14, 0)
    fs:SetText("Deleted.")
    w.toastUndo = RF.Widgets.CreateButton(toast, {
      label = "Undo", width = 72, height = 24, fontSize = 12.5, variant = "accent",
      onClick = function()
        Edit().Undo()
      end,
    })
    w.toastUndo:SetPoint("RIGHT", toast, "RIGHT", -6, 0)
    w.toast = toast
  end
  w.toast.left = TOAST_SECONDS
  w.toast:Show()
  w.toast:SetScript("OnUpdate", function(self, elapsed)
    self.left = self.left - elapsed
    if self.left <= 0 then
      Editor.HideToast()
    end
  end)
end

--- Delete one of your own (added or pasted) lines, with a way back.
function Editor.DeleteLine(ref)
  if Edit().Locked() then
    return false
  end
  local line = Edit().Find(ref)
  if not line or line.kind ~= "personal" or line.readOnly then
    return false
  end
  -- The line being edited: typed changes are asked about first.
  if Editor.IsEditing(line) and Editor.Guard(function()
    Editor.DeleteLine(ref)
  end) then
    return false
  end
  local name = Canvas.LineText(line)
  local record = TM().Remove(ui.model, line)
  if not record then
    return false
  end
  Edit().Commit(record, "Delete " .. name)
  showToast()
  return true
end

-- ---- Your spellbook --------------------------------------------------------------

local function pickSpell(id)
  w.boxes.spell:SetText(tostring(id))
  typed("spell", tostring(id))
end

local function togglePicker()
  if not draft then
    return
  end
  local isItem = draft.cur.kind == "item"
  local list = isItem and Spellbook.ReadItems() or draft.spells
  if list then
    RF.Widgets.CloseAllDropdowns()
    Spellbook.Toggle(w.frame, HEADER_H + PREVIEW_H + 4, list, pickSpell, isItem and "Filter your items" or "Filter your spells")
  end
end

-- An ID is one or the other: the box empties, and switching back brings it back.
local function setKind(kind)
  if not draft or draft.cur.kind == kind then
    return
  end
  local c = draft.cur
  local ids = draft.ids or {}
  draft.ids = ids
  ids[c.kind] = c.spell
  Spellbook.Hide()
  dropSourceName()
  c.kind, c.spell = kind, ids[kind] or ""
  setText(w.boxes.spell, c.spell)
  w.boxes.spell.placeholder[c.spell == "" and "Show" or "Hide"](w.boxes.spell.placeholder)
  refresh()
end

-- ---- Frames -----------------------------------------------------------------------

local function fontString(parent, size, color, x, y, width)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color, "window")
  fs:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
  if width then
    fs:SetWidth(width)
  end
  fs:SetJustifyH("LEFT")
  fs:SetWordWrap(false)
  return fs
end

local function button(parent, width, label, onClick, variant)
  return RF.Widgets.CreateButton(parent, {
    label = label, width = width, height = 24, fontSize = 12.5, onClick = onClick, variant = variant,
  })
end

local function at(frame, parent, x, y)
  frame:SetPoint("TOPLEFT", parent, "TOPLEFT", x, y)
  return frame
end

-- A form row (in `parent`, or the scrolled form) with its label.
local function newRow(height, label, parent, width)
  local row = CreateFrame("Frame", nil, parent or w.scroll.child)
  row:SetSize(width or FORM_W, height)
  if label then
    fontString(row, 12.5, "textSecondary", 0, -6, FIELD_X - 4):SetText(label)
  end
  if not parent then
    w.rows[#w.rows + 1] = row
  end
  return row
end

-- Bring the row a box is in into view.
local function reveal(t)
  local top = t.row.rfY + (t.section and (t.section.rfY + SECTION_HEAD) or 0)
  local scroll = w.scroll.scroll
  local at = scroll:GetVerticalScroll() or 0
  local to = math.max(math.min(at, top), top + t.row:GetHeight() - w.viewH)
  if to ~= at then
    w.scroll.scrollbar:SetValue(to)
    scroll:SetVerticalScroll(to)
  end
end

-- Tab and Shift-Tab go round the boxes on show.
local function onTab(self)
  local order = w.tabs
  local from
  for i = 1, #order do
    if order[i].box == self then
      from = i
    end
  end
  if not from then
    return
  end
  local step = (type(IsShiftKeyDown) == "function" and IsShiftKeyDown()) and -1 or 1
  local i = from
  for _ = 1, #order - 1 do
    i = (i - 1 + step) % #order + 1
    local t = order[i]
    if t.row:IsShown() and (not t.section or (t.section:IsShown() and t.section:IsExpanded())) then
      self:ClearFocus()
      t.box:SetFocus()
      t.box:HighlightText()
      reveal(t)
      return
    end
  end
end

local function input(row, key, x, width, section, placeholder)
  local box = RF.Widgets.CreateEditBox(row, {
    width = width, height = 24, placeholder = placeholder,
    onTextChanged = function(value, userInput)
      if userInput then
        typed(key, value) -- filling the form is not typing
      end
    end,
  })
  at(box, row, x, 0)
  box:SetScript("OnTabPressed", onTab)
  box:HookScript("OnEditFocusGained", paintBox)
  box:HookScript("OnEditFocusLost", paintBox)
  w.boxes[key] = box
  w.tabs[#w.tabs + 1] = { box = box, row = row, section = section }
  return box
end

local function hintAt(row, key, x, y, width)
  w.hints[key] = fontString(row, 11.5, "textMuted", x, y, width)
end

local function drop(row, key, x, width)
  local d = RF.Widgets.CreateDropdown(row, {
    width = width,
    menuWidth = key == "sound" and 340 or nil, -- the longest names whole
    onChange = function(value)
      typed(key, value)
    end,
  })
  at(d, row, x, 0)
  w.drops[key] = d
end

local function toggle(row, key, x, onChange)
  local t = RF.Widgets.CreateToggleSwitch(row, { compact = true, onChange = onChange })
  at(t, row, x, -1)
  w.toggles[key] = t
end

local function section(key, title, height)
  local sec = RF.Widgets.CreateCollapsibleEditorSection(w.scroll.child, {
    width = FORM_W, title = title, contentHeight = height, onToggle = relayout,
  })
  w.sections[key] = sec
  w.rows[#w.rows + 1] = sec
  return sec
end

local function buildPreview(frame)
  local p = CreateFrame("Frame", nil, frame, "BackdropTemplate")
  p:SetSize(WIDTH - PAD * 2, PREVIEW_H)
  at(p, frame, PAD, -HEADER_H)
  RF.Theme.ApplyBackdrop(p, "bgControl", "borderHairline")
  p:SetClipsChildren(true) -- a long text stays inside
  w.preview = p

  local bar = CreateFrame("Frame", nil, p)
  bar:SetSize(300, 28)
  bar:SetPoint("CENTER", p, "CENTER", 0, 0)
  bar.icon = bar:CreateTexture(nil, "ARTWORK")
  bar.icon:SetSize(28, 28)
  bar.icon:SetPoint("LEFT", bar, "LEFT", 0, 0)
  RF.Theme.ApplyIconCrop(bar.icon)
  bar.fill = CreateFrame("StatusBar", nil, bar)
  bar.fill:SetSize(271, 28)
  bar.fill:SetPoint("LEFT", bar, "LEFT", 29, 0)
  bar.fill:SetMinMaxValues(0, 1)
  bar.fill:SetStatusBarTexture(RF.Theme.GetBarTexture())
  local over = CreateFrame("Frame", nil, bar.fill)
  over:SetAllPoints(bar.fill)
  bar.label = fontString(over, 13, "textPrimary", 8, -8, 210)
  bar.timer = over:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(bar.timer, 12, "textPrimary", "hud")
  bar.timer:SetPoint("RIGHT", over, "RIGHT", -6, 0)
  p.bar = bar

  local icon = CreateFrame("Frame", nil, p, "BackdropTemplate")
  icon:SetSize(56, 56)
  icon:SetPoint("CENTER", p, "CENTER", 0, 10)
  RF.Theme.ApplyBackdrop(icon, "bgShell", "borderHairline")
  icon.tex = icon:CreateTexture(nil, "ARTWORK")
  icon.tex:SetPoint("TOPLEFT", icon, "TOPLEFT", 1, -1)
  icon.tex:SetPoint("BOTTOMRIGHT", icon, "BOTTOMRIGHT", -1, 1)
  RF.Theme.ApplyIconCrop(icon.tex)
  icon.timer = icon:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(icon.timer, 18, "textPrimary", "hud")
  icon.timer:SetPoint("CENTER", icon, "CENTER", 0, 0)
  icon.label = icon:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(icon.label, 12, "textPrimary", "hud")
  icon.label:SetPoint("TOP", icon, "BOTTOM", 0, -4)
  icon.label:SetWidth(96) -- as Display caps it: the icon's size and 40
  icon.label:SetJustifyH("CENTER")
  icon.label:SetWordWrap(false)
  p.icon = icon

  local big = CreateFrame("Frame", nil, p)
  big:SetAllPoints(p)
  big.label = big:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(big.label, 20, "textPrimary", "hud")
  big.label:SetPoint("CENTER", big, "CENTER", 0, 0)
  p.big = big

  local cellW, cellH = RF.Widgets.GetRingCell(56, 14)
  local cell = CreateFrame("Frame", nil, p)
  cell:SetSize(cellW, cellH)
  cell:SetPoint("CENTER", p, "CENTER", 0, 0)
  cell.label = cell:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(cell.label, 14, "textPrimary", "hud")
  cell.ring = RF.Widgets.CreateCountdownRing(cell)
  cell.ring:Layout(cell, 56, cell.label)
  p.cell = cell

  -- In the corners, clear of what is previewed; above it, as a child made later.
  w.playBtn = button(p, 56, "Play", Editor.Play)
  w.playBtn:SetPoint("BOTTOMLEFT", p, "BOTTOMLEFT", 6, 6)
  w.playBtn:SetFrameLevel(p:GetFrameLevel() + 6)
  w.caption = p:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(w.caption, 11.5, "textMuted", "window")
  w.caption:SetPoint("BOTTOMRIGHT", p, "BOTTOMRIGHT", -8, 10)
end

local function buildForm()
  w.noteRow = newRow(18)
  w.note = fontString(w.noteRow, 12, "statusAmber", 0, -3, FORM_W)
  w.stateRow = newRow(18)
  w.state = fontString(w.stateRow, 12, "statusAmber", 0, -3, FORM_W)

  local row = newRow(26, "Time")
  input(row, "time", FIELD_X, 80)
  hintAt(row, "time", FIELD_X + 88, -6, FORM_W - FIELD_X - 88)

  row = newRow(40, "Text")
  input(row, "text", FIELD_X, FORM_W - FIELD_X, nil, "What it says")
  hintAt(row, "text", FIELD_X, -28, 240)
  w.counters.text = fontString(row, 11.5, "textMuted", FORM_W - 52, -28, 52)

  row = newRow(50, "Spell or item")
  w.spellRow = row
  w.kindSpell = button(row, 48, "Spell", function()
    setKind("spell")
  end)
  at(w.kindSpell, row, FIELD_X, 0)
  w.kindItem = button(row, 48, "Item", function()
    setKind("item")
  end)
  w.kindItem:SetPoint("LEFT", w.kindSpell, "RIGHT", 2, 0)
  input(row, "spell", FIELD_X + 106, 84, nil, "ID")
  w.boxes.spell:ClearAllPoints()
  w.boxes.spell:SetPoint("LEFT", w.kindItem, "RIGHT", 8, 0)
  w.spellIcon = row:CreateTexture(nil, "ARTWORK")
  w.spellIcon:SetSize(20, 20)
  at(w.spellIcon, row, FIELD_X, -28)
  RF.Theme.ApplyIconCrop(w.spellIcon)
  hintAt(row, "spell", FIELD_X + 26, -32, FORM_W - FIELD_X - 26)
  w.pickBtn = button(row, 84, "Spellbook", togglePicker)
  w.pickBtn:SetPoint("TOPRIGHT", row, "TOPRIGHT", 0, 0)

  row = newRow(26, "Shows before")
  w.durationRow = row
  input(row, "duration", FIELD_X, 56)
  hintAt(row, "duration", FIELD_X + 64, -6, FORM_W - FIELD_X - 64)

  row = newRow(26, "Display")
  w.displayRow = row
  drop(row, "display", FIELD_X, 200)
  w.offRow = newRow(18)
  w.off = fontString(w.offRow, 12, "statusAmber", FIELD_X, -3, FORM_W - FIELD_X)

  row = newRow(50, "Color")
  w.colorRow = row
  local face = CreateFrame("Button", nil, row, "BackdropTemplate")
  face:SetSize(24, 24)
  at(face, row, FIELD_X, 0)
  RF.Theme.ApplyBackdrop(face, "bgControl", "borderHairline")
  w.colorFill = face:CreateTexture(nil, "ARTWORK")
  w.colorFill:SetPoint("TOPLEFT", face, "TOPLEFT", 3, -3)
  w.colorFill:SetPoint("BOTTOMRIGHT", face, "BOTTOMRIGHT", -3, 3)
  face:SetScript("OnClick", openWheel)
  w.colorBtn = button(row, 92, "Color wheel", openWheel)
  at(w.colorBtn, row, FIELD_X + 30, 0)
  w.colorReset = button(row, 56, "Reset", function()
    closeWheel()
    typed("color", "")
  end)
  w.colorReset:SetPoint("LEFT", w.colorBtn, "RIGHT", 4, 0)
  for i = 1, #CLASSES do
    local c = RF.Theme.CLASS_COLORS[CLASSES[i]]
    local hex = hexOf(c)
    local b = CreateFrame("Button", nil, row, "BackdropTemplate")
    b:SetSize(20, 20)
    at(b, row, FIELD_X + (i - 1) * 24, -28)
    RF.Theme.ApplyBackdrop(b, "bgControl", "borderHairline")
    b.fill = b:CreateTexture(nil, "ARTWORK")
    b.fill:SetPoint("TOPLEFT", b, "TOPLEFT", 2, -2)
    b.fill:SetPoint("BOTTOMRIGHT", b, "BOTTOMRIGHT", -2, 2)
    b.fill:SetColorTexture(c[1], c[2], c[3], 1)
    b:SetScript("OnClick", function()
      closeWheel()
      typed("color", hex)
    end)
    w.swatches[hex] = b
  end

  row = newRow(24, "This spec only")
  w.specRow = row
  toggle(row, "spec", FIELD_X, function(on)
    typed("spec", on and mySpec() or "")
  end)
  hintAt(row, "spec", FIELD_X + 82, -5, 220)

  -- Everything you hear, in the order it is decided: what, when, and the numbers before.
  local audio = section("audio", "Audio", 196)
  local content = audio.content
  row = newRow(26, "Sound", content, SECTION_W)
  place(row, content, 0)
  drop(row, "sound", FIELD_X, 240)
  row = newRow(24, "Voice", content, SECTION_W)
  place(row, content, 30)
  w.voiceRow = row
  toggle(row, "voice", FIELD_X, function(on)
    typed("voice", on)
  end)
  row = newRow(40, "Words", content, SECTION_W)
  w.ttsRow = row
  place(row, content, 58)
  input(row, "tts", FIELD_X, SECTION_W - FIELD_X, audio)
  hintAt(row, "tts", FIELD_X, -28, 220)
  w.counters.tts = fontString(row, 11.5, "textMuted", SECTION_W - 52, -28, 52)
  row = newRow(26, "Play it", content, SECTION_W)
  w.earlyRow = row
  place(row, content, 102)
  input(row, "early", FIELD_X, 56, audio, "0")
  hintAt(row, "early", FIELD_X + 64, -6, SECTION_W - FIELD_X - 64)
  row = newRow(26, "Countdown", content, SECTION_W)
  place(row, content, 132)
  drop(row, "countdown", FIELD_X, 160)
  w.heard = fontString(content, 11.5, "accentText", 0, -166, SECTION_W)
  w.heard:SetWordWrap(true)
  w.heard:SetMaxLines(2)

  local glow = section("glow", "Glow", 44)
  row = newRow(24, nil, glow.content, SECTION_W)
  w.glowOffRow = row
  place(row, glow.content, 0)
  fontString(row, 12.5, "textSecondary", 0, -6, 150):SetText("No glow on my screen")
  toggle(row, "glowOff", 160, setGlowOff)
  row = newRow(44, nil, glow.content, SECTION_W)
  w.glowRow = row
  place(row, glow.content, 0)
  input(row, "glow", 0, SECTION_W, glow, "Names, space separated")
  hintAt(row, "glow", 0, -28, SECTION_W)
end

local function buildFooter(frame)
  local foot = CreateFrame("Frame", nil, frame)
  foot:SetSize(WIDTH - PAD * 2, FOOT_H - 8)
  foot:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", PAD, 6)
  w.deleteBtn = button(foot, 68, "Delete", function()
    if draft and draft.ref then
      Editor.DeleteLine(draft.ref)
    end
  end, "danger")
  w.deleteBtn:SetPoint("LEFT", foot, "LEFT", 0, 0)
  w.saveBtn = button(foot, 76, "Save", Editor.Save, "accent")
  w.saveBtn:SetPoint("RIGHT", foot, "RIGHT", 0, 0)
  w.cancelBtn = button(foot, 68, "Cancel", Editor.RequestClose)
  w.cancelBtn:SetPoint("RIGHT", w.saveBtn, "LEFT", -6, 0)
  w.message = fontString(foot, 11.5, "statusRed", 76, -4, WIDTH - PAD * 2 - 76 - 156)
  w.message:SetWordWrap(true)
  w.message:SetMaxLines(2)

  local bar = CreateFrame("Frame", nil, frame, "BackdropTemplate")
  bar:SetSize(WIDTH - PAD * 2, FOOT_H - 6)
  bar:SetPoint("BOTTOMLEFT", frame, "BOTTOMLEFT", PAD, 4)
  bar:SetFrameLevel(foot:GetFrameLevel() + 10)
  bar:EnableMouse(true)
  RF.Theme.ApplyBackdrop(bar, "bgCard", "statusAmber")
  fontString(bar, 13, "textPrimary", 10, -12, 180):SetText("Discard changes?")
  w.discardBtn = button(bar, 80, "Discard", confirmDiscard, "danger")
  w.keepBtn = button(bar, 104, "Keep editing", hideAsk)
  w.keepBtn:SetPoint("RIGHT", bar, "RIGHT", -6, 0)
  w.discardBtn:SetPoint("RIGHT", w.keepBtn, "LEFT", -6, 0)
  bar:Hide()
  w.ask = bar
end

local function build()
  if w.frame then
    return
  end
  w.rows, w.boxes, w.hints, w.counters, w.drops, w.toggles, w.swatches, w.sections, w.tabs = {}, {}, {}, {}, {}, {}, {}, {}, {}
  local frame = CreateFrame("Frame", "RoomFortyReminderEditor", ui.frame, "BackdropTemplate")
  frame:SetSize(WIDTH, 540)
  frame:SetFrameLevel(ui.mouse:GetFrameLevel() + 30)
  -- Clicks and the wheel stop here, not on the lanes under it.
  frame:EnableMouse(true)
  frame:EnableMouseWheel(true)
  frame:SetScript("OnMouseWheel", function() end)
  RF.Theme.ApplyGlassFrame(frame, "bgShell", { hairlineKey = "accentCyan" })
  frame:Hide()
  w.frame = frame

  w.title = fontString(frame, 13, "textPrimary", PAD + 2, -9, WIDTH - 60)
  w.closeBtn = RF.Widgets.CreateButton(frame, { glyph = "close", width = 24, height = 24, iconSize = 11, onClick = Editor.RequestClose })
  w.closeBtn:SetPoint("TOPRIGHT", frame, "TOPRIGHT", -PAD, -4)
  buildPreview(frame)
  w.scroll = RF.Widgets.CreateScrollContainer(frame, {
    top = HEADER_H + PREVIEW_H + 6, bottom = FOOT_H + 2, left = PAD, right = PAD,
    childWidth = FORM_W, fixedChildWidth = true,
  })
  buildForm()
  buildFooter(frame)

  local esc = CreateFrame("Frame", "RoomFortyReminderEditorEsc", frame)
  esc:Hide()
  w.esc = esc
  -- Escape hides the top dialog. Asking first means standing up again next frame.
  esc:SetScript("OnHide", function(self)
    if self:IsShown() then
      return -- hidden with the whole window
    end
    RF.Widgets.PopDialog(self, true)
    if draft then
      Editor.RequestClose()
      if draft then
        C_Timer.After(0, Editor.Retop)
      end
    end
  end)
end

-- ---- Opening ------------------------------------------------------------------------

-- From under the toolbar down to the footer; returns the offset of its top.
local function fitHeight()
  local top = -(host.above - Canvas.RULER_H)
  local height = ui.frame:GetHeight() + top - host.below
  w.frame:SetHeight(height)
  w.viewH = height - (HEADER_H + PREVIEW_H + 6) - (FOOT_H + 2) -- of the scrolled form
  return top
end

--- The window has another size.
function Editor.Resized()
  if w.frame and draft then
    fitHeight()
    w.scroll.UpdateScrollRange()
  end
end

local function show(T, line)
  build()
  Edit().CloseOrphans() -- it would cover us
  local view = state.view
  local top = fitHeight()
  w.frame:ClearAllPoints()
  -- Beside the line: on the left when it is in the right half.
  if Canvas.NAMES_W + (T - view.from) * view.pps > ui.frame:GetWidth() / 2 then
    w.frame:SetPoint("TOPLEFT", ui.frame, "TOPLEFT", 2, top) -- to the edge: over the colors of the abilities too
  else
    w.frame:SetPoint("TOPRIGHT", ui.frame, "TOPRIGHT", -2, top)
  end
  local scale = ui.frame:GetScale()
  for _, d in pairs(w.drops) do
    d.menu:SetScale(scale)
  end

  local own = not draft.plan
  w.title:SetText(draft.new and "New reminder" or draft.plan and "Edit plan line"
    or draft.pasted and "Edit pasted line" or "Edit reminder")
  local note = draft.plan and "Changes here are only for you. The raid's plan stays as it is."
    or draft.shared and "Pasted: applies to every boss without a plan."
    or draft.pasted and "A new paste for this boss replaces this."
  w.note:SetText(note or "")
  local function visible(frame, on)
    frame[on and "Show" or "Hide"](frame)
  end
  visible(w.noteRow, note)
  visible(w.specRow, not draft.pasted)

  local c = draft.cur
  w.sections.audio:SetExpanded(true, true)
  w.sections.glow:SetExpanded(c.glow ~= "" or c.glowOff, true)
  w.boxes.text.placeholder:SetText("What it says")

  -- Read once, out of combat. Any surprise leaves the ID box.
  draft.spells = Spellbook.Read()
  visible(w.deleteBtn, not draft.new and own)

  w.frame:Show()
  w.ask:Hide()
  w.preview.mode = nil
  fill()
  for _, box in pairs(w.boxes) do
    box:SetCursorPosition(0)
  end
  w.scroll.ScrollToTop()
  w.preview:SetScript("OnUpdate", tickPreview)
  Editor.Retop()
end

-- What you haven't touched follows the line as it is now.
local function follow(line)
  local fresh = valuesOf(line, ui.model)
  for key, value in pairs(fresh) do
    if sameValue(key, draft.cur[key], draft.orig[key]) then
      draft.cur[key] = value
    end
    draft.orig[key] = value
  end
  draft.fixed = fixedOf(line)
end

--- The window is showing a boss: what was put away on it comes back, unsaved.
function Editor.Restore()
  if draft or not kept or not ui.frame:IsShown() or kept.bossKey ~= ui.model.bossKey
    or inCombat() or pullRunning() then
    return
  end
  local line
  if not kept.new then
    line = Edit().Find(kept.ref)
    if not line or line.readOnly then
      kept = nil
      lineGone()
      return
    end
  end
  draft, kept = kept, nil
  draft.away = nil
  if line then
    follow(line)
  end
  show(line and line.absT or Editor.ParseTime(draft.cur.time) or 0, line)
end

--- The window is on show again. Only what hiding the interface put away comes
--- back here: the model is then the one it was, so no rebuild has to come first.
function Editor.Shown()
  if kept and kept.away then
    Editor.Restore()
  end
  Editor.Retop() -- the window has just gone on the Escape stack over us
end

-- No editor in combat or while a pull counts down (Simulate's words).
local function refused()
  if inCombat() then
    return true
  end
  if pullRunning() then
    Edit().Say("A pull timer is running.")
    return true
  end
  return false
end

--- A new reminder at `T`. Nothing is stored until Save.
function Editor.OpenNew(T)
  if refused() or Editor.Guard(function()
    Editor.OpenNew(T)
  end) then
    return
  end
  -- One you were typing here comes back instead of a blank one that would replace it.
  if kept and kept.new and kept.bossKey == ui.model.bossKey then
    Editor.Restore()
    if draft then
      Edit().Say("This is your unsaved reminder from before.")
      return
    end
  end
  local values = blank(T)
  draft = { new = true, bossKey = ui.model.bossKey, fixed = {}, orig = values, cur = copy(values) }
  show(T)
  w.boxes.text:SetFocus()
end

--- Change `line`. Read-only lines don't open.
function Editor.OpenLine(line)
  if not line or line.readOnly or refused() then
    return
  end
  if Editor.IsEditing(line) then
    Editor.Retop()
    return
  end
  local ref = { id = line.id, bucketKey = line.bucketKey }
  if Editor.Guard(function()
    Editor.OpenLine(Edit().Find(ref))
  end) then
    return
  end
  -- The line a kept draft is about: opening it goes on where you were.
  if kept and not kept.new and kept.bossKey == ui.model.bossKey and Canvas.IsLine(kept.ref, line) then
    Editor.Restore()
    return
  end
  local values = valuesOf(line, ui.model)
  draft = {
    ref = ref, bossKey = ui.model.bossKey, orig = values, cur = copy(values),
    plan = line.kind ~= "personal", pasted = line.source == "paste", shared = line.sharedPaste,
    fixed = fixedOf(line),
  }
  show(line.absT, line)
end

--- The window built a new model: what you haven't touched follows the line.
function Editor.ModelChanged()
  if not draft then
    return
  end
  if ui.model.bossKey ~= draft.bossKey then
    Editor.PutAway()
    return
  end
  if draft.new then
    refresh()
    return
  end
  local line = currentLine()
  if not line or line.readOnly then
    local lost = dirty()
    Editor.Close()
    if lost then
      lineGone()
    end
    return
  end
  follow(line)
  fill()
end

function Editor.IsOpen()
  return draft ~= nil
end

--- Is this line (`id`, `bucketKey`) the one in the editor?
function Editor.IsEditing(line)
  return draft ~= nil and draft.ref ~= nil and Canvas.IsLine(draft.ref, line)
end

function Editor.IsDirty()
  return dirty()
end

function Editor.Frames()
  return w
end

--- As after a `/reload`: no kept draft.
function Editor.ResetForTests()
  kept = nil
end

--- Once, when the window is built. No frames until something is opened.
function Editor.Setup(windowHost)
  host = windowHost
  ui, state = host.ui, host.state
  RF.RegisterCallback("PULL_STARTED", Editor, function(_, sec)
    if (tonumber(sec) or 0) > 0 then
      Editor.PutAway()
    end
  end)
  -- Called off with the window still open: what the timer put away comes back.
  RF.RegisterCallback("PULL_CANCELED", Editor, function()
    local frame = ui.frame
    local hidden = frame.IsVisible ~= nil and not frame:IsVisible() -- the whole interface is (Alt-Z)
    if hidden and frame:IsShown() and kept and kept.bossKey == ui.model.bossKey then
      kept.away = true -- comes back with the interface
    end
    if not hidden and not Reminders.Engine.IsSimulating() then
      Editor.Restore()
    end
  end)
end

return Editor
