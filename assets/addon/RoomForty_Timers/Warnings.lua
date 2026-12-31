-- [RoomForty_Timers] Blizzard's boss warnings as our own lines, newest nearest the
-- middle of the screen. The text is hidden from us, so a line keeps its own.

local RF = _G.RoomForty
local Timers = RF.Timers
local Warnings = {}
Timers.Warnings = Warnings

local MAX, FALLBACK_SECONDS, WIDTH = 3, 3, 700
-- EncounterEventSeverity
local HIGH = 2

local shown, idle = {}, {} -- newest first, and the unused

local function newLine(parent)
  local line = CreateFrame("Frame", nil, parent)
  line:SetFrameStrata("HIGH")
  line.text = line:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  line.text:SetPoint("CENTER", line, "CENTER", 0, 0)
  line.text:SetWidth(WIDTH)
  line.text:SetJustifyH("CENTER")
  line.text:SetWordWrap(false)
  return line
end

local function styleLine(line, st, level)
  line:SetSize(WIDTH, st.warnFont + 6)
  line.text:SetAlpha(1)
  RF.Theme.StyleFontString(line.text, st.warnFont, level == HIGH and "statusRed" or "textPrimary", "hud")
end

-- Away from the middle: down when the anchor sits below it, up when above.
local function layout(st)
  local def = Timers.Display.ANCHORS.timersWarnings
  local saved = RF.Profile.GetAnchor("timersWarnings", def.default) or def.default
  local up = (saved.y or 0) > 0
  local anchor = Timers.Display.Anchor("timersWarnings")
  for i = 1, #shown do
    local line = shown[i]
    local offset = (i - 1) * (st.warnFont + 6)
    line:ClearAllPoints()
    if up then
      line:SetPoint("BOTTOM", anchor, "BOTTOM", 0, offset)
    else
      line:SetPoint("TOP", anchor, "TOP", 0, -offset)
    end
  end
end

local function drop(index)
  local line = table.remove(shown, index)
  line:Hide()
  idle[#idle + 1] = line
end

function Warnings.Add(warning)
  if not RF.IsWoW or (RF.Preview and RF.Preview.IsActive()) then return end
  local st = Timers.Display.Style()
  if not st.warnings then return end
  if #shown >= MAX then drop(#shown) end
  local line = table.remove(idle) or newLine(Timers.Display.Anchor("timersWarnings"))
  table.insert(shown, 1, line)
  styleLine(line, st, warning.severity)
  Timers.Sealed.PutWarning(line.text, warning)
  Timers.Sealed.PutWarningColor(line.text, warning)
  line.ends = RF.Now() + (warning.duration or FALLBACK_SECONDS)
  layout(st)
  line:Show()
  Timers.Display.Wake()
end

--- Drop the ones whose time is up. True while any is left.
function Warnings.Update(now)
  local dropped = false
  for i = #shown, 1, -1 do
    if now >= shown[i].ends then
      drop(i)
      dropped = true
    end
  end
  if dropped and #shown > 0 then layout(Timers.Display.Style()) end
  return #shown > 0
end

function Warnings.Clear()
  for i = #shown, 1, -1 do drop(i) end
end

function Warnings.Shown()
  return shown
end

RF.RegisterCallback("TIMERS_WARNING", Warnings, function(_, warning) Warnings.Add(warning) end)
RF.RegisterCallback("ENCOUNTER_ENDED", Warnings, Warnings.Clear)
RF.RegisterCallback("PREVIEW_ENTERED", Warnings, Warnings.Clear)

if RF.IsWoW and RF.Preview then
  local def = Timers.Display.ANCHORS.timersWarnings
  local SAMPLES = { "Big hit on you in 3", "Adds are coming" }
  RF.Preview.RegisterGroup({
    id = "timerWarnings", anchorKey = "timersWarnings", label = def.label, page = "timers", needs = { "modules.Timers.enabled", "timers.warnings" }, tagAt = "BOTTOMRIGHT",
    width = def.width, height = def.height, savePoint = def.savePoint, default = def.default,
    rows = {
      { kind = "slider", key = "timers.warningFontSize", label = "Text size", min = 14, max = 44, step = 2 },
      { kind = "toggle", key = "timers.warnings", label = "Show warnings" },
    },
    build = function(stage, samples)
      for i = 1, #SAMPLES do samples[i] = newLine(stage) end
    end,
    layout = function(stage, samples)
      local st = Timers.Display.Style()
      for i = 1, #samples do
        local line = samples[i]
        styleLine(line, st)
        line:SetFrameStrata("DIALOG")
        line:ClearAllPoints()
        line:SetPoint("TOP", stage, "TOP", 0, -(i - 1) * (st.warnFont + 6))
        line.text:SetText(SAMPLES[i])
      end
      return 0, 0, stage:GetWidth(), #samples * (st.warnFont + 6)
    end,
  })
end
