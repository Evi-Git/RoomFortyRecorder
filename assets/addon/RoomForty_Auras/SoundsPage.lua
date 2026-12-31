-- [RoomForty_Auras] The guild's sound rules on the /tk Auras page: hear one, or mute it
-- for yourself.

local RF = _G.RoomForty
local Rules = RF.Auras.Rules
local Page = {}
RF.Auras.SoundsPage = Page

local ROW_H, NOTE_H = 40, 16
local BATCH = 30 -- rows made at a time: a guild can have hundreds of rules
local frame = nil
local shown = BATCH

local function line(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color, "window")
  fs:SetJustifyH("LEFT")
  fs:SetWordWrap(false)
  return fs
end

local ON = { gain = "lands on", stack = "stacks on", fade = "fades from" }
local UNIT = { me = "you", cotank = "your co-tank", raid = "anyone", boss = "the boss" }

local function play(rule)
  if not RF.Audio.PlayFile((Rules.SoundFile(rule.sound)), "Auras", false) then
    RF.Print("Nothing played: sound is off in /tk settings.")
  end
end

local function newRow(parent, width)
  local row = CreateFrame("Frame", nil, parent)
  row.name = line(row, 14, "textPrimary")
  row.name:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -4)
  row.name:SetWidth(width - 190)
  row.info = line(row, 12.5, "textSecondary")
  row.info:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -22)
  row.info:SetWidth(width - 190)
  row.note = line(row, 12, "statusAmber")
  row.note:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -38)
  row.note:SetWidth(width - 28)
  row.mute = RF.Widgets.CreateButton(row, { label = "Mute", width = 76, height = 24, onClick = function()
    Rules.SetMuted(row.rule.id, not Rules.IsMuted(row.rule.id))
  end })
  row.mute:SetPoint("TOPRIGHT", row, "TOPRIGHT", -14, -8)
  row.play = RF.Widgets.CreateButton(row, { label = "Play", width = 56, height = 24, onClick = function() play(row.rule) end })
  row.play:SetPoint("RIGHT", row.mute, "LEFT", -8, 0)
  return row
end

-- What to say under a rule: why I don't hear it, and a sound the game can't play.
local function noteFor(rule, difficulty, identity, roster)
  local out = {}
  local silent = Rules.Silent(rule, difficulty, identity, roster)
  if silent then out[#out + 1] = silent end
  local _, own = Rules.SoundFile(rule.sound)
  if not own then out[#out + 1] = "can't be played as an aura sound, plays your warning sound" end
  return table.concat(out, " · "), silent ~= nil
end

--- The list, `width` wide, as a child of `parent`.
function Page.Paint(parent, width)
  if not frame then
    frame = CreateFrame("Frame", nil, parent)
    frame.rows = {}
    frame.title = line(frame, 13, "textSecondary")
    frame.title:SetPoint("TOPLEFT", frame, "TOPLEFT", 0, 0)
    frame.more = RF.Widgets.CreateButton(frame, { label = "Show more", width = 160, height = 24, onClick = function()
      shown = shown + BATCH
      RF.Settings.Refresh()
    end })
  end
  local all = Rules.All()
  frame.title:SetText(#all > 0 and "The guild's sounds" or "The guild has no sounds yet, or the Toolkit hasn't synced them.")
  local count = math.min(#all, shown)
  local difficulty, identity = Rules.Difficulty(), RF.GetPlayerIdentity()
  local data = RF.GetData()
  local y = 22
  for i = 1, count do
    local row = frame.rows[i] or newRow(frame, width)
    frame.rows[i] = row
    local rule = all[i].rule
    row.rule = rule
    local note, silent = noteFor(rule, difficulty, identity, data and data.roster)
    local height = note == "" and ROW_H or ROW_H + NOTE_H
    row:SetSize(width, height)
    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", frame, "TOPLEFT", 0, -y)
    row:Show()
    y = y + height
    row.name:SetText(tostring(rule.name or rule.spellId))
    row.info:SetText(string.format("%s: %s %s, %s", Rules.BossName(all[i].doc), ON[rule.on], UNIT[rule.unit],
      RF.Sounds.Label(rule.sound)))
    row.note:SetText(note)
    row.note:SetShown(note ~= "")
    row.mute:SetLabel(Rules.IsMuted(rule.id) and "Unmute" or "Mute")
    row:SetAlpha(silent and 0.6 or 1)
  end
  for i = count + 1, #frame.rows do frame.rows[i]:Hide() end
  frame.more:SetShown(#all > count)
  frame.more:ClearAllPoints()
  frame.more:SetPoint("TOPLEFT", frame, "TOPLEFT", 14, -y - 4)
  if #all > count then y = y + 32 end
  frame:SetSize(width, y)
  return frame
end
