-- [RoomForty] `/rf ver` Version/PlanRev Audit + Personal Ready Check Bar
-- (Wave 6.1a — Midnight 12.1.7).
--
-- Checks on READY_CHECK (100% personal, zero combat taint):
--   * Flask / Phial aura active
--   * Well Fed aura active
--   * Raid Buffs present for classes in the current group
--   * Gateway Control Shard (item 188152) bound on an action bar
--   * Broadcasts version + active planRev when queried via `/rf ver`

local RF = _G.RoomForty
local RC = {}
RF.ReadyCheck = RC

local GATEWAY_SHARD_ITEM_ID = 188152

-- Standard retail raid buff spell IDs keyed by providing class token.
local RAID_BUFFS = {
  { class = "MAGE", label = "Intellect", spellId = 1459 },
  { class = "PRIEST", label = "Fortitude", spellId = 21562 },
  { class = "WARRIOR", label = "Battle Shout", spellId = 6673 },
  { class = "DRUID", label = "Mark of Wild", spellId = 1126 },
  { class = "EVOKER", label = "Bronze", spellId = 381748 },
  { class = "SHAMAN", label = "Skyfury", spellId = 462854 },
}

local versionResponses = {}
local auditFrame = nil
local verFrame = nil

local function hasPlayerAuraBySpellId(spellId)
  if type(C_UnitAuras) == "table" and type(C_UnitAuras.GetPlayerAuraBySpellID) == "function" then
    local ok, aura = pcall(C_UnitAuras.GetPlayerAuraBySpellID, spellId)
    if ok and aura and not RF.IsSecret(aura) then
      return true
    end
  end
  return false
end

local function scanPlayerAurasFor(patterns)
  if type(C_UnitAuras) ~= "table" or type(C_UnitAuras.GetAuraDataByIndex) ~= "function" then
    return false
  end
  for i = 1, 60 do
    local ok, aura = pcall(C_UnitAuras.GetAuraDataByIndex, "player", i, "HELPFUL")
    if not ok or not aura then
      break
    end
    if not RF.IsSecret(aura) and not RF.IsSecret(aura.name) and type(aura.name) == "string" then
      local lname = string.lower(aura.name)
      for p = 1, #patterns do
        if string.find(lname, patterns[p], 1, true) then
          return true
        end
      end
    end
  end
  return false
end

local function groupHasClass(classToken)
  if type(UnitClass) == "function" then
    local _, myClass = UnitClass("player")
    if myClass == classToken then
      return true
    end
  end
  if type(GetNumGroupMembers) ~= "function" or type(IsInGroup) ~= "function" or not IsInGroup() then
    return false
  end
  local prefix = (type(IsInRaid) == "function" and IsInRaid()) and "raid" or "party"
  local count = GetNumGroupMembers()
  for i = 1, count do
    local unit = prefix .. tostring(i)
    local _, tok = UnitClass(unit)
    if not RF.IsSecret(tok) and tok == classToken then
      return true
    end
  end
  return false
end

local function isGatewayShardBound()
  if type(C_Item) == "table" and type(C_Item.GetItemCount) == "function" then
    local ok, count = pcall(C_Item.GetItemCount, GATEWAY_SHARD_ITEM_ID)
    if ok and (tonumber(count) or 0) == 0 then
      return nil -- Player doesn't carry one; don't warn unless they have it.
    end
  end
  if type(C_ActionBar) == "table" and type(C_ActionBar.FindItemActionButtons) == "function" then
    local ok, slots = pcall(C_ActionBar.FindItemActionButtons, GATEWAY_SHARD_ITEM_ID)
    if ok and type(slots) == "table" and #slots > 0 then
      return true
    end
    return false
  end
  return nil
end

function RC.BuildAuditChips()
  local chips = {}
  local hasFlask = scanPlayerAurasFor({ "flask", "phial" })
  chips[#chips + 1] = { label = "Flask", ok = hasFlask }

  local hasFood = scanPlayerAurasFor({ "well fed", "hearty well fed" })
  chips[#chips + 1] = { label = "Food", ok = hasFood }

  local shard = isGatewayShardBound()
  if shard ~= nil then
    chips[#chips + 1] = { label = "Gateway Shard", ok = shard }
  end

  for i = 1, #RAID_BUFFS do
    local b = RAID_BUFFS[i]
    if groupHasClass(b.class) then
      chips[#chips + 1] = { label = b.label, ok = hasPlayerAuraBySpellId(b.spellId) }
    end
  end
  return chips
end

local function ensureAuditFrame()
  if auditFrame or not RF.IsWoW then
    return
  end
  auditFrame = CreateFrame("Frame", "RoomFortyReadyCheckBar", UIParent, "BackdropTemplate")
  auditFrame:SetSize(440, 42)
  auditFrame:SetFrameStrata("MEDIUM")
  RF.Theme.ApplyBackdrop(auditFrame, "panelSolid", "borderStrong")
  auditFrame.chips = {}
  auditFrame:Hide()

  local header = auditFrame:CreateFontString(nil, "OVERLAY")
  header:SetPoint("LEFT", 10, 0)
  RF.Theme.StyleFontString(header, 11, "accentText")
  header:SetText("READY")
  auditFrame.header = header

  if RF.Mover then
    RF.Mover.RegisterAnchor("readyCheckBar", auditFrame, {
      label = "Ready Check Audit",
      point = "CENTER",
      x = 0,
      y = -170,
    })
  end
end

function RC.ShowAuditBar()
  if not RF.IsWoW then
    return
  end
  if RF.Profile and not RF.Profile.Get("core.readyCheckBar") then
    return
  end
  ensureAuditFrame()
  if not auditFrame then
    return
  end
  RF.Theme.ApplyBackdrop(auditFrame, "panelSolid", "borderStrong")
  local chips = RC.BuildAuditChips()
  local pal = RF.Theme.GetPalette()
  local xOffset = 64
  for i = 1, #auditFrame.chips do
    auditFrame.chips[i]:Hide()
  end
  for i = 1, #chips do
    local c = chips[i]
    local badge = auditFrame.chips[i]
    if not badge then
      badge = CreateFrame("Frame", nil, auditFrame, "BackdropTemplate")
      badge:SetHeight(24)
      local fs = badge:CreateFontString(nil, "OVERLAY")
      fs:SetPoint("CENTER")
      badge.text = fs
      auditFrame.chips[i] = badge
    end
    RF.Theme.ApplyBackdrop(badge, "panelElevated", c.ok and "border" or "borderStrong")
    local col = c.ok and pal.success or pal.warning
    badge:SetBackdropBorderColor(col[1], col[2], col[3], 0.85)
    RF.Theme.StyleFontString(badge.text, 11, c.ok and "textPrimary" or "headerText")
    badge.text:SetText((c.ok and "|cff34d399OK|r " or "|cfff59e0b!|r ") .. c.label)
    local w = math.max(68, (badge.text:GetStringWidth() or 50) + 18)
    badge:SetWidth(w)
    badge:ClearAllPoints()
    badge:SetPoint("LEFT", auditFrame, "LEFT", xOffset, 0)
    badge:Show()
    xOffset = xOffset + w + 6
  end
  auditFrame:SetWidth(math.max(240, xOffset + 8))
  auditFrame:Show()
end

function RC.HideAuditBar()
  if auditFrame then
    auditFrame:Hide()
  end
end

-- ---- `/rf ver` Raid Version & PlanRev Audit --------------------------------

local function buildLocalVersionInfo()
  local summary = RF.GetDataSummary()
  local remindersMod = RF.GetModule("Reminders")
  local activeRev = 0
  if remindersMod and type(remindersMod.GetHighestPlanRev) == "function" then
    activeRev = remindersMod:GetHighestPlanRev() or 0
  end
  return {
    ver = RF.VERSION,
    schema = RF.SCHEMA_VERSION,
    hash = summary.bundleHash and string.sub(tostring(summary.bundleHash), 1, 8) or "none",
    plans = summary.planCount,
    rev = activeRev,
  }
end

local function refreshVerWindow()
  if not verFrame or not verFrame:IsShown() then
    return
  end
  local rows = {}
  for senderKey, info in pairs(versionResponses) do
    rows[#rows + 1] = { key = senderKey, info = info }
  end
  table.sort(rows, function(a, b) return a.key < b.key end)
  local lines = {}
  for i = 1, #rows do
    local r = rows[i]
    local info = r.info
    lines[#lines + 1] = string.format(
      "|cff7dd3fc%s|r  v%s  data:%s  plans:%d",
      info.sender or r.key,
      tostring(info.ver or "?"),
      tostring(info.hash or "none"),
      tonumber(info.plans) or 0
    )
  end
  if #lines == 0 then
    verFrame.body:SetText("Waiting for raid responses...")
  else
    verFrame.body:SetText(table.concat(lines, "\n"))
  end
end

function RC.RunVersionCheck()
  versionResponses = {}
  local me = RF.GetPlayerNameRealm()
  local localInfo = buildLocalVersionInfo()
  localInfo.sender = me
  versionResponses[RF.AddonKey(me)] = localInfo

  if RF.Comms then
    RF.Comms.Send("VER_REQ", { ver = RF.VERSION })
  end

  if RF.IsWoW then
    if not verFrame then
      verFrame = CreateFrame("Frame", "RoomFortyVerFrame", UIParent, "BackdropTemplate")
      verFrame:SetSize(380, 260)
      verFrame:SetPoint("CENTER")
      verFrame:SetFrameStrata("DIALOG")
      verFrame:SetMovable(true)
      verFrame:EnableMouse(true)
      verFrame:RegisterForDrag("LeftButton")
      verFrame:SetScript("OnDragStart", verFrame.StartMoving)
      verFrame:SetScript("OnDragStop", verFrame.StopMovingOrSizing)
      RF.Theme.ApplyBackdrop(verFrame, "panelSolid", "borderStrong")

      local title = verFrame:CreateFontString(nil, "OVERLAY")
      title:SetPoint("TOPLEFT", 14, -12)
      RF.Theme.StyleFontString(title, 13, "headerText")
      title:SetText("Room Forty — Version & Sync Audit")

      local closeBtn = RF.Theme.CreateButton(verFrame, "X", 24, 22, function() verFrame:Hide() end)
      closeBtn:SetPoint("TOPRIGHT", -10, -8)

      local body = verFrame:CreateFontString(nil, "OVERLAY")
      body:SetPoint("TOPLEFT", 14, -40)
      body:SetPoint("BOTTOMRIGHT", -14, 14)
      body:SetJustifyH("LEFT")
      body:SetJustifyV("TOP")
      RF.Theme.StyleFontString(body, 11, "textPrimary")
      verFrame.body = body
    end
    RF.Theme.ApplyBackdrop(verFrame, "panelSolid", "borderStrong")
    verFrame:Show()
    refreshVerWindow()
  else
    RF.Print("Version check sent (v" .. RF.VERSION .. ")")
  end
end

if RF.IsWoW then
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("READY_CHECK")
  frame:RegisterEvent("READY_CHECK_FINISHED")
  frame:RegisterEvent("PLAYER_REGEN_DISABLED")
  frame:SetScript("OnEvent", function(_, event)
    if event == "PLAYER_LOGIN" then
      if RF.Comms then
        RF.Comms.RegisterHandler("VER_REQ", RC, function()
          RF.Comms.Send("VER_RES", buildLocalVersionInfo())
        end)
        RF.Comms.RegisterHandler("VER_RES", RC, function(_, payload, sender)
          if type(payload) == "table" and sender then
            payload.sender = sender
            versionResponses[RF.AddonKey(sender)] = payload
            refreshVerWindow()
          end
        end)
      end
    elseif event == "READY_CHECK" then
      RC.ShowAuditBar()
      RF.FireCallback("READY_CHECK_STARTED")
    elseif event == "READY_CHECK_FINISHED" or event == "PLAYER_REGEN_DISABLED" then
      RC.HideAuditBar()
    end
  end)
end

return RC
