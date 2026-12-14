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
-- Blessing of the Bronze applies a distinct buff spell ID per recipient class (C11).
local RAID_BUFFS = {
  { class = "MAGE", label = "Intellect", spellIds = { 1459 } },
  { class = "PRIEST", label = "Fortitude", spellIds = { 21562 } },
  { class = "WARRIOR", label = "Battle Shout", spellIds = { 6673 } },
  { class = "DRUID", label = "Mark of Wild", spellIds = { 1126 } },
  { class = "EVOKER", label = "Bronze", spellIds = { 381732, 381741, 381746, 381748, 381749, 381750, 381751, 381752, 381753, 381754, 381756, 381757, 381758 } },
  { class = "SHAMAN", label = "Skyfury", spellIds = { 462854 } },
}

-- Midnight (12.0/12.1) & TWW flask aura spell IDs (locale-independent; C11).
local FLASK_SPELL_IDS = {
  [1230877] = true, -- Flask of the Blood Knights
  [1235108] = true, -- Midnight flask
  [1235109] = true, -- Midnight flask
  [1235110] = true, -- Midnight flask
  [1235111] = true, -- Flask of the Shattered Sun
  [431971] = true,  -- Flask of Tempered Aggression
  [431972] = true,  -- Flask of Tempered Swiftness
  [431973] = true,  -- Flask of Tempered Versatility
  [431974] = true,  -- Flask of Tempered Mastery
  [432021] = true,  -- Flask of Alchemical Chaos
  [432473] = true,  -- Flask of Saving Graces
}

-- Midnight & TWW Well Fed / Hearty Well Fed spell IDs (plus localized name lookup).
local FOOD_SPELL_IDS = {
  [1233724] = true, -- Hearty Well Fed (Midnight)
  [104273] = true,  -- Well Fed
  [461957] = true, [461958] = true, [461959] = true, [461960] = true,
  [462180] = true, [462181] = true, [462182] = true, [462183] = true,
  [462210] = true, [462211] = true, [462212] = true,
}

local versionResponses = {}
local auditFrame = nil
local verFrame = nil
local readyCheckActive = false

local function getLocalizedSpellNames(ids)
  local names = {}
  if type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
    for i = 1, #ids do
      local ok, name = pcall(C_Spell.GetSpellName, ids[i])
      if ok and type(name) == "string" and name ~= "" and not RF.IsSecret(name) then
        names[name] = true
      end
    end
  end
  return names
end

--- Returns "ok" | "missing" | "unknown" (when a secret aura hides status).
local function checkPlayerAuraBySpellIds(spellIds)
  if type(C_UnitAuras) == "table" and type(C_UnitAuras.GetPlayerAuraBySpellID) == "function" then
    local sawSecret = false
    for i = 1, #spellIds do
      local ok, aura = pcall(C_UnitAuras.GetPlayerAuraBySpellID, spellIds[i])
      if ok and aura ~= nil then
        if RF.IsSecret(aura) then
          sawSecret = true
        else
          return "ok"
        end
      end
    end
    if sawSecret then
      return "unknown"
    end
    return "missing"
  end
  return "unknown"
end

--- Scan player HELPFUL auras by spell-ID set and optional localized exact names.
--- Returns "ok" | "missing" | "unknown" (when any aura or spellId is secret).
local function checkPlayerAuraInSet(idSet, localizedNameSet)
  if type(C_UnitAuras) == "table" and type(C_UnitAuras.GetPlayerAuraBySpellID) == "function" then
    for id in pairs(idSet) do
      local ok, aura = pcall(C_UnitAuras.GetPlayerAuraBySpellID, id)
      if ok and aura ~= nil and not RF.IsSecret(aura) then
        return "ok"
      end
    end
  end
  if type(C_UnitAuras) ~= "table" or type(C_UnitAuras.GetAuraDataByIndex) ~= "function" then
    return "unknown"
  end
  local sawSecret = false
  for i = 1, 60 do
    local ok, aura = pcall(C_UnitAuras.GetAuraDataByIndex, "player", i, "HELPFUL")
    if not ok or aura == nil then
      break
    end
    if RF.IsSecret(aura) then
      sawSecret = true
    else
      local sid = aura.spellId
      if RF.IsSecret(sid) then
        sawSecret = true
      elseif sid and idSet[sid] then
        return "ok"
      end
      if localizedNameSet then
        local aname = aura.name
        if RF.IsSecret(aname) then
          sawSecret = true
        elseif type(aname) == "string" and localizedNameSet[aname] then
          return "ok"
        end
      end
    end
  end
  if sawSecret then
    return "unknown"
  end
  return "missing"
end

local function groupHasClass(classToken)
  if type(UnitClass) == "function" then
    local _, myClass = UnitClass("player")
    if not RF.IsSecret(myClass) and myClass == classToken then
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
  if RF.Profile and RF.Profile.Get("core.readyCheckGatewayCheck") == false then
    return nil -- Explicitly skipped (e.g. BindPad / external binder users; GQ-7).
  end
  if type(C_Item) == "table" and type(C_Item.GetItemCount) == "function" then
    local ok, count = pcall(C_Item.GetItemCount, GATEWAY_SHARD_ITEM_ID)
    if ok and (tonumber(count) or 0) == 0 then
      return nil -- Player doesn't carry one; don't warn unless they have it.
    end
  end
  -- 1. Prefer scanning GetActionInfo across standard/addon bar slots 1..180 (C11).
  if type(GetActionInfo) == "function" then
    local itemName = nil
    if type(C_Item) == "table" and type(C_Item.GetItemNameByID) == "function" then
      local okN, n = pcall(C_Item.GetItemNameByID, GATEWAY_SHARD_ITEM_ID)
      if okN and type(n) == "string" and n ~= "" and not RF.IsSecret(n) then
        itemName = n
      end
    end
    for slot = 1, 180 do
      local ok, actionType, id = pcall(GetActionInfo, slot)
      if ok then
        if actionType == "item" and id == GATEWAY_SHARD_ITEM_ID then
          return "ok"
        elseif actionType == "macro" and id and type(GetMacroBody) == "function" then
          local okM, body = pcall(GetMacroBody, id)
          if okM and type(body) == "string" then
            if string.find(body, "188152", 1, true) or (itemName and string.find(body, itemName, 1, true)) then
              return "ok"
            end
          end
        end
      end
    end
    -- Also check C_ActionBar.FindItemActionButtons when available before reporting missing.
    if type(C_ActionBar) == "table" and type(C_ActionBar.FindItemActionButtons) == "function" then
      local ok, slots = pcall(C_ActionBar.FindItemActionButtons, GATEWAY_SHARD_ITEM_ID)
      if ok and type(slots) == "table" and #slots > 0 then
        return "ok"
      end
    end
    return "missing"
  end
  if type(C_ActionBar) == "table" and type(C_ActionBar.FindItemActionButtons) == "function" then
    local ok, slots = pcall(C_ActionBar.FindItemActionButtons, GATEWAY_SHARD_ITEM_ID)
    if ok and type(slots) == "table" and #slots > 0 then
      return "ok"
    end
    return "missing"
  end
  return nil
end

function RC.BuildAuditChips()
  local chips = {}
  local flaskNames = getLocalizedSpellNames({ 1230877, 1235111, 431971, 431972, 431973, 431974 })
  local flaskState = checkPlayerAuraInSet(FLASK_SPELL_IDS, flaskNames)
  chips[#chips + 1] = { label = "Flask", state = flaskState, ok = flaskState == "ok" }

  local foodNames = getLocalizedSpellNames({ 104273, 1233724 })
  local foodState = checkPlayerAuraInSet(FOOD_SPELL_IDS, foodNames)
  chips[#chips + 1] = { label = "Food", state = foodState, ok = foodState == "ok" }

  local shardState = isGatewayShardBound()
  if shardState ~= nil then
    chips[#chips + 1] = { label = "Gateway Shard", state = shardState, ok = shardState == "ok" }
  end

  for i = 1, #RAID_BUFFS do
    local b = RAID_BUFFS[i]
    if groupHasClass(b.class) then
      local st = checkPlayerAuraBySpellIds(b.spellIds)
      chips[#chips + 1] = { label = b.label, state = st, ok = st == "ok" }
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
    local st = c.state or (c.ok and "ok" or "missing")
    RF.Theme.ApplyBackdrop(badge, "panelElevated", st == "missing" and "borderStrong" or "border")
    local col = (st == "ok" and pal.success) or (st == "unknown" and pal.textMuted) or pal.warning
    badge:SetBackdropBorderColor(col[1], col[2], col[3], 0.85)
    RF.Theme.StyleFontString(badge.text, 11, st == "missing" and "headerText" or "textPrimary")
    local prefix = (st == "ok" and "|cff34d399OK|r ") or (st == "unknown" and "|cff94a3b8?|r ") or "|cfff59e0b!|r "
    badge.text:SetText(prefix .. c.label)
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
    local revNum = tonumber(info.rev) or 0
    local revShort = revNum > 0 and string.format("%.0f", revNum % 1000000) or "0"
    lines[#lines + 1] = string.format(
      "|cff7dd3fc%s|r  v%s  data:%s  plans:%d  rev:%s",
      info.sender or r.key,
      tostring(info.ver or "?"),
      tostring(info.hash or "none"),
      tonumber(info.plans) or 0,
      revShort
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
      verFrame:SetSize(420, 260)
      verFrame:SetPoint("CENTER")
      verFrame:SetFrameStrata("DIALOG")
      verFrame:SetMovable(true)
      verFrame:EnableMouse(true)
      verFrame:RegisterForDrag("LeftButton")
      verFrame:SetScript("OnDragStart", verFrame.StartMoving)
      verFrame:SetScript("OnDragStop", verFrame.StopMovingOrSizing)
      RF.Theme.ApplyBackdrop(verFrame, "panelSolid", "borderStrong")
      if type(_G.UISpecialFrames) == "table" then
        table.insert(_G.UISpecialFrames, "RoomFortyVerFrame")
      end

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
  RF.RegisterCallback("MOVER_LOCKED", RC, function()
    if not readyCheckActive then
      RC.HideAuditBar()
    end
  end)

  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("READY_CHECK")
  frame:RegisterEvent("READY_CHECK_FINISHED")
  frame:RegisterEvent("PLAYER_REGEN_DISABLED")
  frame:SetScript("OnEvent", function(_, event)
    if event == "PLAYER_LOGIN" then
      -- Register Ready Check anchor at login so `/rf unlock` can position it right away.
      ensureAuditFrame()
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
      readyCheckActive = true
      RC.ShowAuditBar()
      RF.FireCallback("READY_CHECK_STARTED")
    elseif event == "READY_CHECK_FINISHED" or event == "PLAYER_REGEN_DISABLED" then
      readyCheckActive = false
      RC.HideAuditBar()
    end
  end)
end

return RC
