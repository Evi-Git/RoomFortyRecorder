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
  RF.Theme.ApplyGlassFrame(auditFrame, "bgShell", { hairlineKey = "accentCyan", specular = true })
  auditFrame.chips = {}
  auditFrame:Hide()

  local header = auditFrame:CreateFontString(nil, "OVERLAY")
  header:SetPoint("LEFT", 12, 0)
  RF.Theme.StyleFontString(header, 11.5, "accentCyan", "hud")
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
  RF.Theme.ApplyGlassFrame(auditFrame, "bgShell", { hairlineKey = "accentCyan", specular = true })
  local chips = RC.BuildAuditChips()
  local pal = RF.Theme.GetPalette()
  local xOffset = 66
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
    RF.Theme.ApplyBackdrop(badge, "bgCard", "borderHairline")
    local col = (st == "ok" and pal.statusGreen) or (st == "unknown" and pal.textMuted) or pal.statusAmber
    badge:SetBackdropBorderColor(col[1], col[2], col[3], 0.85)
    RF.Theme.StyleFontString(badge.text, 11.5, st == "missing" and "textPrimary" or "textSecondary", "hud")
    local prefix = (st == "ok" and "|cff34d399OK|r ") or (st == "unknown" and "|cff94a3b8?|r ") or "|cfffbbf24!|r "
    badge.text:SetText(prefix .. c.label)
    local w = math.max(68, (badge.text:GetStringWidth() or 50) + 18)
    badge:SetWidth(w)
    badge:ClearAllPoints()
    badge:SetPoint("LEFT", auditFrame, "LEFT", xOffset, 0)
    badge:Show()
    xOffset = xOffset + w + 6
  end
  auditFrame:SetWidth(math.max(240, xOffset + 10))
  auditFrame:Show()
end

function RC.HideAuditBar()
  if auditFrame then
    auditFrame:Hide()
  end
end

-- ---- `/rf ver` Raid Version & Sync Matrix (Q17 + GQ-12 RF.VersionCheckerMatrix) ----

local ADDON_SHORT_LABELS = {
  BigWigs = "BigWigs",
  NorthernSkyRaidTools = "NSRT",
  RCLootCouncil = "RCLC",
}

local function getTrackedAddons()
  local db = RF.Profile and RF.Profile.GetDB()
  if db and type(db.trackedVersionAddons) == "table" and #db.trackedVersionAddons > 0 then
    return db.trackedVersionAddons
  end
  return { "BigWigs", "NorthernSkyRaidTools", "RCLootCouncil" }
end

function RC.AddTrackedAddon(addonName)
  local trimmed = RF.Trim(addonName or "")
  if trimmed == "" then
    return false
  end
  local db = RF.Profile.GetDB()
  db.trackedVersionAddons = db.trackedVersionAddons or { "BigWigs", "NorthernSkyRaidTools", "RCLootCouncil" }
  for i = 1, #db.trackedVersionAddons do
    if string.lower(db.trackedVersionAddons[i]) == string.lower(trimmed) then
      return false
    end
  end
  if #db.trackedVersionAddons >= 6 then
    -- Keep column count readable inside 720px width.
    return false
  end
  db.trackedVersionAddons[#db.trackedVersionAddons + 1] = trimmed
  return true
end

function RC.GetLocalAddonVersions(trackedList)
  local list = trackedList or getTrackedAddons()
  local out = {}
  local getMeta = (type(C_AddOns) == "table" and type(C_AddOns.GetAddOnMetadata) == "function")
    and C_AddOns.GetAddOnMetadata
    or _G.GetAddOnMetadata
  for i = 1, #list do
    local name = list[i]
    if type(getMeta) == "function" then
      local ok, ver = pcall(getMeta, name, "Version")
      if ok and type(ver) == "string" and ver ~= "" and not RF.IsSecret(ver) then
        out[name] = ver
      end
    end
  end
  return out
end

local function compareSemver(a, b)
  local a1, a2, a3 = string.match(tostring(a or ""), "(%d+)%.(%d+)%.(%d+)")
  local b1, b2, b3 = string.match(tostring(b or ""), "(%d+)%.(%d+)%.(%d+)")
  if a1 and b1 then
    local na1, na2, na3 = tonumber(a1), tonumber(a2), tonumber(a3)
    local nb1, nb2, nb3 = tonumber(b1), tonumber(b2), tonumber(b3)
    if na1 ~= nb1 then return na1 < nb1 and -1 or 1 end
    if na2 ~= nb2 then return na2 < nb2 and -1 or 1 end
    if na3 ~= nb3 then return na3 < nb3 and -1 or 1 end
    return 0
  end
  local sa, sb = tostring(a or ""), tostring(b or "")
  if sa == sb then return 0 end
  return sa < sb and -1 or 1
end

local function collectCurrentRoster()
  local roster = {}
  local me = RF.GetPlayerNameRealm()
  local myClass = nil
  if type(UnitClass) == "function" then
    local _, tok = UnitClass("player")
    if not RF.IsSecret(tok) then
      myClass = tok
    end
  end

  if type(IsInRaid) == "function" and IsInRaid() and type(GetNumGroupMembers) == "function" and type(GetRaidRosterInfo) == "function" then
    for i = 1, GetNumGroupMembers() do
      local name, _, _, _, _, fileName, _, online = GetRaidRosterInfo(i)
      if name and not RF.IsSecret(name) then
        local key = RF.AddonKey(name)
        roster[key] = {
          key = key,
          name = name,
          classToken = (not RF.IsSecret(fileName)) and fileName or nil,
          online = online ~= false,
        }
      end
    end
  elseif type(IsInGroup) == "function" and IsInGroup() and type(GetNumGroupMembers) == "function" then
    local meKey = RF.AddonKey(me)
    roster[meKey] = { key = meKey, name = me, classToken = myClass, online = true }
    for i = 1, GetNumGroupMembers() - 1 do
      local unit = "party" .. tostring(i)
      local n, r = nil, nil
      if type(UnitName) == "function" then
        n, r = UnitName(unit)
      end
      if n and not RF.IsSecret(n) then
        local full = (r and r ~= "" and not RF.IsSecret(r)) and (n .. "-" .. r) or n
        local cls = nil
        if type(UnitClass) == "function" then
          local _, tok = UnitClass(unit)
          if not RF.IsSecret(tok) then cls = tok end
        end
        local online = (type(UnitIsConnected) == "function") and UnitIsConnected(unit) ~= false or true
        local key = RF.AddonKey(full)
        roster[key] = { key = key, name = full, classToken = cls, online = online }
      end
    end
  else
    local meKey = RF.AddonKey(me)
    roster[meKey] = { key = meKey, name = me, classToken = myClass, online = true }
  end
  return roster
end

--- Pure Lua matrix builder (tested in test_lua.lua): merges responses with the
--- full group roster so non-responders and offline raiders are surfaced clearly.
function RC.BuildVersionMatrixRows(responses, roster, trackedAddons)
  responses = responses or {}
  roster = roster or {}
  trackedAddons = trackedAddons or getTrackedAddons()

  local highestVer = RF.VERSION
  local highestRev = 0
  local highestByAddon = {}

  for _, info in pairs(responses) do
    if info.ver and compareSemver(info.ver, highestVer) > 0 then
      highestVer = info.ver
    end
    local r = tonumber(info.rev) or 0
    if r > highestRev then
      highestRev = r
    end
    if type(info.addons) == "table" then
      for i = 1, #trackedAddons do
        local aname = trackedAddons[i]
        local av = info.addons[aname]
        if type(av) == "string" and av ~= "" then
          if not highestByAddon[aname] or compareSemver(av, highestByAddon[aname]) > 0 then
            highestByAddon[aname] = av
          end
        end
      end
    end
  end

  local mergedKeys = {}
  local seen = {}
  for k in pairs(roster) do
    seen[k] = true
    mergedKeys[#mergedKeys + 1] = k
  end
  for k in pairs(responses) do
    if not seen[k] then
      seen[k] = true
      mergedKeys[#mergedKeys + 1] = k
    end
  end

  local rows = {}
  local respondedCount = 0
  local outdatedCount = 0

  for i = 1, #mergedKeys do
    local key = mergedKeys[i]
    local member = roster[key]
    local info = responses[key]
    local online = (member == nil) or (member.online ~= false)
    local displayName = (member and member.name) or (info and info.sender) or key
    local shortName = string.match(displayName, "^([^%-]+)") or displayName

    local rfStatus = "missing"
    local rfText = online and "No response" or "Offline"
    local planStatus = "missing"
    local planText = "—"

    if info then
      respondedCount = respondedCount + 1
      rfText = "v" .. tostring(info.ver or "?")
      if compareSemver(info.ver, highestVer) < 0 then
        rfStatus = "outdated"
        outdatedCount = outdatedCount + 1
      else
        rfStatus = "current"
      end

      local plans = tonumber(info.plans) or 0
      local rev = tonumber(info.rev) or 0
      if plans == 0 and (info.hash == nil or info.hash == "none") then
        planStatus = "missing"
        planText = "Not synced"
      elseif highestRev > 0 and rev < highestRev then
        planStatus = "outdated"
        planText = string.format("%d plan%s (old)", plans, plans == 1 and "" or "s")
      else
        planStatus = "current"
        planText = string.format("%d plan%s", plans, plans == 1 and "" or "s")
      end
    elseif not online then
      rfStatus = "offline"
    end

    local addonCells = {}
    for a = 1, #trackedAddons do
      local aname = trackedAddons[a]
      local av = info and type(info.addons) == "table" and info.addons[aname] or nil
      if av and av ~= "" then
        local st = (highestByAddon[aname] and compareSemver(av, highestByAddon[aname]) < 0) and "outdated" or "current"
        addonCells[a] = { text = av, status = st }
      else
        addonCells[a] = { text = "—", status = "missing" }
      end
    end

    rows[#rows + 1] = {
      key = key,
      name = shortName,
      fullName = displayName,
      classToken = member and member.classToken or (info and info.classToken) or nil,
      online = online,
      responded = info ~= nil,
      rfText = rfText,
      rfStatus = rfStatus,
      planText = planText,
      planStatus = planStatus,
      addonCells = addonCells,
    }
  end

  local orderWeight = { outdated = 1, missing = 2, current = 3, offline = 4 }
  table.sort(rows, function(a, b)
    local wa = orderWeight[a.rfStatus] or 5
    local wb = orderWeight[b.rfStatus] or 5
    if wa ~= wb then
      return wa < wb
    end
    return a.name < b.name
  end)

  return rows, {
    total = #rows,
    responded = respondedCount,
    outdated = outdatedCount,
    highestVer = highestVer,
  }
end

local function buildLocalVersionInfo()
  local summary = RF.GetDataSummary()
  local remindersMod = RF.GetModule("Reminders")
  local activeRev = 0
  if remindersMod and type(remindersMod.GetHighestPlanRev) == "function" then
    activeRev = remindersMod:GetHighestPlanRev() or 0
  end
  local myClass = nil
  if type(UnitClass) == "function" then
    local _, tok = UnitClass("player")
    if not RF.IsSecret(tok) then
      myClass = tok
    end
  end
  return {
    ver = RF.VERSION,
    schema = RF.SCHEMA_VERSION,
    hash = summary.bundleHash and string.sub(tostring(summary.bundleHash), 1, 8) or "none",
    plans = summary.planCount,
    rev = activeRev,
    classToken = myClass,
    addons = RC.GetLocalAddonVersions(),
  }
end

local function colorForStatus(status)
  if status == "current" then
    return "statusGreen"
  elseif status == "outdated" then
    return "statusAmber"
  elseif status == "missing" then
    return "statusRed"
  end
  return "textMuted"
end

local function ensureVerMatrix()
  if verFrame or not RF.IsWoW then
    return
  end
  -- GQ-12 §1: 720x500 RF.VersionCheckerMatrix
  local f = RF.Widgets.CreateWindowShell({
    name = "RoomFortyVerFrame",
    width = 720,
    height = 500,
    headerHeight = 40,
    title = "Version & Sync Matrix",
    subtitle = "Raid Addon Audit",
    titleSize = 14,
  })
  verFrame = f

  local recheckBtn = RF.Widgets.CreateButton(f.header, {
    label = "Re-Check",
    width = 86,
    height = 24,
    fontSize = 11.5,
    variant = "accent",
    onClick = function()
      RC.RunVersionCheck()
    end,
  })
  recheckBtn:SetPoint("RIGHT", f.closeBtn, "LEFT", -8, 0)

  -- Column header bar (28px)
  local colHdr = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  colHdr:SetHeight(28)
  colHdr:SetPoint("TOPLEFT", f.body, "TOPLEFT", 0, 0)
  colHdr:SetPoint("TOPRIGHT", f.body, "TOPRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(colHdr, "bgSidebar", "borderHairline")
  f.colHdr = colHdr
  f.colHeaders = {}

  -- Footer bar (38px): "Track addon" input + summary count
  local footer = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  footer:SetHeight(38)
  footer:SetPoint("BOTTOMLEFT", f.body, "BOTTOMLEFT", 0, 0)
  footer:SetPoint("BOTTOMRIGHT", f.body, "BOTTOMRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(footer, "bgHeaderBot", "borderHairline")
  f.footer = footer

  local trackLbl = footer:CreateFontString(nil, "OVERLAY")
  trackLbl:SetPoint("LEFT", footer, "LEFT", 12, 0)
  RF.Theme.StyleFontString(trackLbl, 11, "textSecondary", "window")
  trackLbl:SetText("Track addon:")

  local trackBox = RF.Widgets.CreateEditBox(footer, {
    width = 160,
    height = 24,
    fontSize = 11,
    placeholder = "Addon folder name...",
    onEnter = function(val)
      if RC.AddTrackedAddon(val) then
        trackBox:SetText("")
        RC.RunVersionCheck()
      end
    end,
  })
  trackBox:SetPoint("LEFT", trackLbl, "RIGHT", 8, 0)

  local addBtn = RF.Widgets.CreateButton(footer, {
    label = "Add",
    width = 52,
    height = 24,
    fontSize = 11,
    variant = "secondary",
    onClick = function()
      if RC.AddTrackedAddon(trackBox:GetText()) then
        trackBox:SetText("")
        trackBox:ClearFocus()
        RC.RunVersionCheck()
      end
    end,
  })
  addBtn:SetPoint("LEFT", trackBox, "RIGHT", 6, 0)

  local summaryText = footer:CreateFontString(nil, "OVERLAY")
  summaryText:SetPoint("RIGHT", footer, "RIGHT", -12, 0)
  RF.Theme.StyleFontString(summaryText, 11, "textSecondary", "window")
  f.summaryText = summaryText

  -- Scrollable roster body
  local bodyWell = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  bodyWell:SetPoint("TOPLEFT", colHdr, "BOTTOMLEFT", 0, 0)
  bodyWell:SetPoint("BOTTOMRIGHT", footer, "TOPRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(bodyWell, "bgWell", "borderHairline")

  f.scrollWrap = RF.Widgets.CreateScrollContainer(bodyWell, {
    top = 2,
    bottom = 2,
    left = 2,
    right = 2,
    childWidth = 696,
  })
  f.rowPool = {}
end

local function refreshVerWindow()
  if not verFrame or not verFrame:IsShown() then
    return
  end
  local tracked = getTrackedAddons()
  local roster = collectCurrentRoster()
  local rows, stats = RC.BuildVersionMatrixRows(versionResponses, roster, tracked)

  -- Dynamic column layout inside 696px content width
  local nameW = 136
  local rfW = 94
  local planW = 104
  local remW = math.max(120, 684 - nameW - rfW - planW)
  local addonW = (#tracked > 0) and math.floor(remW / #tracked) or 0

  -- Render column headers
  local colDefs = {
    { label = "Raider", x = 12, w = nameW },
    { label = "RoomForty", x = 12 + nameW, w = rfW },
    { label = "Plan Sync", x = 12 + nameW + rfW, w = planW },
  }
  for a = 1, #tracked do
    local name = tracked[a]
    colDefs[#colDefs + 1] = {
      label = ADDON_SHORT_LABELS[name] or name,
      x = 12 + nameW + rfW + planW + (a - 1) * addonW,
      w = addonW,
    }
  end
  for i = 1, #verFrame.colHeaders do
    verFrame.colHeaders[i]:Hide()
  end
  for i = 1, #colDefs do
    local fs = verFrame.colHeaders[i]
    if not fs then
      fs = verFrame.colHdr:CreateFontString(nil, "OVERLAY")
      fs:SetJustifyH("LEFT")
      fs:SetWordWrap(false)
      verFrame.colHeaders[i] = fs
    end
    fs:ClearAllPoints()
    fs:SetPoint("LEFT", verFrame.colHdr, "LEFT", colDefs[i].x, 0)
    fs:SetWidth(colDefs[i].w - 6)
    RF.Theme.StyleFontString(fs, 10.5, "textMuted", "window")
    fs:SetText(colDefs[i].label)
    fs:Show()
  end

  -- Render roster rows (28px height)
  local child = verFrame.scrollWrap.child
  local pal = RF.Theme.GetPalette()
  for i = 1, #verFrame.rowPool do
    verFrame.rowPool[i]:Hide()
  end

  for i = 1, #rows do
    local r = rows[i]
    local row = verFrame.rowPool[i]
    if not row then
      row = CreateFrame("Frame", nil, child)
      row:SetHeight(28)
      row.bg = row:CreateTexture(nil, "BACKGROUND")
      row.bg:SetAllPoints(row)
      row.cells = {}
      verFrame.rowPool[i] = row
    end
    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", child, "TOPLEFT", 0, -((i - 1) * 28))
    row:SetPoint("TOPRIGHT", child, "TOPRIGHT", 0, -((i - 1) * 28))

    if r.rfStatus == "outdated" then
      row.bg:SetColorTexture(pal.bgCardAmber[1], pal.bgCardAmber[2], pal.bgCardAmber[3], 0.55)
    elseif (i % 2) == 0 then
      row.bg:SetColorTexture(pal.bgCard[1], pal.bgCard[2], pal.bgCard[3], 0.45)
    else
      row.bg:SetColorTexture(0, 0, 0, 0)
    end

    local cellValues = {
      { text = r.classToken and ("|cff" .. RF.Theme.GetClassHex(r.classToken) .. r.name .. "|r") or r.name, color = "textPrimary" },
      { text = r.rfText, color = colorForStatus(r.rfStatus) },
      { text = r.planText, color = (r.planStatus == "missing" and not r.responded) and "textMuted" or colorForStatus(r.planStatus) },
    }
    for a = 1, #tracked do
      local ac = r.addonCells[a] or { text = "—", status = "missing" }
      cellValues[#cellValues + 1] = {
        text = ac.text,
        color = (ac.text == "—") and "textMuted" or colorForStatus(ac.status),
      }
    end

    for c = 1, #row.cells do
      row.cells[c]:Hide()
    end
    for c = 1, #cellValues do
      local fs = row.cells[c]
      if not fs then
        fs = row:CreateFontString(nil, "OVERLAY")
        fs:SetJustifyH("LEFT")
        fs:SetWordWrap(false)
        row.cells[c] = fs
      end
      fs:ClearAllPoints()
      fs:SetPoint("LEFT", row, "LEFT", colDefs[c].x - 2, 0)
      fs:SetWidth(colDefs[c].w - 6)
      RF.Theme.StyleFontString(fs, 11.5, cellValues[c].color, "window")
      fs:SetText(cellValues[c].text)
      fs:Show()
    end

    row:Show()
  end

  verFrame.summaryText:SetText(string.format(
    "%d / %d responded  ·  %d outdated",
    stats.responded,
    stats.total,
    stats.outdated
  ))
  child:SetHeight(math.max(360, #rows * 28 + 8))
  verFrame.scrollWrap.UpdateScrollRange()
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
    ensureVerMatrix()
    verFrame:Show()
    refreshVerWindow()
  else
    RF.Print("Version check sent (v" .. RF.VERSION .. ")")
  end
end

RF.VersionCheckerMatrix = RC.RunVersionCheck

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
