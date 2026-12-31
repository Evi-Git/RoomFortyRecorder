-- [RoomForty_Auras] The guild's sound rules on the /tk Auras page: hear one, or mute it
-- for yourself.

local RF = _G.RoomForty
local Rules = RF.Auras.Rules
local Page = {}
RF.Auras.SoundsPage = Page

local ROW_H = 40
local frame = nil

local function line(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color, "window")
  fs:SetJustifyH("LEFT")
  fs:SetWordWrap(false)
  return fs
end

local function bossName(doc)
  if doc == "always" then return "Every boss" end
  local data = RF.GetData()
  for _, plan in ipairs(data and type(data.plans) == "table" and data.plans or {}) do
    local name = tostring(plan.encounterId) == doc and (plan.bossName or plan.name)
    if name then return name end
  end
  return "Boss " .. doc
end

local ON = { gain = "lands on", stack = "stacks on", fade = "fades from" }
local UNIT = { me = "you", cotank = "your co-tank", raid = "anyone", boss = "the boss" }

local function play(rule)
  if not RF.Audio.PlayFile(Rules.SoundFile(rule.sound), "Auras", false) then
    RF.Print("Nothing played: sound is off in /tk settings.")
  end
end

local function newRow(parent, width, i)
  local row = CreateFrame("Frame", nil, parent)
  row:SetSize(width, ROW_H)
  row:SetPoint("TOPLEFT", parent, "TOPLEFT", 0, -22 - (i - 1) * ROW_H)
  row.name = line(row, 14, "textPrimary")
  row.name:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -4)
  row.name:SetWidth(width - 190)
  row.info = line(row, 12.5, "textSecondary")
  row.info:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -22)
  row.info:SetWidth(width - 190)
  row.mute = RF.Widgets.CreateButton(row, { label = "Mute", width = 76, height = 24, onClick = function()
    Rules.SetMuted(row.rule.id, not Rules.IsMuted(row.rule.id))
  end })
  row.mute:SetPoint("RIGHT", row, "RIGHT", -14, 0)
  row.play = RF.Widgets.CreateButton(row, { label = "Play", width = 56, height = 24, onClick = function() play(row.rule) end })
  row.play:SetPoint("RIGHT", row.mute, "LEFT", -8, 0)
  return row
end

--- The list, `width` wide, as a child of `parent`.
function Page.Paint(parent, width)
  if not frame then
    frame = CreateFrame("Frame", nil, parent)
    frame.rows = {}
    frame.title = line(frame, 13, "textSecondary")
    frame.title:SetPoint("TOPLEFT", frame, "TOPLEFT", 0, 0)
  end
  local all = Rules.All()
  frame.title:SetText(#all > 0 and "The guild's sounds" or "The guild has no sounds yet, or the Toolkit hasn't synced them.")
  for i, entry in ipairs(all) do
    local row = frame.rows[i] or newRow(frame, width, i)
    frame.rows[i], row.rule = row, entry.rule
    local rule = entry.rule
    local muted = Rules.IsMuted(rule.id)
    row:Show()
    row.name:SetText(tostring(rule.name or rule.spellId))
    row.info:SetText(string.format("%s: %s %s, %s%s", bossName(entry.doc), ON[rule.on], UNIT[rule.unit],
      RF.Sounds.Label(rule.sound), muted and " (muted)" or ""))
    row.mute:SetLabel(muted and "Unmute" or "Mute")
    row:SetAlpha(muted and 0.6 or 1)
  end
  for i = #all + 1, #frame.rows do frame.rows[i]:Hide() end
  frame:SetSize(width, 22 + #all * ROW_H)
  return frame
end
