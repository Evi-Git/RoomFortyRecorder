-- [RoomForty_Timers] The only file that names fields Blizzard hides in a fight.
-- Hidden values go straight to a widget: never compared, joined, stored or printed.

local RF = _G.RoomForty
local Timers = RF.Timers
local Sealed = {}
Timers.Sealed = Sealed

local NAME_FALLBACK = "Boss ability"
local ICON_FALLBACK = "Interface\\Icons\\INV_Misc_QuestionMark"
local WARNING_FALLBACK = "Boss warning"
-- EncounterEventColorTrigger: 1 timer bar, 2 its last seconds.
local COLOR_BAR, COLOR_SOON = 1, 2

-- Asking first whether it is hidden: a hidden value can't be compared with nil.
local function missing(value)
  return not RF.IsSecret(value) and value == nil
end

local function handed(fn, widget, source, extra)
  local ok, done = pcall(fn, widget, source, extra)
  return ok and done == true
end

local function fromBlizzard(rec)
  return rec.id ~= nil and rec.sealed ~= nil
end

local function nameInto(fontString, rec)
  local value = rec.label
  if value == nil then value = rec.sealed.spellName end
  if missing(value) then return false end
  fontString:SetText(value)
  return true
end

function Sealed.PutName(fontString, rec)
  if not handed(nameInto, fontString, rec) then
    pcall(fontString.SetText, fontString, NAME_FALLBACK)
  end
end

local function iconInto(texture, rec)
  local value = rec.icon
  if value == nil then value = rec.sealed.iconFileID end
  if missing(value) then return false end
  texture:SetTexture(value)
  return true
end

-- From 12.2 a texture only takes a hidden icon that the game has marked as one. The
-- timeline's own isn't marked; what the game answers for the hidden spell is.
local function spellIconInto(texture, rec)
  if rec.icon ~= nil or not fromBlizzard(rec) then return false end
  local spellId = rec.sealed.spellID
  if missing(spellId) then return false end
  local icon = C_Spell.GetSpellTexture(spellId)
  if missing(icon) then return false end
  texture:SetTexture(icon)
  return true
end

function Sealed.PutIcon(texture, rec)
  local marked = type(Enum) == "table" and Enum.SecretCapability ~= nil
  if marked and handed(spellIconInto, texture, rec) then return end
  if not handed(iconInto, texture, rec) then
    pcall(texture.SetTexture, texture, ICON_FALLBACK)
  end
end

local function timerInto(statusBar, rec)
  local duration = C_EncounterTimeline.GetEventTimer(rec.id)
  if missing(duration) then return false end
  statusBar:SetTimerDuration(duration, Enum.StatusBarInterpolation.Immediate, Enum.StatusBarTimerDirection.RemainingTime)
  return true
end

--- True when the game moves the bar itself; else the caller sets the value as time passes.
function Sealed.PutBar(statusBar, rec)
  if fromBlizzard(rec) and handed(timerInto, statusBar, rec) then return true end
  pcall(statusBar.SetMinMaxValues, statusBar, 0, rec.duration)
  pcall(statusBar.SetValue, statusBar, rec.remaining)
end

local function colorInto(statusBar, rec)
  local color = C_EncounterTimeline.GetEventColor(rec.id, COLOR_BAR)
  local r, g, b = color:GetRGB()
  if missing(r) then return false end
  statusBar:SetStatusBarColor(r, g, b)
  return true
end

function Sealed.PutColor(statusBar, rec)
  if fromBlizzard(rec) and handed(colorInto, statusBar, rec) then return end
  local c = RF.Theme.GetColor("accentCyan")
  pcall(statusBar.SetStatusBarColor, statusBar, c[1], c[2], c[3])
end

local function alphaInto(region, rec, trigger)
  local alpha = C_EncounterTimeline.GetEventColor(rec.id, trigger).a
  if missing(alpha) then return false end
  region:SetAlpha(alpha)
  return true
end

--- A choice to hide an ability reaches us as a transparent color.
function Sealed.PutShown(region, rec, which)
  if fromBlizzard(rec) and handed(alphaInto, region, rec, which == "big" and COLOR_SOON or COLOR_BAR) then return end
  pcall(region.SetAlpha, region, 1)
end

-- Blizzard's own marks for who a timer is about. Slots it doesn't fill stay clear.
local function roleInto(textures, rec, mask)
  local masks = type(Constants) == "table" and Constants.EncounterTimelineIconMasks
  for i = 1, #textures do textures[i]:Show() end
  C_EncounterTimeline.SetEventIconTextures(rec.id,
    masks and masks["EncounterTimeline" .. mask .. "Icons"] or (mask == "Role" and 896 or 127), textures)
  return true
end

function Sealed.PutRole(role, other, rec)
  if fromBlizzard(rec) and handed(roleInto, role, rec, "Role") and handed(roleInto, other, rec, "Other") then return end
  for i = 1, #role do role[i]:Hide() end
  for i = 1, #other do other[i]:Hide() end
end

local function warningInto(fontString, warning)
  local info = warning.sealed
  local text = info.text
  if missing(text) then return false end
  fontString:SetFormattedText(text, info.casterName, info.targetName)
  return true
end

function Sealed.PutWarning(fontString, warning)
  if not handed(warningInto, fontString, warning) then
    pcall(fontString.SetText, fontString, WARNING_FALLBACK)
  end
end

local function warningColorInto(fontString, warning)
  local color = warning.sealed.color
  if missing(color) then return false end
  fontString:SetTextColor(color:GetRGB())
  -- "No message" for an ability arrives as a see-through color.
  fontString:SetAlpha(color.a)
  return true
end

function Sealed.PutWarningColor(fontString, warning)
  handed(warningColorInto, fontString, warning)
end

--- A warning of our own, for the test.
function Sealed.MadeUpWarning(text, duration)
  return { duration = duration, severity = 2, sealed = { text = text } }
end

--- A warning as the rest of the addon sees it, plus whether Blizzard would play its
--- sound and whether it was told not to show it.
function Sealed.Warning(info)
  if RF.IsSecret(info) or type(info) ~= "table" then return nil end
  local warning = {
    duration = RF.SafeNumber(info.duration),
    severity = RF.SafeNumber(info.severity),
    sealed = info,
  }
  local play, show = info.shouldPlaySound, info.shouldShowWarning
  return warning, not RF.IsSecret(play) and play == true, not RF.IsSecret(show) and show == false
end

--- True when Blizzard marks the event below its highest level, false when at it,
--- nil when we can't read it. Out of a fight only.
function Sealed.EventIsMild(eventId)
  local api = _G.C_EncounterEvents
  if type(api) ~= "table" or type(api.GetEventInfo) ~= "function" then return nil end
  local ok, info = pcall(api.GetEventInfo, eventId)
  if not ok or RF.IsSecret(info) or type(info) ~= "table" then return nil end
  local level = RF.SafeNumber(info.severity)
  if not level then return nil end
  local levels = type(Enum) == "table" and Enum.EncounterEventSeverity
  return level < (levels and levels.High or 2)
end

--- Spell of one of Blizzard's encounter events, or nil.
function Sealed.EventSpell(eventId)
  local api = _G.C_EncounterEvents
  if type(api) ~= "table" or type(api.GetEventInfo) ~= "function" then return nil end
  local ok, info = pcall(api.GetEventInfo, eventId)
  if not ok or RF.IsSecret(info) or type(info) ~= "table" then return nil end
  return RF.SafeNumber(info.spellID)
end
