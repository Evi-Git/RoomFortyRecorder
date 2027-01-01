-- [RoomForty_Auras] The guild's rules on the /tk Auras page: hear one's sound, mute it or
-- hide its picture, for yourself.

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
local PICTURE = { icon = "icon", bar = "bar", text = "big text", ring = "ring", glow = "glow on raid frames" }

local function play(rule)
  if not RF.Audio.PlayFile((Rules.SoundFile(rule.sound)), "Auras", false) then
    RF.Print("Nothing played: sound is off in /tk settings.")
  end
end

local function newRow(parent, width)
  local row = CreateFrame("Frame", nil, parent)
  row.name = line(row, 14, "textPrimary")
  row.name:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -4)
  row.info = line(row, 12.5, "textSecondary")
  row.info:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -22)
  row.note = line(row, 12, "statusAmber")
  row.note:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -38)
  row.note:SetWidth(width - 28)
  row.mute = RF.Widgets.CreateButton(row, { label = "Mute", width = 76, height = 24, onClick = function()
    Rules.SetMuted(row.rule.id, not Rules.IsMuted(row.rule.id))
  end })
  row.mute:SetPoint("TOPRIGHT", row, "TOPRIGHT", -14, -8)
  row.play = RF.Widgets.CreateButton(row, { label = "Play", width = 56, height = 24, onClick = function() play(row.rule) end })
  row.play:SetPoint("RIGHT", row.mute, "LEFT", -8, 0)
  row.hide = RF.Widgets.CreateButton(row, { label = "Hide", width = 76, height = 24, onClick = function()
    Rules.SetHidden(row.rule.id, not Rules.IsHidden(row.rule.id))
  end })
  return row
end

-- The buttons of what the rule has, from the right, and the text in front of them.
local function fit(row, entry, width)
  row.mute:SetShown(entry.sound)
  row.play:SetShown(entry.sound)
  row.hide:SetShown(entry.picture)
  row.hide:ClearAllPoints()
  if entry.sound then
    row.hide:SetPoint("RIGHT", row.play, "LEFT", -8, 0)
  else
    row.hide:SetPoint("TOPRIGHT", row, "TOPRIGHT", -14, -8)
  end
  local buttons = (entry.sound and 148 or 0) + (entry.picture and 84 or 0)
  row.name:SetWidth(width - 42 - buttons)
  row.info:SetWidth(width - 42 - buttons)
end

-- What to say under a rule: why I don't hear or see it, and what the game can't do.
-- Second, whether nothing of it is for me.
local function noteFor(entry, difficulty, identity, roster)
  local rule, out = entry.rule, {}
  local muted, hidden = entry.sound and Rules.IsMuted(rule.id), entry.picture and Rules.IsHidden(rule.id)
  local notForMe = Rules.NotForMe(rule, difficulty, identity, roster)
  if muted then out[#out + 1] = "muted" end
  if hidden then out[#out + 1] = "picture hidden" end
  if notForMe then out[#out + 1] = notForMe end
  if entry.sound and not select(2, Rules.SoundFile(rule.sound)) then
    out[#out + 1] = "can't be played as an aura sound, plays your warning sound"
  end
  local pictures = RF.Auras.Pictures
  if entry.picture and pictures and pictures.IsLeftOut(rule, entry.doc) then out[#out + 1] = "no room for its picture" end
  return table.concat(out, " · "), notForMe ~= nil or (muted or not entry.sound) and (hidden or not entry.picture)
end

-- "lands on you, Raid Warning + icon", or for a picture alone "on you, icon".
local function describe(entry)
  local rule = entry.rule
  local picture = entry.picture and PICTURE[rule.show.as]
  if not entry.sound then return string.format("on %s, %s", UNIT[rule.unit], picture) end
  return string.format("%s %s, %s%s", ON[rule.on], UNIT[rule.unit], RF.Sounds.Label(rule.sound), picture and " + " .. picture or "")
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
  local all = Rules.Listed()
  frame.title:SetText(#all > 0 and "The guild's sounds and pictures"
    or "The guild has no sounds or pictures yet, or the Toolkit hasn't synced them.")
  local count = math.min(#all, shown)
  local difficulty, identity = Rules.Difficulty(), RF.GetPlayerIdentity()
  local data = RF.GetData()
  local y = 22
  for i = 1, count do
    local row = frame.rows[i] or newRow(frame, width)
    frame.rows[i] = row
    local rule = all[i].rule
    row.rule = rule
    fit(row, all[i], width)
    local note, off = noteFor(all[i], difficulty, identity, data and data.roster)
    local height = note == "" and ROW_H or ROW_H + NOTE_H
    row:SetSize(width, height)
    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", frame, "TOPLEFT", 0, -y)
    row:Show()
    y = y + height
    row.name:SetText(tostring(rule.name or rule.spellId))
    row.info:SetText(Rules.BossName(all[i].doc) .. ": " .. describe(all[i]))
    row.note:SetText(note)
    row.note:SetShown(note ~= "")
    row.mute:SetLabel(Rules.IsMuted(rule.id) and "Unmute" or "Mute")
    row.hide:SetLabel(Rules.IsHidden(rule.id) and "Show" or "Hide")
    row:SetAlpha(off and 0.6 or 1)
  end
  for i = count + 1, #frame.rows do frame.rows[i]:Hide() end
  frame.more:SetShown(#all > count)
  frame.more:ClearAllPoints()
  frame.more:SetPoint("TOPLEFT", frame, "TOPLEFT", 14, -y - 4)
  if #all > count then y = y + 32 end
  frame:SetSize(width, y)
  return frame
end
