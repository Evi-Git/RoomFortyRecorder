-- [RoomForty_QoL] Module bootstrap, setting helpers, and secret-safe utilities (Wave 6.4a).

local RF = _G.RoomForty
local QoL = {}
RF.QoL = QoL

function QoL.IsEnabled()
  if type(RF.IsModuleEnabled) == "function" then
    return RF.IsModuleEnabled("QoL") == true
  end
  return RF.Profile and type(RF.Profile.Get) == "function" and RF.Profile.Get("modules.QoL.enabled") == true or false
end

function QoL.Get(key, fallback)
  if RF.Profile and type(RF.Profile.Get) == "function" then
    local val = RF.Profile.Get(key)
    if val ~= nil then return val end
  end
  return fallback
end

function QoL.ShortName(name)
  if RF.IsSecret(name) or type(name) ~= "string" then return "" end
  local trimmed = RF.Trim(name)
  if trimmed == "" then return "" end
  return RF.Trim(string.match(trimmed, "^([^%-]+)") or trimmed)
end

function QoL:OnEnable()
  if QoL.Consumables and type(QoL.Consumables.RefreshBanner) == "function" then
    QoL.Consumables.RefreshBanner()
  end
end

function QoL:OnDisable()
  if QoL.Consumables and type(QoL.Consumables.HideBanner) == "function" then
    QoL.Consumables.HideBanner()
  end
end

RF.RegisterModule("QoL", QoL)

return QoL
