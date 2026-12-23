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

--- Call `refresh(false)` at login and `refresh(true)` whenever a setting or the
--- profile may have changed what a QoL feature should do.
function QoL.WatchSettings(owner, refresh)
  RF.RegisterCallback("CORE_READY", owner, function() refresh(false) end)
  RF.RegisterCallback("PROFILE_CHANGED", owner, function() refresh(true) end)
  RF.RegisterCallback("SETTING_CHANGED", owner, function(_, key)
    key = tostring(key or "")
    if string.sub(key, 1, 4) == "qol." or key == "modules.QoL.enabled" then refresh(true) end
  end)
end

--- Register exactly the events in `want`; `have` remembers what is registered.
function QoL.Listen(frame, have, want)
  for event in pairs(have) do
    if not want[event] then
      frame:UnregisterEvent(event)
      have[event] = nil
    end
  end
  for event in pairs(want) do
    if not have[event] then
      frame:RegisterEvent(event)
      have[event] = true
    end
  end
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
