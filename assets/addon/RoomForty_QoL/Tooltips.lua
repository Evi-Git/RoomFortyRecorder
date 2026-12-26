-- [RoomForty_QoL] Secret-safe Tooltip IDs for Spell, Aura & Item tooltips (Wave 6.4a).

local RF = _G.RoomForty
local QoL = RF.QoL
local Tooltips = {}
QoL.Tooltips = Tooltips

local DEFAULT_LABEL_COLOR = { 0.220, 0.741, 0.973 }
local DEFAULT_VALUE_COLOR = { 0.945, 0.961, 0.976 }

function Tooltips.ExtractId(data)
  if RF.IsSecret(data) or type(data) ~= "table" or RF.IsSecret(data.id) then return nil end
  local id = RF.SafeNumber(data.id)
  if id and id > 0 and id == math.floor(id) then return id end
  return nil
end

function Tooltips.FormatIdLine(kind, id)
  if RF.IsSecret(kind) or RF.IsSecret(id) then return nil end
  local num = RF.SafeNumber(id)
  if not num or num <= 0 or num ~= math.floor(num) then return nil end
  return (kind == "item") and "Item ID" or "Spell ID", tostring(num)
end

local function clearTooltipMeta(tooltip)
  local meta = tooltip and RF.FrameMeta[tooltip]
  if meta then meta.qolLastId = nil end
end

local function attachClearHook(tooltip, meta)
  if meta.qolClearHookChecked then
    return meta.qolHasClearHook == true
  end
  meta.qolClearHookChecked = true
  if type(tooltip.HookScript) ~= "function" then
    return false
  end
  local hasScript = type(tooltip.HasScript) == "function"
  if (not hasScript or tooltip:HasScript("OnTooltipCleared")) and pcall(tooltip.HookScript, tooltip, "OnTooltipCleared", clearTooltipMeta) then
    meta.qolHasClearHook = true
    return true
  end
  if (not hasScript or tooltip:HasScript("OnHide")) and pcall(tooltip.HookScript, tooltip, "OnHide", clearTooltipMeta) then
    meta.qolHasClearHook = true
    return true
  end
  return false
end

function Tooltips.OnTooltipPostCall(tooltip, data, kind)
  -- A forbidden tooltip errors on everything else we would do with it.
  if tooltip and type(tooltip.IsForbidden) == "function" and tooltip:IsForbidden() then return false end
  if not QoL.IsEnabled() or QoL.Get("qol.tooltipIds", true) ~= true then return false end
  if not tooltip or type(tooltip.AddDoubleLine) ~= "function" then return false end
  local id = Tooltips.ExtractId(data)
  if not id then return false end
  local label, idStr = Tooltips.FormatIdLine(kind, id)
  if not label then return false end
  local meta = RF.FrameMeta[tooltip]
  if not meta then
    meta = {}
    RF.FrameMeta[tooltip] = meta
  end
  local canDedupe = attachClearHook(tooltip, meta)
  local dedupeKey = tostring(kind) .. ":" .. idStr
  if canDedupe and meta.qolLastId == dedupeKey then return false end
  if canDedupe then meta.qolLastId = dedupeKey end
  local getColor = RF.Theme and type(RF.Theme.GetColor) == "function" and RF.Theme.GetColor
  local labelCol = (getColor and getColor("accentCyan", "accentCyan")) or DEFAULT_LABEL_COLOR
  local valCol = (getColor and getColor("textPrimary", "textPrimary")) or DEFAULT_VALUE_COLOR
  tooltip:AddDoubleLine(label, idStr, labelCol[1], labelCol[2], labelCol[3], valCol[1], valCol[2], valCol[3])
  return true
end

if RF.IsWoW
  and type(TooltipDataProcessor) == "table"
  and type(TooltipDataProcessor.AddTooltipPostCall) == "function"
  and type(Enum) == "table"
  and type(Enum.TooltipDataType) == "table" then
  local types = Enum.TooltipDataType
  if types.Spell then
    TooltipDataProcessor.AddTooltipPostCall(types.Spell, function(tooltip, data) Tooltips.OnTooltipPostCall(tooltip, data, "spell") end)
  end
  if types.UnitAura then
    TooltipDataProcessor.AddTooltipPostCall(types.UnitAura, function(tooltip, data) Tooltips.OnTooltipPostCall(tooltip, data, "spell") end)
  end
  if types.Item then
    TooltipDataProcessor.AddTooltipPostCall(types.Item, function(tooltip, data) Tooltips.OnTooltipPostCall(tooltip, data, "item") end)
  end
  if _G.GameTooltip then
    local meta = RF.FrameMeta[_G.GameTooltip] or {}
    RF.FrameMeta[_G.GameTooltip] = meta
    attachClearHook(_G.GameTooltip, meta)
  end
end

return Tooltips
