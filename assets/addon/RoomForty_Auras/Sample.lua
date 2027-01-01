-- [RoomForty_Auras] Move on screen: made-up auras on plain frames, styled like the
-- live buttons.

local RF = _G.RoomForty
local Display, Healers, Pictures = RF.Auras.Display, RF.Auras.Healers, RF.Auras.Pictures

local ICONS = {
  "Interface\\Icons\\Spell_Shadow_ShadowWordPain", "Interface\\Icons\\Spell_Fire_Immolation",
  "Interface\\Icons\\Spell_Nature_CorrosiveBreath", "Interface\\Icons\\Spell_Frost_FrostNova",
  "Interface\\Icons\\Spell_Holy_PainSupression",
}
local NAMES = { "Burning", "Marked", "Poisoned", "Chilled", "Pain Suppression" }
local SIZE_ROWS = { { "Size", "Size", 16, 72, 2 }, { "BarWidth", "Bar width", 100, 400, 4 }, { "Max", "At most", 1, 10, 1 },
  { "Spacing", "Space between", 0, 20, 1 }, { "TextSize", "Text size", 8, 32, 1 } }

-- What Blizzard would put on sample `i`: icon `n`, time, stacks, and for every second one
-- the color of a debuff that can be dispelled.
local function fill(parts, i, n, look)
  parts.icon:SetTexture(ICONS[n])
  parts.time:SetText(tostring(4 + i * 3))
  parts.count:SetText(i == 2 and "3" or "")
  parts.bar:SetMinMaxValues(0, 1)
  parts.bar:SetValue(math.max(0.1, 1 - i * 0.15))
  if look.dispel and i % 2 == 1 then
    local color = RF.Theme.GetColor("accentCyan")
    for _, line in ipairs(parts.border) do line:SetVertexColor(color[1], color[2], color[3], 1) end
  end
end

local function group(d)
  local rows = {
    { kind = "dropdown", key = d.key .. "Style", label = "Style", options = { { "icons", "Icons" }, { "bars", "Bars" } } },
    { kind = "dropdown", key = d.key .. "Grow", label = "New ones go",
      options = { { "RIGHT", "Right" }, { "LEFT", "Left" }, { "DOWN", "Down" }, { "UP", "Up" } } },
  }
  for _, r in ipairs(SIZE_ROWS) do
    local label = r[1] == "Max" and not d.harmful and "At most of each kind" or r[2]
    rows[#rows + 1] = { kind = "slider", key = d.key .. r[1], label = label, min = r[3], max = r[4], step = r[5] }
  end
  rows[#rows + 1] = { kind = "toggle", key = d.key, label = "Show " .. string.lower(d.label) }

  return {
    id = "auras_" .. d.id, anchorKey = d.anchorKey, label = d.label, page = "auras",
    needs = { "modules.Auras.enabled", d.key },
    width = d.size, height = d.size, savePoint = "TOPLEFT", default = d.default, rows = rows,
    build = function(stage, samples)
      for i = 1, 10 do
        local sample = CreateFrame("Frame", nil, stage)
        samples[i] = sample
        sample.parts = Display.MakeParts(sample)
      end
    end,
    layout = function(stage, samples)
      local look = Display.Look(d)
      local w, h, gap, grow = look.width, look.height, look.spacing, look.grow
      stage:SetSize(w, h)
      local point = grow == "RIGHT" and "LEFT" or grow == "LEFT" and "RIGHT" or grow == "UP" and "BOTTOM" or "TOP"
      for i, sample in ipairs(samples) do
        sample:SetShown(i <= look.max)
        local parts, n = sample.parts, d.harmful and (i - 1) % 4 + 1 or 5
        Display.Style(sample, parts, look)
        local at = i - 1
        sample:ClearAllPoints()
        sample:SetPoint(point, stage, point,
          grow == "RIGHT" and at * (w + gap) or grow == "LEFT" and -at * (w + gap) or 0,
          grow == "UP" and at * (h + gap) or grow == "DOWN" and -at * (h + gap) or 0)
        parts.name:SetText(NAMES[n])
        fill(parts, i, n, look)
      end
      return RF.Preview.StackRect(stage, look.max, w, h, gap, grow)
    end,
  }
end

-- ---- Debuffs of the raid: a Mythic raid, each named by their class --------------

local RAID = {}
for class in string.gmatch("WARRIOR PALADIN PRIEST DRUID SHAMAN EVOKER ROGUE MAGE MAGE WARLOCK WARLOCK HUNTER HUNTER "
  .. "MONK PRIEST DRUID PALADIN WARRIOR SHAMAN ROGUE", "%u+") do
  RAID[#RAID + 1] = { class = class, short = string.sub(class, 1, 1) .. string.lower(string.sub(class, 2)) }
end

local function raidGroup(d)
  return {
    id = "auras_" .. d.id, anchorKey = d.anchorKey, label = d.label, page = "auras",
    needs = { "modules.Auras.enabled", d.key },
    width = 112, height = d.size, savePoint = "TOPLEFT", default = d.default,
    rows = {
      { kind = "dropdown", key = d.key .. "Empty", label = "Without a debuff", options = { { "dim", "Dimmed" }, { "hidden", "Hidden" } } },
      { kind = "slider", key = d.key .. "Columns", label = "Columns", min = 1, max = 5, step = 1 },
      { kind = "slider", key = d.key .. "Size", label = "Height of a row", min = 16, max = 40, step = 1 },
      { kind = "slider", key = d.key .. "BarWidth", label = "Width of a row", min = 100, max = 400, step = 4 },
      { kind = "slider", key = d.key .. "Spacing", label = "Space between", min = 0, max = 20, step = 1 },
      { kind = "slider", key = d.key .. "TextSize", label = "Text size", min = 8, max = 32, step = 1 },
      { kind = "toggle", key = d.key, label = "Show debuffs of the raid" },
    },
    build = function(stage, samples)
      for i = 1, #RAID do
        local row = Healers.MakeRow(stage)
        local sample = CreateFrame("Frame", nil, stage)
        sample:SetFrameLevel(row:GetFrameLevel() + Healers.OVER_ROW)
        sample:SetPoint("TOPLEFT", row, "TOPLEFT", 0, 0)
        sample.row, sample.parts = row, Display.MakeParts(sample)
        samples[i] = sample
      end
    end,
    layout = function(stage, samples)
      local look = Healers.ListLook()
      local perColumn = Healers.RowsPerColumn(#samples, look)
      stage:SetSize(look.width, look.height)
      for i, sample in ipairs(samples) do
        local x, y = Healers.RowAt(i, perColumn, look)
        sample.row:ClearAllPoints()
        sample.row:SetPoint("TOPLEFT", stage, "TOPLEFT", x, y)
        Healers.StyleRow(sample.row, look)
        Healers.PaintName(sample.row.name, RAID[i])
        sample.row:SetShown(look.dim)
        Display.Style(sample, sample.parts, look)
        Healers.PaintName(sample.parts.name, RAID[i])
        sample:SetShown(i % 3 == 1) -- the others show what "without a debuff" looks like
        if i % 3 == 1 then
          local n = (i + 2) / 3
          fill(sample.parts, n, n % 4 + 1, look)
        end
      end
      local right = Healers.RowAt(#samples, perColumn, look)
      local _, bottom = Healers.RowAt(perColumn, perColumn, look)
      return 0, 0, right + look.width, look.height - bottom
    end,
  }
end

-- ---- The guild's pictures: two of each kind -------------------------------------

local WORDS = { "Spread", "Stack" }

local function pictureGroup(kind)
  local rows = { { kind = "slider", key = kind.key .. "Size", label = kind.as == "bar" and "Bar height" or "Size",
    min = kind.min, max = kind.max, step = kind.as == "ring" and 4 or 2 } }
  if kind.as == "bar" then
    rows[#rows + 1] = { kind = "slider", key = "auras.picBarWidth", label = "Bar width", min = 100, max = 400, step = 4 }
  end
  rows[#rows + 1] = { kind = "toggle", key = "auras.pictures", label = "Show the guild's pictures" }

  return {
    id = "auras_pic_" .. kind.as, anchorKey = kind.anchorKey, label = kind.label, page = "auras",
    needs = { "modules.Auras.enabled", "auras.pictures" },
    width = kind.size, height = kind.size, savePoint = kind.savePoint, default = kind.default, rows = rows,
    build = function(stage, samples)
      for i = 1, #WORDS do
        local sample = CreateFrame("Frame", nil, stage)
        sample.parts = Pictures.MakeParts(sample, kind.as)
        samples[i] = sample
      end
    end,
    layout = function(stage, samples)
      local look = Pictures.Look(kind)
      stage:SetSize(look.width, look.height)
      for i, sample in ipairs(samples) do
        local parts = sample.parts
        Pictures.Style(sample, parts, look, WORDS[i])
        sample:ClearAllPoints()
        sample:SetPoint("TOPLEFT", stage, "TOPLEFT", Pictures.PlaceAt(i, kind, look))
        if parts.name then parts.name:SetText(NAMES[i]) end
        if parts.icon then fill(parts, i, i, look) end
      end
      return RF.Preview.StackRect(stage, #samples, look.width, look.height, look.spacing, kind.down and "DOWN" or "RIGHT")
    end,
    update = function(samples, t)
      for i, sample in ipairs(samples) do
        local left, part = RF.Preview.GetSampleCountdown(t, i * 2, 8)
        local parts = sample.parts
        parts.time:SetText(tostring(math.ceil(left)))
        if parts.bar then parts.bar:SetValue(part) end
        if parts.ring then parts.ring:SetRemaining(left, 8) end
      end
    end,
  }
end

if RF.IsWoW and RF.Preview then
  for _, d in ipairs(Display.LIST) do RF.Preview.RegisterGroup(group(d)) end
  if Healers then RF.Preview.RegisterGroup(raidGroup(Healers.OVERVIEW)) end -- see Core.lua
  for _, kind in ipairs(Pictures and Pictures.KINDS or {}) do RF.Preview.RegisterGroup(pictureGroup(kind)) end
end
