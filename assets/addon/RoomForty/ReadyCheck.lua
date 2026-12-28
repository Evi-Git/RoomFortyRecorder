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

  local header = auditFrame:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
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
      local fs = badge:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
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

-- ---- `/rf ver` Raid Version & Sync Matrix (Q17 + GQ-12 RF.VersionCheckerMatrix) ----

local ADDON_SHORT_LABELS = {
  BigWigs = "BigWigs",
  NorthernSkyRaidTools = "NSRT",
  RCLootCouncil = "RCLC",
}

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

function RC.GetTrackedAddons()
  local src = getTrackedAddons()
  local out = {}
  for i = 1, #src do
    out[i] = src[i]
  end
  return out
end

function RC.AddTrackedAddon(addonName)
  local trimmed = RF.Trim(addonName or "")
  if trimmed == "" then
    return false, "Enter an addon folder name."
  end
  if #trimmed > MAX_ADDON_NAME_LEN or string.find(trimmed, "[%c|]") then
    return false, "Addon name must be 1–48 printable characters."
  end
  local db = RF.Profile.GetDB()
  if type(db.trackedVersionAddons) ~= "table" then
    db.trackedVersionAddons = defaultTrackedAddons()
  end
  for i = 1, #db.trackedVersionAddons do
    if string.lower(db.trackedVersionAddons[i]) == string.lower(trimmed) then
      return false, "Already tracking '" .. db.trackedVersionAddons[i] .. "'."
    end
  end
  if #db.trackedVersionAddons >= MAX_TRACKED_ADDONS then
    -- Keep column count readable inside 720px width.
    return false, "Maximum of 6 tracked addons reached. Click a tracked column header to remove one first."
  end
  db.trackedVersionAddons[#db.trackedVersionAddons + 1] = trimmed
  return true
end

function RC.RemoveTrackedAddon(addonName)
  local trimmed = RF.Trim(addonName or "")
  if trimmed == "" then
    return false, "Addon name is required."
  end
  local db = RF.Profile.GetDB()
  if type(db.trackedVersionAddons) ~= "table" then
    db.trackedVersionAddons = defaultTrackedAddons()
  end
  local target = string.lower(trimmed)
  for i = 1, #db.trackedVersionAddons do
    if string.lower(db.trackedVersionAddons[i]) == target then
      table.remove(db.trackedVersionAddons, i)
      return true
    end
  end
  return false, "Addon '" .. trimmed .. "' is not currently tracked."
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

-- What a raider's reply says about loot: the cell, and why they can't pass by themselves.
local LOOT_CELLS = {
  on = { text = "On", status = "current" },
  off = { text = "Off", status = "outdated", gap = "loot off" },
  nodata = { text = "Not synced", status = "outdated", gap = "not synced" },
  none = { text = "Not loaded", status = "missing", gap = "loot not loaded" },
}
local LOOT_OLD = { text = "Old version", status = "missing", gap = "old addon" }
-- From an addon newer than ours: we can't tell, and it isn't an old one.
local LOOT_UNKNOWN = { text = "?", status = "offline" }
local LOOT_SILENT = { text = "—", status = "missing", gap = "no answer" }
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
    if info.ver and compareVersions(info.ver, highestVer) > 0 then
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
          if not highestByAddon[aname] or compareVersions(av, highestByAddon[aname]) > 0 then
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
      if compareVersions(info.ver, highestVer) < 0 then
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
        local st = (highestByAddon[aname] and compareVersions(av, highestByAddon[aname]) < 0) and "outdated" or "current"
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
      inRoster = member ~= nil,
      responded = info ~= nil,
      rfText = rfText,
      rfStatus = rfStatus,
      planText = planText,
      planStatus = planStatus,
      loot = lootCell(info, online),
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

  local trackLbl = footer:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  trackLbl:SetPoint("LEFT", footer, "LEFT", 12, 0)
  RF.Theme.StyleFontString(trackLbl, 11, "textSecondary", "window")
  trackLbl:SetText("Track addon:")

  -- C2: Forward-declare trackBox so onEnter captures the local upvalue, not a nil global.
  local trackBox
  local function submitTrackedAddon(rawVal)
    local ok, err = RC.AddTrackedAddon(rawVal)
    if ok then
      trackBox:SetText("")
      trackBox:ClearFocus()
      RC.RunVersionCheck()
    elseif err then
      RF.PrintError(err)
    end
  end

  trackBox = RF.Widgets.CreateEditBox(footer, {
    width = 160,
    height = 24,
    fontSize = 11,
    placeholder = "Addon folder name...",
    onEnter = function(val)
      submitTrackedAddon(val)
    end,
  })
  trackBox:SetPoint("LEFT", trackLbl, "RIGHT", 8, 0)
  f.trackBox = trackBox

  local addBtn = RF.Widgets.CreateButton(footer, {
    label = "Add",
    width = 52,
    height = 24,
    fontSize = 11,
    variant = "secondary",
    onClick = function()
      submitTrackedAddon(trackBox:GetText())
    end,
  })
  addBtn:SetPoint("LEFT", trackBox, "RIGHT", 6, 0)
  f.addBtn = addBtn

  local summaryText = footer:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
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
  local lootW = 76
  local fixedW = nameW + rfW + planW + lootW
  local remW = math.max(120, 684 - fixedW)
  local addonW = (#tracked > 0) and math.floor(remW / #tracked) or 0

  -- Render column headers (C20: tracked addon columns are clickable to untrack)
  local colDefs = {
    { label = "Raider", x = 12, w = nameW },
    { label = "RoomForty", x = 12 + nameW, w = rfW },
    { label = "Plan Sync", x = 12 + nameW + rfW, w = planW },
    { label = "Loot", x = 12 + nameW + rfW + planW, w = lootW },
  }
  for a = 1, #tracked do
    local name = tracked[a]
    colDefs[#colDefs + 1] = {
      label = (ADDON_SHORT_LABELS[name] or name) .. " ×",
      addonName = name,
      x = 12 + fixedW + (a - 1) * addonW,
      w = addonW,
    }
  end
  for i = 1, #verFrame.colHeaders do
    verFrame.colHeaders[i]:Hide()
  end
  for i = 1, #colDefs do
    local col = colDefs[i]
    local hdr = verFrame.colHeaders[i]
    if not hdr then
      hdr = CreateFrame("Button", nil, verFrame.colHdr)
      hdr:SetHeight(24)
      hdr.fs = hdr:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      hdr.fs:SetAllPoints(hdr)
      hdr.fs:SetJustifyH("LEFT")
      hdr.fs:SetWordWrap(false)
      hdr:SetScript("OnClick", function(self)
        if self._addonName then
          if RC.RemoveTrackedAddon(self._addonName) then
            refreshVerWindow()
          end
        end
      end)
      hdr:SetScript("OnEnter", function(self)
        if self._addonName then
          RF.Theme.StyleFontString(self.fs, 10.5, "statusRed", "window")
          if type(_G.GameTooltip) == "table" then
            _G.GameTooltip:SetOwner(self, "ANCHOR_TOP")
            _G.GameTooltip:AddLine("Stop Tracking " .. self._addonName, 0.945, 0.961, 0.976)
            _G.GameTooltip:AddLine("Click to remove this addon column from the version matrix.", 0.580, 0.639, 0.722, true)
            _G.GameTooltip:Show()
          end
        end
      end)
      hdr:SetScript("OnLeave", function(self)
        RF.Theme.StyleFontString(self.fs, 10.5, "textMuted", "window")
        if type(_G.GameTooltip) == "table" then
          _G.GameTooltip:Hide()
        end
      end)
      verFrame.colHeaders[i] = hdr
    end
    hdr._addonName = col.addonName
    hdr:EnableMouse(col.addonName ~= nil)
    hdr:ClearAllPoints()
    hdr:SetPoint("LEFT", verFrame.colHdr, "LEFT", col.x, 0)
    hdr:SetWidth(math.max(24, col.w - 6))
    RF.Theme.StyleFontString(hdr.fs, 10.5, "textMuted", "window")
    hdr.fs:SetText(col.label)
    hdr:Show()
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
      { text = r.loot.text, color = r.responded and colorForStatus(r.loot.status) or "textMuted" },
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
        fs = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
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

local verReqSeq = 0
local activeVerReqId = nil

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
  refreshVerWindow()
  return true
end

--- `quiet` asks without opening the window; `onSent` is called once the question is out.
function RC.RunVersionCheck(quiet, onSent)
  versionResponses = {}
  local me = RF.GetPlayerNameRealm()
  verReqSeq = verReqSeq + 1
  activeVerReqId = RF.AddonKey(me) .. ":" .. tostring(RF.ServerTime()) .. ":" .. tostring(verReqSeq)
  local tracked = sanitizeTrackedAddonList(getTrackedAddons()) or {}
  local localInfo = buildLocalVersionInfo(tracked)
  localInfo.sender = me
  localInfo.reqId = activeVerReqId
  versionResponses[RF.AddonKey(me)] = localInfo

  if RF.Comms then
    RF.Comms.Send("VER_REQ", { ver = RF.VERSION, reqId = activeVerReqId, addons = tracked }, nil, nil, onSent)
  end

  if quiet then
    refreshVerWindow()
  elseif RF.IsWoW then
    ensureVerMatrix()
    verFrame:GoHome()
    verFrame:Show()
    refreshVerWindow()
  else
    RF.Print("Version check sent (v" .. RF.VERSION .. ")")
  end
end

RF.VersionCheckerMatrix = RC.RunVersionCheck

function RC.RegisterHandlers()
  RF.Comms.RegisterHandler("VER_REQ", RC, function(_, payload)
    RF.Comms.Send("VER_RES", RC.HandleVersionRequest(payload))
  end)
  RF.Comms.RegisterHandler("VER_RES", RC, function(_, payload, sender)
    RC.HandleVersionResponse(payload, sender)
  end)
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
