-- [RoomForty_Reminders] NSRT / Viserio / Toolkit note parser & formatter
-- (Wave 6.1a — Pure Lua 5.1).
--
-- Parses pasted notes in the exact format emitted by `src/renderer/plans/export.ts`:
--   EncounterID:3513;Difficulty:Mythic;Name:Kith'ix;
--   time:13;ph:1;tag:Jawnathanx;spellid:51271;countdown:3;dur:8;text:Stack on me;
--   time:30;ph:1;tag:healer;text:Stack in the middle;
-- plus the NSRT fields `glowunit:<names>` (raid frames to glow), `colors:r g b a`
-- and untimed `assign:<text>;tag:<who>` ready-check lines.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local NoteParser = {}
Reminders.NoteParser = NoteParser

local DIFFICULTY_ID = {
  normal = 14,
  heroic = 15,
  mythic = 16,
  lfr = 17,
}

local RAID_ICON_TEX = {
  [1] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_1:0|t", -- Star
  [2] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_2:0|t", -- Circle
  [3] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_3:0|t", -- Diamond
  [4] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_4:0|t", -- Triangle
  [5] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_5:0|t", -- Moon
  [6] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_6:0|t", -- Square
  [7] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_7:0|t", -- Cross
  [8] = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_8:0|t", -- Skull
}

--- Replace `{rt1}`..`{rt8}` and `{spell:12345}` tokens for on-screen rendering.
function NoteParser.FormatText(raw)
  if type(raw) ~= "string" then
    return ""
  end
  local out = string.gsub(raw, "{[Rr][Tt]([1-8])}", function(idx)
    return RAID_ICON_TEX[tonumber(idx)] or ""
  end)
  out = string.gsub(out, "{[Ss][Pp][Ee][Ll][Ll]:(%d+)}", function(idStr)
    local id = tonumber(idStr)
    if id and type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
      local ok, name = pcall(C_Spell.GetSpellName, id)
      if ok and name and not RF.IsSecret(name) then
        return name
      end
    end
    return "Spell #" .. idStr
  end)
  return out
end

--- Strip formatting markup for clean TTS speech.
function NoteParser.ToSpeechText(raw)
  if type(raw) ~= "string" then
    return ""
  end
  local names = {
    [1] = "Star", [2] = "Circle", [3] = "Diamond", [4] = "Triangle",
    [5] = "Moon", [6] = "Square", [7] = "Cross", [8] = "Skull",
  }
  local out = string.gsub(raw, "{[Rr][Tt]([1-8])}", function(idx)
    return names[tonumber(idx)] or ""
  end)
  out = string.gsub(out, "{[Ss][Pp][Ee][Ll][Ll]:(%d+)}", function(idStr)
    local id = tonumber(idStr)
    if id and type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
      local ok, name = pcall(C_Spell.GetSpellName, id)
      if ok and name and not RF.IsSecret(name) then
        return name
      end
    end
    return ""
  end)
  out = string.gsub(out, "|c%x%x%x%x%x%x%x%x", "")
  out = string.gsub(out, "|r", "")
  out = string.gsub(out, "|T[^|]+|t", "")
  out = string.gsub(out, "%s+", " ")
  return RF.Trim(out)
end

local function stripColorEscapes(raw)
  if type(raw) ~= "string" then
    return nil
  end
  local s = string.gsub(raw, "|c%x%x%x%x%x%x%x%x", "")
  s = string.gsub(s, "|r", "")
  s = RF.Trim(s)
  return s ~= "" and s or nil
end

local function parseSeconds(raw)
  if type(raw) ~= "string" then
    return tonumber(raw)
  end
  local sign, m, s = string.match(raw, "^(%-?)(%d+):(%d+%.?%d*)$")
  if m and s then
    local val = tonumber(m) * 60 + tonumber(s)
    return (sign == "-") and -val or val
  end
  return tonumber(raw)
end

local MAX_GLOW_UNITS = 10
NoteParser.MAX_GLOW_UNITS = MAX_GLOW_UNITS

--- Characters in `s` (a UTF-8 sequence counts once) and, with `cap`, `s` cut
--- after that many, never through a character.
function NoteParser.CharCount(s, cap)
  local count, cut = 0, s
  for i = 1, #s do
    local b = string.byte(s, i)
    if b < 0x80 or b >= 0xC0 then
      count = count + 1
      if cap and count == cap + 1 then
        cut = string.sub(s, 1, i - 1)
      end
    end
  end
  return count, cut
end

--- Normalize a color (`"r g b a"` or an `{r, g, b, a}` list, 0..1 or 0..255) to
--- `{r, g, b, a}` in 0..1. Returns nil unless r, g and b are all numbers, so a
--- malformed note or an inbound push can never hand junk to a texture call.
function NoteParser.ParseColors(raw)
  local n = {}
  if type(raw) == "string" then
    for tok in string.gmatch(raw, "[^%s,]+") do
      n[#n + 1] = tonumber(tok) or false
    end
  elseif type(raw) == "table" then
    for i = 1, 4 do
      n[i] = tonumber(raw[i]) or false
    end
  end
  if not (n[1] and n[2] and n[3]) then
    return nil
  end
  for i = 1, 4 do
    local v = n[i]
    if v and (v ~= v or v == math.huge or v == -math.huge) then
      return nil
    end
  end
  local scale = (n[1] > 1 or n[2] > 1 or n[3] > 1) and 255 or 1
  local function unit(v, div)
    return math.max(0, math.min(1, v / div))
  end
  local alpha = n[4] or scale
  return { unit(n[1], scale), unit(n[2], scale), unit(n[3], scale), unit(alpha, alpha > 1 and 255 or 1) }
end

--- Normalize `glowunit` (space-separated names, or a list) to a list of names.
function NoteParser.ParseGlowUnits(raw)
  local out = {}
  local function add(name)
    if type(name) == "string" and #out < MAX_GLOW_UNITS then
      local trimmed = RF.Trim(name)
      -- 64 characters, the server's limit; four bytes each at most.
      if trimmed ~= "" and #trimmed <= 64 * 4 and NoteParser.CharCount(trimmed) <= 64 then
        out[#out + 1] = trimmed
      end
    end
  end
  if type(raw) == "string" then
    for tok in string.gmatch(raw, "[^%s,]+") do
      add(tok)
    end
  elseif type(raw) == "table" then
    for i = 1, #raw do
      add(raw[i])
    end
  end
  return #out > 0 and out or nil
end

local function parseFields(line)
  local fields = {}
  -- UTF-8 safe `[^;]+` splitting preserves accented and CJK names (GQ-7).
  for part in string.gmatch(line, "[^;]+") do
    local k, v = string.match(part, "^%s*([%w_]+)%s*:%s*(.-)%s*$")
    if k and v then
      fields[string.lower(k)] = v
    end
  end
  return fields
end

--- Parse a pasted NSRT/Toolkit note string into boss blocks:
--- `{ { encounterId, difficultyId, bossName, reminders = {...}, staticLines = {...},
---      assignments = { { text, tag }, ... } }, ... }`
function NoteParser.Parse(text)
  if type(text) ~= "string" or RF.Trim(text) == "" then
    return {}
  end
  local blocks = {}
  local current = nil
  local seq = 0

  local function ensureBlock()
    if not current then
      current = {
        encounterId = 0,
        difficultyId = 16,
        bossName = "Pasted Note",
        reminders = {},
        staticLines = {},
        assignments = {},
      }
      blocks[#blocks + 1] = current
    end
    return current
  end

  for rawLine in string.gmatch(text .. "\n", "([^\r\n]*)\r?\n") do
    local line = RF.Trim(rawLine)
    if line ~= "" then
      local fields = parseFields(line)
      if fields.encounterid then
        local encId = tonumber(fields.encounterid) or 0
        local diffWord = string.lower(fields.difficulty or "mythic")
        local diffId = DIFFICULTY_ID[diffWord] or tonumber(fields.difficulty) or 16
        current = nil
        for i = 1, #blocks do
          -- Two notes pasted together may both have this boss: one block, not the last.
          if blocks[i].encounterId == encId and blocks[i].difficultyId == diffId then
            current = blocks[i]
          end
        end
        if not current then
          current = {
            encounterId = encId,
            difficultyId = diffId,
            bossName = fields.name or ("Encounter " .. tostring(encId)),
            reminders = {},
            staticLines = {},
            assignments = {},
          }
          blocks[#blocks + 1] = current
        end
      elseif fields.time and (fields.text or fields.spellid) then
        local blk = ensureBlock()
        local t = parseSeconds(fields.time)
        if t ~= nil then
          seq = seq + 1
          local ph = tonumber(fields.ph) or 1
          local spellId = tonumber(fields.spellid)
          local countdown = tonumber(fields.countdown)
          local dur = tonumber(fields.dur)
          -- GQ-7 quirk: clamp dur to time when time > 0 and time < dur.
          if dur and t > 0 and t < dur then
            dur = t
          end
          local ttsDisabled = false
          local ttsText = fields.tts
          if type(ttsText) == "string" and string.lower(RF.Trim(ttsText)) == "false" then
            ttsDisabled = true
            ttsText = nil
          end
          local displayType = fields.displaytype and string.lower(RF.Trim(fields.displaytype)) or nil
          blk.reminders[#blk.reminders + 1] = {
            id = "paste-" .. tostring(seq),
            source = "paste",
            timer = (ph > 1) and "phase" or "pull",
            prePull = (t < 0),
            t = t,
            ph = ph,
            pt = t,
            tag = fields.tag or "everyone",
            spellId = spellId,
            bossSpell = tonumber(fields.bossspell),
            text = fields.text or "",
            countdown = countdown,
            duration = dur,
            ttsDisabled = ttsDisabled,
            ttsText = ttsText,
            ttsTimer = tonumber(fields.ttstimer),
            soundName = stripColorEscapes(fields.sound),
            displayType = displayType,
            colors = NoteParser.ParseColors(fields.colors),
            glowUnits = NoteParser.ParseGlowUnits(fields.glowunit),
          }
        end
      elseif fields.assign and not fields.time then
        if fields.assign ~= "" then
          local blk = ensureBlock()
          blk.assignments[#blk.assignments + 1] = { text = fields.assign, tag = fields.tag or "everyone" }
        end
      else
        local blk = ensureBlock()
        blk.staticLines[#blk.staticLines + 1] = line
      end
    end
  end

  return blocks
end

return NoteParser
