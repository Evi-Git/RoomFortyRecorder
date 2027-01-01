-- [RoomForty] The version check (`/tk ver`, a page of the `/tk` window) and the
-- personal ready check bar (Wave 6.1a — Midnight 12.1.7).
--
-- Checks on READY_CHECK (100% personal, zero combat taint):
--   * Flask / Phial aura active
--   * Well Fed aura active
--   * Raid Buffs present for classes in the current group
--   * Gateway Control Shard (item 188152) bound on an action bar
--   * Broadcasts version + active planRev when queried via `/tk ver`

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
local readyCheckActive = false

local function getLocalizedSpellNames(ids)
  local names = {}
  if type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
    for i = 1, #ids do
      local ok, name = pcall(C_Spell.GetSpellName, ids[i])
      if ok and type(name) == "string" and not RF.IsSecret(name) and name ~= "" then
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
      if okN and type(n) == "string" and not RF.IsSecret(n) and n ~= "" then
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

local AUDIT_W, AUDIT_H = 440, 42
local AUDIT_ANCHOR = { point = "CENTER", relPoint = "CENTER", x = 0, y = -170 }

-- The live bar, and its sample in Move on screen.
local function createAuditBar(name, parent)
  local f = CreateFrame("Frame", name, parent, "BackdropTemplate")
  f:SetSize(AUDIT_W, AUDIT_H)
  f.chips = {}
  f.header = f:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  f.header:SetPoint("LEFT", 12, 0)
  return f
end

local function ensureAuditFrame()
  if auditFrame or not RF.IsWoW then
    return
  end
  auditFrame = createAuditBar("RoomFortyReadyCheckBar", UIParent)
  auditFrame:SetFrameStrata("MEDIUM")
  auditFrame:Hide()
  if RF.Mover then
    RF.Mover.RegisterAnchor("readyCheckBar", auditFrame, AUDIT_ANCHOR)
  end
end

local function drawAuditBar(f, chips)
  RF.Theme.ApplyGlassFrame(f, "bgShell", { hairlineKey = "accentCyan", specular = true })
  RF.Theme.StyleFontString(f.header, 11.5, "accentCyan", "hud")
  f.header:SetText("READY")
  local pal = RF.Theme.GetPalette()
  local xOffset = 66
  for i = 1, #f.chips do
    f.chips[i]:Hide()
  end
  for i = 1, #chips do
    local c = chips[i]
    local badge = f.chips[i]
    if not badge then
      badge = CreateFrame("Frame", nil, f, "BackdropTemplate")
      badge:SetHeight(24)
      local fs = badge:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      fs:SetPoint("CENTER")
      badge.text = fs
      f.chips[i] = badge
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
    badge:SetPoint("LEFT", f, "LEFT", xOffset, 0)
    badge:Show()
    xOffset = xOffset + w + 6
  end
  f:SetWidth(math.max(240, xOffset + 10))
end

function RC.ShowAuditBar()
  if not RF.IsWoW then
    return
  end
  if RF.Profile and not RF.Profile.Get("core.readyCheckBar") then
    return
  end
  if RF.Preview and RF.Preview.IsActive() then
    return -- Move on screen shows a sample there; the real one comes after it
  end
  ensureAuditFrame()
  drawAuditBar(auditFrame, RC.BuildAuditChips())
  auditFrame:Show()
end

function RC.HideAuditBar()
  if auditFrame then
    auditFrame:Hide()
  end
end

-- ---- `assign:` lines under the audit bar -----------------------------------

local ASSIGN_MAX_LINES = 6
local ASSIGN_WIDTH = 440
-- READY_CHECK_FINISHED can come two seconds after the start: leave time to read.
local ASSIGN_LINGER_SECONDS = 10
local assignFrame = nil
local assignToken = 0

function RC.IsReadyCheckActive()
  return readyCheckActive
end

function RC.HideAssignments()
  assignToken = assignToken + 1
  if assignFrame then
    assignFrame:Hide()
  end
end

--- Show this raider's ready-check assignment lines; nil or empty hides them.
function RC.ShowAssignments(lines)
  if not RF.IsWoW then
    return
  end
  if type(lines) ~= "table" or #lines == 0 then
    RC.HideAssignments()
    return
  end
  ensureAuditFrame()
  if not assignFrame then
    assignFrame = CreateFrame("Frame", "RoomFortyReadyCheckAssignments", UIParent, "BackdropTemplate")
    assignFrame:SetFrameStrata("MEDIUM")
    assignFrame:SetClampedToScreen(true)
    -- Follows the audit bar's anchor, which keeps its place even while hidden.
    assignFrame:SetPoint("TOP", auditFrame, "BOTTOM", 0, -6)
    assignFrame.title = assignFrame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    assignFrame.title:SetPoint("TOPLEFT", assignFrame, "TOPLEFT", 12, -8)
    assignFrame.body = assignFrame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    assignFrame.body:SetPoint("TOPLEFT", assignFrame, "TOPLEFT", 12, -26)
    assignFrame.body:SetWidth(ASSIGN_WIDTH - 24)
    assignFrame.body:SetJustifyH("LEFT")
  end
  assignToken = assignToken + 1
  RF.Theme.ApplyGlassFrame(assignFrame, "bgShell", { hairlineKey = "accentCyan", specular = true })
  RF.Theme.StyleFontString(assignFrame.title, 11.5, "accentCyan", "hud")
  RF.Theme.StyleFontString(assignFrame.body, 13, "textPrimary", "hud")
  assignFrame.title:SetText("YOUR ASSIGNMENTS")
  local shown = {}
  for i = 1, math.min(#lines, ASSIGN_MAX_LINES) do
    shown[i] = lines[i]
  end
  if #lines > ASSIGN_MAX_LINES then
    shown[#shown + 1] = string.format("+%d more not shown", #lines - ASSIGN_MAX_LINES)
  end
  assignFrame.body:SetText(table.concat(shown, "\n"))
  -- Show first: the wrapped text height only resolves on a visible frame.
  assignFrame:Show()
  assignFrame:SetSize(ASSIGN_WIDTH, math.max(#shown * 17, assignFrame.body:GetStringHeight() or 0) + 36)
end

function RC.HideAssignmentsSoon()
  assignToken = assignToken + 1
  local token = assignToken
  if type(C_Timer) ~= "table" or type(C_Timer.After) ~= "function" then
    RC.HideAssignments()
    return
  end
  C_Timer.After(ASSIGN_LINGER_SECONDS, function()
    if token == assignToken then
      RC.HideAssignments()
    end
  end)
end

-- ---- `/tk ver`: who has the addon, the plan and loot -----------------------

-- Which other addons a raider has isn't shown any more, but addons before 0.2.13
-- still ask for it, and one that names none wants the list in our saved data.
local MAX_TRACKED_ADDONS = 6
local MAX_ADDON_NAME_LEN = 48

local function defaultTrackedAddons()
  return { "BigWigs", "NorthernSkyRaidTools", "RCLootCouncil" }
end

local function sanitizeTrackedAddonList(raw)
  if type(raw) ~= "table" then
    return nil
  end
  local out = {}
  local seen = {}
  for i = 1, #raw do
    local item = raw[i]
    if type(item) == "string" and not RF.IsSecret(item) then
      local trimmed = RF.Trim(item)
      if trimmed ~= "" and #trimmed <= MAX_ADDON_NAME_LEN and not string.find(trimmed, "[%c|]") then
        local lower = string.lower(trimmed)
        if not seen[lower] then
          seen[lower] = true
          out[#out + 1] = trimmed
          if #out >= MAX_TRACKED_ADDONS then
            break
          end
        end
      end
    end
  end
  return out
end

local function getTrackedAddons()
  local db = RF.Profile and RF.Profile.GetDB()
  if db and type(db.trackedVersionAddons) == "table" then
    return db.trackedVersionAddons
  end
  return defaultTrackedAddons()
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
      if ok and type(ver) == "string" and not RF.IsSecret(ver) and ver ~= "" then
        out[name] = ver
      end
    end
  end
  return out
end

--- Compare version strings numerically across all numeric segments (C11: handles
--- x.y.z, x.y like 1.9 vs 1.10, and single-number tags like BigWigs v99 vs v431).
local function compareVersions(a, b)
  local sa, sb = tostring(a or ""), tostring(b or "")
  local pa, pb = {}, {}
  for num in string.gmatch(sa, "%d+") do
    pa[#pa + 1] = tonumber(num) or 0
  end
  for num in string.gmatch(sb, "%d+") do
    pb[#pb + 1] = tonumber(num) or 0
  end
  if #pa > 0 and #pb > 0 then
    local n = math.max(#pa, #pb)
    for i = 1, n do
      local na = pa[i] or 0
      local nb = pb[i] or 0
      if na ~= nb then
        return na < nb and -1 or 1
      end
    end
    return 0
  end
  if sa == sb then return 0 end
  return sa < sb and -1 or 1
end

RC.CompareVersions = compareVersions

local function normalizeRosterName(name, realm)
  if RF.IsSecret(name) or type(name) ~= "string" or name == "" then
    return nil
  end
  if string.find(name, "-", 1, true) then
    return name
  end
  local r = (not RF.IsSecret(realm) and type(realm) == "string" and realm ~= "") and realm or nil
  if not r and type(GetNormalizedRealmName) == "function" then
    local norm = GetNormalizedRealmName()
    if not RF.IsSecret(norm) and type(norm) == "string" and norm ~= "" then
      r = norm
    end
  end
  if r then
    return name .. "-" .. r
  end
  return name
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
      local full = normalizeRosterName(name)
      if full then
        local key = RF.AddonKey(full)
        roster[key] = {
          key = key,
          name = full,
          classToken = (not RF.IsSecret(fileName)) and fileName or nil,
          online = RF.IsSecret(online) or online ~= false,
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
      local full = normalizeRosterName(n, r)
      if full then
        local cls = nil
        if type(UnitClass) == "function" then
          local _, tok = UnitClass(unit)
          if not RF.IsSecret(tok) then cls = tok end
        end
        -- Online unless the game says otherwise in a form we may read.
        local online = true
        if type(UnitIsConnected) == "function" then
          local connected = UnitIsConnected(unit)
          online = RF.IsSecret(connected) or connected ~= false
        end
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

RC.CollectCurrentRoster = collectCurrentRoster

-- What a raider's reply says about loot: the words, and why they can't pass by themselves.
local LOOT_CELLS = {
  on = { text = "Yes", status = "current" },
  off = { text = "No, loot council is off", status = "outdated", gap = "loot off" },
  nodata = { text = "No, never synced", status = "outdated", gap = "not synced" },
  none = { text = "No, loot isn't loaded", status = "missing", gap = "loot not loaded" },
}
local LOOT_OLD = { text = "No, addon too old", status = "missing", gap = "old addon" }
-- From an addon newer than ours: we can't tell, and it isn't an old one.
local LOOT_UNKNOWN = { text = "Can't tell", status = "offline" }
local LOOT_SILENT = { text = "No", status = "missing", gap = "no answer" }
local LOOT_OFFLINE = { text = "—", status = "offline" }

local function lootCell(info, online)
  if info then
    if info.loot == nil then return LOOT_OLD end
    return LOOT_CELLS[info.loot] or LOOT_UNKNOWN
  end
  return online and LOOT_SILENT or LOOT_OFFLINE
end

-- Without the guild's data nobody can tell who leads loot, so they wouldn't pass.
local function lootState()
  local loot = RF.GetModule("Loot")
  if not loot then
    return "none"
  elseif not RF.IsModuleEnabled("Loot") then
    return "off"
  end
  return loot.Setup and loot.Setup.Reason() and "nodata" or "on"
end

local STATE_ORDER = { needs = 1, ready = 2, offline = 3 }
local STATUS_ORDER = { outdated = 1, missing = 2, current = 3, offline = 4 }

-- Whoever needs something first: by addon, then plan, then loot.
local function rowBefore(a, b)
  if a.state ~= b.state then
    return STATE_ORDER[a.state] < STATE_ORDER[b.state]
  elseif a.rfStatus ~= b.rfStatus then
    return STATUS_ORDER[a.rfStatus] < STATUS_ORDER[b.rfStatus]
  elseif a.planStatus ~= b.planStatus then
    return STATUS_ORDER[a.planStatus] < STATUS_ORDER[b.planStatus]
  elseif a.loot.status ~= b.loot.status then
    return STATUS_ORDER[a.loot.status] < STATUS_ORDER[b.loot.status]
  end
  return a.fullName < b.fullName
end

--- Merges the answers with the whole group, so whoever didn't answer or is offline
--- has a row too. Each row has a `state`: "needs" something, "ready" or "offline".
function RC.BuildVersionMatrixRows(responses, roster)
  responses = responses or {}
  roster = roster or {}

  local highestVer = RF.VERSION
  local highestRev = 0
  for _, info in pairs(responses) do
    if info.ver and compareVersions(info.ver, highestVer) > 0 then
      highestVer = info.ver
    end
    highestRev = math.max(highestRev, tonumber(info.rev) or 0)
  end

  local keys = {}
  for key in pairs(roster) do
    keys[#keys + 1] = key
  end
  for key in pairs(responses) do
    if not roster[key] then
      keys[#keys + 1] = key
    end
  end

  local rows = {}
  local stats = { total = #keys, responded = 0, outdated = 0, highestVer = highestVer }
  for _, key in ipairs(keys) do
    local member, info = roster[key], responses[key]
    local online = member == nil or member.online ~= false
    local fullName = (member and member.name) or (info and info.sender) or key

    local rfStatus = online and "missing" or "offline"
    local rfText = online and "No answer" or "Offline"
    local planStatus, planText = rfStatus, "—"
    if info then
      stats.responded = stats.responded + 1
      rfStatus, rfText = "current", tostring(info.ver or "?")
      if compareVersions(info.ver, highestVer) < 0 then
        rfStatus, rfText = "outdated", rfText .. ", out of date"
        stats.outdated = stats.outdated + 1
      end
      planStatus, planText = "current", "Up to date"
      if (tonumber(info.plans) or 0) == 0 and (info.hash == nil or info.hash == "none") then
        planStatus, planText = "missing", "Never synced"
      elseif (tonumber(info.rev) or 0) < highestRev then
        planStatus, planText = "outdated", "Out of date"
      elseif highestRev == 0 then
        planText = "No plan yet"
      end
    end

    local loot = lootCell(info, online)
    local fine = info and rfStatus == "current" and planStatus == "current" and not loot.gap
    rows[#rows + 1] = {
      key = key,
      name = string.match(fullName, "^([^%-]+)") or fullName,
      fullName = fullName,
      classToken = member and member.classToken or (info and info.classToken) or nil,
      online = online,
      inRoster = member ~= nil,
      responded = info ~= nil,
      state = not online and "offline" or fine and "ready" or "needs",
      rfText = rfText,
      rfStatus = rfStatus,
      planText = planText,
      planStatus = planStatus,
      loot = loot,
    }
  end
  table.sort(rows, rowBefore)
  return rows, stats
end

local function buildLocalVersionInfo(trackedList)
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
    loot = lootState(),
    addons = RC.GetLocalAddonVersions(trackedList),
  }
end

local verReqSeq = 0
local activeVerReqId = nil

local ANSWER_TIME = 6 -- seconds the raid gets to answer, once our question is out
local SEND_TIME = 12 -- seconds until we say that it isn't out yet
local ASK_AGAIN = 30 -- coming back to the page asks again only after this long

-- The last question: `state` is nil (never asked), "asking", "held" (the game keeps it
-- back) or "done". `blocked`: we wanted to ask in a fight, and haven't asked since.
local check = { state = nil, askedAt = nil, blocked = false }

local function inFight()
  return RF.Comms ~= nil and RF.Comms.IsLockedDown()
end

local function checkChanged()
  RF.FireCallback("VERSION_CHECK_CHANGED")
end

local function setCheckState(id, state)
  if activeVerReqId == id and check.state ~= "done" then
    check.state = state
    checkChanged()
  end
end

local function after(seconds, fn)
  if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(seconds, fn)
  end
end

function RC.GetActiveVersionReqId()
  return activeVerReqId
end

function RC.GetVersionResponses()
  return versionResponses
end

function RC.HandleVersionRequest(payload)
  local reqAddons = nil
  local reqId = nil
  if type(payload) == "table" then
    if type(payload.addons) == "table" then
      reqAddons = sanitizeTrackedAddonList(payload.addons)
    end
    if type(payload.reqId) == "string" and not RF.IsSecret(payload.reqId) and #payload.reqId > 0 and #payload.reqId <= 80 then
      reqId = payload.reqId
    end
  end
  local info = buildLocalVersionInfo(reqAddons)
  if reqId then
    info.reqId = reqId
  end
  return info
end

--- C22: Ignore VER_RES replies stamped with a different officer's reqId so
--- overlapping version checks never clobber columns, while still accepting
--- replies without reqId from 1.9.192 clients. C27: a reply without a reqId may be
--- answering someone else's check, so it never replaces one that matched ours.
function RC.HandleVersionResponse(payload, sender)
  if type(payload) ~= "table" or not sender then
    return false
  end
  if payload.reqId ~= nil and payload.reqId ~= activeVerReqId then
    return false
  end
  local senderKey = RF.AddonKey(sender)
  if senderKey == "" then
    return false
  end
  local known = versionResponses[senderKey]
  if payload.reqId == nil and known and known.reqId ~= nil and known.reqId == activeVerReqId then
    return false
  end
  payload.sender = sender
  versionResponses[senderKey] = payload
  checkChanged()
  return true
end

local function askGroup(onSent)
  versionResponses = {}
  local me = RF.GetPlayerNameRealm()
  verReqSeq = verReqSeq + 1
  local id = RF.AddonKey(me) .. ":" .. tostring(RF.ServerTime()) .. ":" .. tostring(verReqSeq)
  activeVerReqId = id
  local mine = buildLocalVersionInfo({})
  mine.sender = me
  mine.reqId = id
  versionResponses[RF.AddonKey(me)] = mine

  check.state, check.askedAt = "asking", RF.ServerTime()
  if not RF.Comms then return end
  local sent = false
  RF.Comms.Send("VER_REQ", { ver = RF.VERSION, reqId = id, addons = {} }, nil, nil, function()
    sent = true
    if activeVerReqId == id then -- held back until after a fight, it asks only now
      check.blocked, check.askedAt = false, RF.ServerTime()
    end
    setCheckState(id, "asking")
    after(ANSWER_TIME, function() setCheckState(id, "done") end)
    if onSent then onSent() end
  end)
  after(SEND_TIME, function()
    if not sent then setCheckState(id, "held") end
  end)
end

--- Asks everyone in the group. `quiet` doesn't open the page; `onSent` is called once
--- the question is out. In a fight nothing is asked, not even later: the answers so
--- far stay.
function RC.RunVersionCheck(quiet, onSent)
  check.blocked = inFight()
  if not check.blocked then
    askGroup(onSent)
  end
  if quiet then
    checkChanged()
  elseif RF.IsWoW then
    RF.Settings.Open("version")
  else
    RF.Print("Version check sent (v" .. RF.VERSION .. ")")
  end
end

-- ---- The Version check page of `/tk` ---------------------------------------
-- `Settings.lua` shows it, and draws it again on VERSION_CHECK_CHANGED.

local PAGE_ROW_H, PAGE_HEAD_H, PAGE_TOP_H = 29, 28, 44
-- Left edge and width of the columns, of a page 726 wide.
local PAGE_COLUMNS = {
  { "Raider", 14, 176 }, { "Addon", 200, 144 }, { "Plan", 352, 140 }, { "Passes on loot by itself", 500, 214 },
}
local STATUS_COLOR = { current = "textSoft", outdated = "statusAmber", missing = "statusRed", offline = "textSecondary" }

local pageFrame = nil
local onlyNeeds = false

--- Coming to the page asks, unless we just did. My own row is always from now.
function RC.OnPageOpened()
  onlyNeeds = false
  if not check.askedAt or RF.ServerTime() - check.askedAt >= ASK_AGAIN then
    RC.RunVersionCheck(true)
  elseif not inFight() then
    check.blocked = false
  end
  local key = RF.AddonKey(RF.GetPlayerNameRealm())
  local mine = versionResponses[key]
  if mine then
    local info = buildLocalVersionInfo({})
    info.sender, info.reqId = mine.sender, mine.reqId
    versionResponses[key] = info
  end
end

--- What the page says: the rows of our group, how many of them need something, and
--- the line on top as `good` (said first, in green) and `rest`.
function RC.DescribeCheck()
  local rows, count = {}, { needs = 0, ready = 0, offline = 0 }
  local answered, silent = 0, 0
  for _, r in ipairs((RC.BuildVersionMatrixRows(versionResponses, collectCurrentRoster()))) do
    if r.inRoster then -- someone who answered and left needs nothing from us
      rows[#rows + 1] = r
      count[r.state] = count[r.state] + 1
      if r.responded then
        answered = answered + 1
      elseif r.online then
        silent = silent + 1
      end
    end
  end

  local waiting = check.state ~= "done" and silent > 0
  if waiting then
    -- Below whoever we know needs something, above the rest.
    local known, open, rest = {}, {}, {}
    for _, r in ipairs(rows) do
      local list = r.state ~= "needs" and rest or r.responded and known or open
      list[#list + 1] = r
      if list == open then
        r.rfText, r.loot = check.state and "Waiting" or "Not asked yet", LOOT_OFFLINE
        r.rfStatus, r.planStatus = "offline", "offline"
      end
    end
    rows = known
    for _, list in ipairs({ open, rest }) do
      for _, r in ipairs(list) do rows[#rows + 1] = r end
    end
  end

  local good, rest, warn = "", nil, false
  local asking = check.state == "asking" or check.state == "held"
  if check.blocked and (inFight() or not asking) then
    warn = inFight()
    rest = warn and "In a fight the game doesn't let addons ask." or "The fight is over, so you can check again."
    if check.askedAt then
      rest = rest .. " This is from " .. RF.AgoText(RF.ServerTime() - check.askedAt) .. "."
    end
  elseif waiting and check.state == "held" then
    warn, rest = true, "The game is holding our question back. Check again in a moment."
  elseif waiting then
    rest = string.format("Asking. %d of %d have answered.", answered, #rows)
  elseif #rows == 1 then
    rest = "You're not in a group, so this is only you."
  else
    good = count.ready == #rows and "Everyone is ready." or string.format("%d of %d are ready.", count.ready, #rows)
    local parts = {}
    if count.needs > 0 then
      parts[1] = count.needs .. (count.needs == 1 and " needs something" or " need something")
    end
    if count.offline > 0 then
      parts[#parts + 1] = count.offline .. (count.offline == 1 and " is offline" or " are offline")
    end
    rest = #parts > 0 and table.concat(parts, ", ") .. "." or ""
  end
  return { rows = rows, needs = count.needs, waiting = waiting, good = good, rest = rest, warn = warn }
end

local function pageText(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  fs:SetJustifyH("LEFT")
  fs:SetWordWrap(false)
  RF.Theme.StyleFontString(fs, size, color, "window")
  return fs
end

local function ensurePage(parent, width)
  if pageFrame then return pageFrame end
  local f = CreateFrame("Frame", nil, parent)
  f:SetWidth(width)
  f.good = pageText(f, 14.5, "statusGreen")
  f.good:SetPoint("LEFT", f, "TOPLEFT", 0, -15)
  f.rest = pageText(f, 14.5, "textSoft")

  f.againBtn = RF.Widgets.CreateButton(f, {
    label = "Check again", width = 104, height = 30, fontSize = 14, variant = "accent",
    onClick = function() RC.RunVersionCheck(true) end,
  })
  f.againBtn:SetPoint("TOPRIGHT", f, "TOPRIGHT", 0, 0)
  f.onlyBtn = RF.Widgets.CreateButton(f, {
    width = 142, height = 30, fontSize = 14,
    onClick = function()
      onlyNeeds = not onlyNeeds
      checkChanged()
    end,
  })
  f.onlyBtn:SetPoint("RIGHT", f.againBtn, "LEFT", -8, 0)

  f.box = CreateFrame("Frame", nil, f, "BackdropTemplate")
  f.box:SetPoint("TOPLEFT", f, "TOPLEFT", 0, -PAGE_TOP_H)
  f.box:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(f.box, "bgSidebar", "borderHairline")
  for _, col in ipairs(PAGE_COLUMNS) do
    local fs = pageText(f.box, 13, "textSecondary")
    fs:SetPoint("LEFT", f.box, "TOPLEFT", col[2], -PAGE_HEAD_H / 2)
    fs:SetText(col[1])
  end
  f.rows = {}
  pageFrame = f
  return f
end

local function acquirePageRow(f, i)
  local row = f.rows[i]
  if row then return row end
  row = CreateFrame("Frame", nil, f.box)
  row:SetHeight(PAGE_ROW_H)
  row:SetPoint("TOPLEFT", f.box, "TOPLEFT", 1, -PAGE_HEAD_H - (i - 1) * PAGE_ROW_H)
  row:SetPoint("TOPRIGHT", f.box, "TOPRIGHT", -1, -PAGE_HEAD_H - (i - 1) * PAGE_ROW_H)
  row.hover = row:CreateTexture(nil, "BACKGROUND")
  row.hover:SetAllPoints(row)
  local hov, div = RF.Theme.GetColor("bgCardHover"), RF.Theme.GetColor("divider")
  row.hover:SetColorTexture(hov[1], hov[2], hov[3], 1)
  row.hover:Hide()
  local line = row:CreateTexture(nil, "BORDER")
  line:SetHeight(RF.Theme.Pixel(row))
  line:SetPoint("TOPLEFT", row, "TOPLEFT", 0, 0)
  line:SetPoint("TOPRIGHT", row, "TOPRIGHT", 0, 0)
  line:SetColorTexture(div[1], div[2], div[3], div[4])
  row.cells = {}
  for c, col in ipairs(PAGE_COLUMNS) do
    row.cells[c] = pageText(row, 14, "textSoft")
    row.cells[c]:SetPoint("LEFT", row, "LEFT", col[2] - 1, 0)
    row.cells[c]:SetWidth(col[3])
  end
  row:EnableMouse(true)
  row:SetScript("OnEnter", function(self) self.hover:Show() end)
  row:SetScript("OnLeave", function(self) self.hover:Hide() end)
  row:SetScript("OnHide", function(self) self.hover:Hide() end)
  f.rows[i] = row
  return row
end

--- Draws the page's content into `parent` and returns its frame, sized.
function RC.PaintPage(parent, width)
  local f = ensurePage(parent, width)
  local view = RC.DescribeCheck()
  f.good:SetText(view.good)
  f.good:SetShown(view.good ~= "")
  RF.Theme.StyleFontString(f.rest, 14.5, view.warn and "statusAmber" or "textSoft", "window")
  f.rest:SetText(view.rest)
  f.rest:ClearAllPoints()
  if view.good ~= "" then
    f.rest:SetPoint("LEFT", f.good, "RIGHT", 6, 0)
  else
    f.rest:SetPoint("LEFT", f, "TOPLEFT", 0, -15)
  end

  -- While we wait nobody can tell who needs something, so a filter stays as it is.
  f.onlyBtn:SetShown(view.needs > 0 and #view.rows > 1 and not view.waiting or onlyNeeds)
  f.onlyBtn:SetLabel(onlyNeeds and "Show everyone" or "Only show those " .. view.needs)
  f.onlyBtn:SetActiveState(onlyNeeds)

  local used = 0
  for _, r in ipairs(view.rows) do
    if not onlyNeeds or r.state == "needs" then
      used = used + 1
      local row = acquirePageRow(f, used)
      local class = RF.Theme.CLASS_COLORS[r.classToken or ""] or RF.Theme.GetColor("textPrimary")
      row.cells[1]:SetTextColor(class[1], class[2], class[3], 1)
      row.cells[1]:SetText(r.name)
      for c, cell in ipairs({ { r.rfText, r.rfStatus }, { r.planText, r.planStatus }, { r.loot.text, r.loot.status } }) do
        local color = cell[1] == "—" and "textSecondary" or STATUS_COLOR[cell[2]]
        RF.Theme.StyleFontString(row.cells[c + 1], 14, color, "window")
        row.cells[c + 1]:SetText(cell[1])
      end
      row:Show()
    end
  end
  for i = used + 1, #f.rows do
    f.rows[i]:Hide()
  end
  f:SetHeight(PAGE_TOP_H + PAGE_HEAD_H + used * PAGE_ROW_H + 1)
  return f
end

function RC.RegisterHandlers()
  RF.Comms.RegisterHandler("VER_REQ", RC, function(_, payload)
    RF.Comms.Send("VER_RES", RC.HandleVersionRequest(payload))
  end)
  RF.Comms.RegisterHandler("VER_RES", RC, function(_, payload, sender)
    RC.HandleVersionResponse(payload, sender)
  end)
end

-- The page may still say that a fight is on. A moment later, once we may ask again.
RF.RegisterCallback("ENCOUNTER_ENDED", RC, function()
  if check.blocked then after(1, checkChanged) end
end)

if RF.IsWoW then
  RF.RegisterCallback("PREVIEW_ENTERED", RC, RC.HideAuditBar)
  RF.RegisterCallback("PREVIEW_EXITED", RC, function()
    if readyCheckActive then RC.ShowAuditBar() end
  end)
  if RF.Preview then
    RF.Preview.RegisterGroup({
      id = "ready", label = "Ready check", anchorKey = "readyCheckBar", page = "ready", needs = { "core.readyCheckBar" }, tagAt = "BOTTOMLEFT",
      width = AUDIT_W, height = AUDIT_H, savePoint = "CENTER", default = AUDIT_ANCHOR, rows = {},
      build = function(stage, samples)
        samples[1] = createAuditBar(nil, stage)
        samples[1]:SetPoint("CENTER", stage, "CENTER", 0, 0)
      end,
      layout = function(stage, samples)
        drawAuditBar(samples[1], {
          { label = "Flask", state = "ok" }, { label = "Food", state = "missing" },
          { label = "Intellect", state = "ok" }, { label = "Fortitude", state = "ok" },
        })
        stage:SetSize(samples[1]:GetWidth(), AUDIT_H)
      end,
    })
  end

  local frame = CreateFrame("Frame")
  frame:RegisterEvent("PLAYER_LOGIN")
  frame:RegisterEvent("READY_CHECK")
  frame:RegisterEvent("READY_CHECK_FINISHED")
  frame:RegisterEvent("PLAYER_REGEN_DISABLED")
  frame:SetScript("OnEvent", function(_, event)
    if event == "PLAYER_LOGIN" then
      -- Register the anchor at login, so a saved place holds from the first ready check.
      ensureAuditFrame()
      if RF.Comms then
        RC.RegisterHandlers()
      end
    elseif event == "READY_CHECK" then
      readyCheckActive = true
      RC.ShowAuditBar()
      RF.FireCallback("READY_CHECK_STARTED")
    elseif event == "READY_CHECK_FINISHED" or event == "PLAYER_REGEN_DISABLED" then
      readyCheckActive = false
      RC.HideAuditBar()
      if event == "PLAYER_REGEN_DISABLED" then
        RC.HideAssignments()
      else
        RC.HideAssignmentsSoon()
      end
    end
  end)
end

return RC
