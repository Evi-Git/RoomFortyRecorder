-- [RoomForty_Auras] Move on screen: made-up auras on plain frames, styled like the
-- live buttons.

local RF = _G.RoomForty
local Display = RF.Auras.Display

local ICONS = {
  "Interface\\Icons\\Spell_Shadow_ShadowWordPain", "Interface\\Icons\\Spell_Fire_Immolation",
  "Interface\\Icons\\Spell_Nature_CorrosiveBreath", "Interface\\Icons\\Spell_Frost_FrostNova",
  "Interface\\Icons\\Spell_Holy_PainSupression",
}
local NAMES = { "Burning", "Marked", "Poisoned", "Chilled", "Pain Suppression" }
local SIZE_ROWS = { { "Size", "Size", 16, 72, 2 }, { "BarWidth", "Bar width", 100, 400, 4 }, { "Max", "At most", 1, 10, 1 },
  { "Spacing", "Space between", 0, 20, 1 }, { "TextSize", "Text size", 8, 32, 1 } }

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
        parts.icon:SetTexture(ICONS[n])
        parts.name:SetText(NAMES[n])
        parts.time:SetText(tostring(4 + i * 3))
        parts.count:SetText(i == 2 and "3" or "")
        parts.bar:SetMinMaxValues(0, 1)
        parts.bar:SetValue(math.max(0.1, 1 - i * 0.15))
        if look.dispel and i % 2 == 1 then -- the ones that could be dispelled
          local color = RF.Theme.GetColor("accentCyan")
          for _, line in ipairs(parts.border) do line:SetVertexColor(color[1], color[2], color[3], 1) end
        end
      end
      return RF.Preview.StackRect(stage, look.max, w, h, gap, grow)
    end,
  }
end

if RF.IsWoW and RF.Preview then
  for _, d in ipairs(Display.LIST) do RF.Preview.RegisterGroup(group(d)) end
end
