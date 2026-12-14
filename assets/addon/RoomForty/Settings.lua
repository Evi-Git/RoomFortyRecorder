-- [RoomForty] `/rf` 4-Pillar Settings Window & Slash Command Router
-- (Wave 6.1a — Midnight 12.1.7).
--
-- Architecture (GQ-6 §4 + approved mockup Mode B):
--   * Persistent global header: Search input, `Overrides Only (N)` toggle,
--     Profile selector, `Unlock HUD`, `Live Test`, and Toolkit Sync Pill.
--   * 4-pillar left sidebar: `Core`, `Reminders`, `Timers`, `Loot` with flat
--     sub-pages (max 3 per pillar).
--   * 3-tier provenance badges on every control:
--       - Guild Default (muted)
--       - Personal Override (sky blue + 1-click Reset)
--       - Guild Updated (amber dot + inline diff banner + Accept Guild Default)

local RF = _G.RoomForty
local Settings = {}
RF.Settings = Settings

local PILLARS = {
  { id = "Core", pages = { "Appearance & Media", "Audio & Muter", "Profiles & Ready Check" } },
  { id = "Reminders", pages = { "Combat Displays", "Static Raid Note", "Live Push & Paste" } },
  { id = "Timers", pages = { "Module Status" } },
  { id = "Loot", pages = { "Module Status" } },
}

local ui = {
  frame = nil,
  pillar = "Core",
  page = "Appearance & Media",
  search = "",
  overridesOnly = false,
  rowPool = {},
  navButtons = {},
}

local function formatValue(v)
  if type(v) == "boolean" then
    return v and "On" or "Off"
  end
  return tostring(v)
end

local function refreshSyncPill()
  if not ui.frame or not ui.frame.syncBtn then
    return
  end
  local s = RF.GetDataSummary()
  if s.loaded then
    ui.frame.syncBtn.label:SetText(string.format("Synced · %d plans", s.planCount))
  else
    ui.frame.syncBtn.label:SetText("No Data.lua")
  end
end

local function refreshOverridesBtn()
  if not ui.frame or not ui.frame.overridesBtn then
    return
  end
  local n = RF.Profile.CountOverrides()
  local prefix = ui.overridesOnly and "[x] " or ""
  ui.frame.overridesBtn.label:SetText(string.format("%sOverrides (%d)", prefix, n))
end

local function acquireRow(parent, idx)
  local row = ui.rowPool[idx]
  if row then
    return row
  end
  row = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  row:SetHeight(56)
  row.label = row:CreateFontString(nil, "OVERLAY")
  row.label:SetPoint("TOPLEFT", 12, -8)
  row.desc = row:CreateFontString(nil, "OVERLAY")
  row.desc:SetPoint("TOPLEFT", 12, -25)
  row.desc:SetWidth(330)
  row.desc:SetJustifyH("LEFT")
  row.prov = row:CreateFontString(nil, "OVERLAY")
  row.prov:SetPoint("BOTTOMLEFT", 12, 6)

  row.actionBtn = RF.Theme.CreateButton(row, "", 116, 24)
  row.actionBtn:SetPoint("RIGHT", row, "RIGHT", -114, 0)

  row.keepBtn = RF.Theme.CreateButton(row, "Keep", 44, 24)
  row.keepBtn:SetPoint("RIGHT", row, "RIGHT", -62, 0)
  row.keepBtn:Hide()

  row.resetBtn = RF.Theme.CreateButton(row, "Reset", 48, 24)
  row.resetBtn:SetPoint("RIGHT", row, "RIGHT", -10, 0)

  ui.rowPool[idx] = row
  return row
end

local function renderRows()
  if not ui.frame or not ui.frame.contentChild then
    return
  end
  for i = 1, #ui.rowPool do
    ui.rowPool[i]:Hide()
  end

  local items = RF.Profile.QuerySchema({
    pillar = ui.pillar,
    page = ui.page,
    search = ui.search,
    overridesOnly = ui.overridesOnly,
  })
  local pal = RF.Theme.GetPalette()
  local y = -8
  for i = 1, #items do
    local item = items[i]
    local row = acquireRow(ui.frame.contentChild, i)
    local prov = RF.Profile.GetProvenance(item.key)
    local curVal = RF.Profile.Get(item.key)
    local guildVal = RF.Profile.GetGuildDefault(item.key)

    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", ui.frame.contentChild, "TOPLEFT", 8, y)
    row:SetPoint("TOPRIGHT", ui.frame.contentChild, "TOPRIGHT", -8, y)
    RF.Theme.ApplyBackdrop(row, "panelElevated", prov == "updated" and "borderStrong" or "border")
    if prov == "updated" then
      row:SetBackdropBorderColor(pal.warning[1], pal.warning[2], pal.warning[3], 0.9)
    end

    RF.Theme.StyleFontString(row.label, 12, "headerText")
    row.label:SetText(item.label)
    RF.Theme.StyleFontString(row.desc, 10, "textMuted")
    row.desc:SetText(item.desc)

    RF.Theme.StyleFontString(row.prov, 10, "textMuted")
    if prov == "guild" then
      local defaultTag = (RF.Profile.IsGuildSupplied and RF.Profile.IsGuildSupplied(item.key)) and "Guild Default" or "Addon Default"
      row.prov:SetText("|cff94a3b8" .. defaultTag .. "|r")
      row.keepBtn:Hide()
      row.resetBtn:Hide()
    elseif prov == "override" then
      row.prov:SetText("|cff38bdf8Personal Override|r")
      row.keepBtn:Hide()
      row.resetBtn.label:SetText("Reset")
      row.resetBtn:SetScript("OnClick", function()
        RF.Profile.ResetToGuildDefault(item.key)
        Settings.Refresh()
      end)
      row.resetBtn:Show()
    else
      row.prov:SetText(string.format("|cfff59e0bDefault Updated:|r now %s", formatValue(guildVal)))
      row.keepBtn.label:SetText("Keep")
      row.keepBtn:SetScript("OnClick", function()
        RF.Profile.AcknowledgeGuildUpdate(item.key)
        Settings.Refresh()
      end)
      row.keepBtn:Show()
      row.resetBtn.label:SetText("Accept")
      row.resetBtn:SetScript("OnClick", function()
        RF.Profile.ResetToGuildDefault(item.key)
        Settings.Refresh()
      end)
      row.resetBtn:Show()
    end

    -- Control interaction by schema kind.
    if item.kind == "toggle" then
      row.actionBtn.label:SetText(curVal and "|cff34d399Enabled|r" or "|cff94a3b8Disabled|r")
      row.actionBtn:SetScript("OnClick", function()
        local nextVal = not RF.Profile.Get(item.key)
        if string.sub(item.key, 1, 8) == "modules." and string.sub(item.key, -8) == ".enabled" then
          local modName = string.match(item.key, "^modules%.([^%.]+)%.enabled$")
          if modName then
            RF.SetModuleEnabled(modName, nextVal)
          else
            RF.Profile.SetOverride(item.key, nextVal)
          end
        else
          RF.Profile.SetOverride(item.key, nextVal)
        end
        Settings.Refresh()
      end)
    elseif item.kind == "select" then
      local currentLabel = tostring(curVal)
      local nextOpt = item.options[1][1]
      for o = 1, #item.options do
        if item.options[o][1] == curVal then
          currentLabel = item.options[o][2]
          local nextIdx = (o % #item.options) + 1
          nextOpt = item.options[nextIdx][1]
          break
        end
      end
      row.actionBtn.label:SetText(currentLabel)
      row.actionBtn:SetScript("OnClick", function()
        RF.Profile.SetOverride(item.key, nextOpt)
        Settings.Refresh()
      end)
    elseif item.kind == "slider" then
      row.actionBtn.label:SetText(string.format("%s  (+/-)", tostring(curVal)))
      row.actionBtn:RegisterForClicks("LeftButtonUp", "RightButtonUp")
      row.actionBtn:SetScript("OnClick", function(_, button)
        local step = item.step or 1
        local v = tonumber(RF.Profile.Get(item.key)) or item.min or 0
        if button == "RightButton" then
          v = v - step
        else
          v = v + step
        end
        if item.max and v > item.max then v = item.min or 0 end
        if item.min and v < item.min then v = item.max or v end
        RF.Profile.SetOverride(item.key, v)
        Settings.Refresh()
      end)
    elseif item.kind == "lsm_font" or item.kind == "lsm_statusbar" then
      local mediaType = (item.kind == "lsm_font") and "font" or "statusbar"
      local list = RF.Theme.ListMedia(mediaType)
      row.actionBtn.label:SetText(tostring(curVal))
      row.actionBtn:SetScript("OnClick", function()
        if #list == 0 then return end
        local idx = 1
        for m = 1, #list do
          if list[m] == curVal then
            idx = (m % #list) + 1
            break
          end
        end
        RF.Profile.SetOverride(item.key, list[idx])
        Settings.Refresh()
      end)
    end

    row:Show()
    y = y - 64
  end

  if #items == 0 then
    if not ui.frame.emptyLabel then
      ui.frame.emptyLabel = ui.frame.contentChild:CreateFontString(nil, "OVERLAY")
      ui.frame.emptyLabel:SetPoint("TOPLEFT", 16, -16)
    end
    RF.Theme.StyleFontString(ui.frame.emptyLabel, 12, "textMuted")
    ui.frame.emptyLabel:SetText("No settings match the active filter.")
    ui.frame.emptyLabel:Show()
  elseif ui.frame.emptyLabel then
    ui.frame.emptyLabel:Hide()
  end

  ui.frame.contentChild:SetHeight(math.max(360, math.abs(y) + 20))
end

local function renderSidebar()
  if not ui.frame then
    return
  end
  for i = 1, #ui.navButtons do
    ui.navButtons[i]:Hide()
  end
  local idx = 0
  local y = -10
  for p = 1, #PILLARS do
    local pil = PILLARS[p]
    idx = idx + 1
    local hdr = ui.navButtons[idx]
    if not hdr then
      hdr = RF.Theme.CreateButton(ui.frame.sidebar, pil.id, 152, 24)
      ui.navButtons[idx] = hdr
    end
    hdr:ClearAllPoints()
    hdr:SetPoint("TOPLEFT", ui.frame.sidebar, "TOPLEFT", 8, y)
    hdr.label:SetText(pil.id)
    local isActivePillar = (ui.pillar == pil.id)
    RF.Theme.ApplyBackdrop(hdr, isActivePillar and "accentSoft" or "panelElevated", isActivePillar and "borderStrong" or "border")
    hdr:SetScript("OnClick", function()
      ui.pillar = pil.id
      ui.page = pil.pages[1]
      Settings.Refresh()
    end)
    hdr:Show()
    y = y - 28

    if isActivePillar then
      for pg = 1, #pil.pages do
        local pageName = pil.pages[pg]
        idx = idx + 1
        local sub = ui.navButtons[idx]
        if not sub then
          sub = RF.Theme.CreateButton(ui.frame.sidebar, pageName, 140, 22)
          ui.navButtons[idx] = sub
        end
        sub:ClearAllPoints()
        sub:SetPoint("TOPLEFT", ui.frame.sidebar, "TOPLEFT", 20, y)
        sub.label:SetText(pageName)
        local activePage = (ui.page == pageName)
        RF.Theme.ApplyBackdrop(sub, activePage and "panelSolid" or "panelBg", activePage and "borderStrong" or "border")
        sub:SetScript("OnClick", function()
          ui.page = pageName
          Settings.Refresh()
        end)
        sub:Show()
        y = y - 26
      end
    end
    y = y - 6
  end
end

local function ensureWindow()
  if ui.frame or not RF.IsWoW then
    return
  end
  local f = CreateFrame("Frame", "RoomFortySettingsFrame", UIParent, "BackdropTemplate")
  f:SetSize(760, 520)
  f:SetPoint("CENTER")
  f:SetFrameStrata("DIALOG")
  f:SetMovable(true)
  f:EnableMouse(true)
  f:RegisterForDrag("LeftButton")
  f:SetScript("OnDragStart", f.StartMoving)
  f:SetScript("OnDragStop", f.StopMovingOrSizing)
  f:Hide()
  if type(_G.UISpecialFrames) == "table" then
    table.insert(_G.UISpecialFrames, "RoomFortySettingsFrame")
  end
  ui.frame = f

  -- Persistent global header
  local title = f:CreateFontString(nil, "OVERLAY")
  title:SetPoint("TOPLEFT", 16, -12)
  RF.Theme.StyleFontString(title, 14, "headerText")
  title:SetText("Room Forty")
  f.title = title

  local verTag = f:CreateFontString(nil, "OVERLAY")
  verTag:SetPoint("LEFT", title, "RIGHT", 8, 0)
  RF.Theme.StyleFontString(verTag, 10, "textMuted")
  verTag:SetText("v" .. RF.VERSION)

  local closeBtn = RF.Theme.CreateButton(f, "X", 26, 24, function() f:Hide() end)
  closeBtn:SetPoint("TOPRIGHT", -10, -10)

  local syncBtn = RF.Theme.CreateButton(f, "Synced", 118, 24, function()
    local s = RF.GetDataSummary()
    if s.loaded then
      RF.Print(string.format(
        "Data.lua loaded · week %s · %d plans · hash %s · loot=%s",
        tostring(s.week or "?"), s.planCount, string.sub(tostring(s.bundleHash or ""), 1, 8), tostring(s.lootScope or "none")
      ))
    else
      RF.Print("RoomForty_Data not loaded yet. Run Room Forty Toolkit sync and /reload.")
    end
  end)
  syncBtn:SetPoint("RIGHT", closeBtn, "LEFT", -8, 0)
  f.syncBtn = syncBtn

  local testBtn = RF.Theme.CreateButton(f, "Live Test", 76, 24, function()
    RF.FireCallback("RUN_LIVE_TEST")
  end)
  testBtn:SetPoint("RIGHT", syncBtn, "LEFT", -6, 0)

  local unlockBtn = RF.Theme.CreateButton(f, "Unlock HUD", 86, 24, function()
    if RF.Mover then RF.Mover.Toggle() end
  end)
  unlockBtn:SetPoint("RIGHT", testBtn, "LEFT", -6, 0)

  local overridesBtn = RF.Theme.CreateButton(f, "Overrides (0)", 106, 24, function()
    ui.overridesOnly = not ui.overridesOnly
    Settings.Refresh()
  end)
  overridesBtn:SetPoint("RIGHT", unlockBtn, "LEFT", -6, 0)
  f.overridesBtn = overridesBtn

  local searchBox = CreateFrame("EditBox", nil, f, "BackdropTemplate")
  searchBox:SetSize(148, 24)
  searchBox:SetPoint("RIGHT", overridesBtn, "LEFT", -8, 0)
  searchBox:SetAutoFocus(false)
  searchBox:SetTextInsets(6, 6, 0, 0)
  searchBox:SetFont(RF.Theme.GetFont(), 11, "")
  searchBox:SetTextColor(1, 1, 1, 1)
  searchBox:SetScript("OnTextChanged", function(self)
    ui.search = self:GetText() or ""
    renderRows()
  end)
  searchBox:SetScript("OnEscapePressed", function(self)
    self:ClearFocus()
  end)
  f.searchBox = searchBox

  -- Left 4-pillar sidebar
  local sidebar = CreateFrame("Frame", nil, f, "BackdropTemplate")
  sidebar:SetPoint("TOPLEFT", 12, -46)
  sidebar:SetPoint("BOTTOMLEFT", 12, 12)
  sidebar:SetWidth(168)
  f.sidebar = sidebar

  -- Right scrollable content area
  local scroll = CreateFrame("ScrollFrame", "RoomFortySettingsScroll", f, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", sidebar, "TOPRIGHT", 10, 0)
  scroll:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -30, 12)
  local child = CreateFrame("Frame", nil, scroll)
  child:SetWidth(530)
  child:SetHeight(400)
  scroll:SetScrollChild(child)
  f.contentChild = child
end

function Settings.Refresh()
  if not ui.frame or not ui.frame:IsShown() then
    return
  end
  RF.Theme.ApplyBackdrop(ui.frame, "panelSolid", "borderStrong")
  RF.Theme.ApplyBackdrop(ui.frame.sidebar, "panelBg", "border")
  RF.Theme.ApplyBackdrop(ui.frame.searchBox, "panelElevated", "border")
  refreshSyncPill()
  refreshOverridesBtn()
  renderSidebar()
  renderRows()
end

function Settings.Open(pillar, page)
  if pillar then ui.pillar = pillar end
  if page then ui.page = page end
  ensureWindow()
  if ui.frame then
    ui.frame:Show()
    Settings.Refresh()
  end
end

function Settings.Toggle()
  ensureWindow()
  if not ui.frame then
    return
  end
  if ui.frame:IsShown() then
    ui.frame:Hide()
  else
    ui.frame:Show()
    Settings.Refresh()
  end
end

-- ---- Slash Command Router (`/rf`) ------------------------------------------

local function handleSlash(msg)
  local trimmed = RF.Trim(msg or "")
  local cmd, rest = string.match(trimmed, "^(%S+)%s*(.*)$")
  cmd = string.lower(cmd or "")

  if cmd == "" or cmd == "config" or cmd == "settings" then
    Settings.Toggle()
  elseif cmd == "unlock" then
    if RF.Mover then RF.Mover.Unlock() end
  elseif cmd == "lock" then
    if RF.Mover then RF.Mover.Lock() end
  elseif cmd == "test" then
    RF.FireCallback("RUN_LIVE_TEST", rest)
  elseif cmd == "ver" or cmd == "version" then
    if RF.ReadyCheck then RF.ReadyCheck.RunVersionCheck() end
  elseif cmd == "push" then
    local sub, arg = string.match(rest or "", "^(%S+)%s*(.*)$")
    if string.lower(sub or "") == "clear" then
      RF.FireCallback("CLEAR_LIVE_PUSH", RF.Trim(arg or ""))
    else
      RF.FireCallback("PUSH_LIVE_PLAN")
    end
  elseif cmd == "boss" then
    RF.FireCallback("SELECT_BOSS", RF.Trim(rest or ""))
  elseif cmd == "profile" then
    local sub, arg = string.match(rest or "", "^(%S+)%s*(.*)$")
    local lowSub = string.lower(sub or "")
    if lowSub == "" then
      RF.Print("Active profile: " .. RF.Profile.GetActiveProfileName() .. " (available: " .. table.concat(RF.Profile.ListProfiles(), ", ") .. ")")
    elseif lowSub == "spec" then
      local specId, name = RF.Profile.BindCurrentSpec(RF.Trim(arg or ""))
      if specId then
        RF.Print(string.format("Bound spec %d to profile '%s'.", specId, name))
      else
        RF.PrintError("Could not detect current specialization.")
      end
    else
      RF.Profile.SelectProfile(RF.Trim(rest or ""))
      RF.Print("Switched profile to: " .. RF.Profile.GetActiveProfileName())
    end
  elseif cmd == "paste" then
    RF.FireCallback("OPEN_PASTE_DIALOG")
  elseif cmd == "pull" then
    if RF.EncounterBus then RF.EncounterBus.RequestPull(tonumber(rest) or 10) end
  elseif cmd == "break" then
    if RF.EncounterBus then RF.EncounterBus.RequestBreak(tonumber(rest) or 5) end
  elseif cmd == "mute" then
    local cur = RF.Profile.Get("audio.enabled")
    RF.Profile.SetOverride("audio.enabled", not cur)
    RF.Print("Addon audio: " .. (not cur and "ON" or "MUTED"))
  elseif cmd == "status" then
    local s = RF.GetDataSummary()
    RF.Print(string.format(
      "v%s · Data=%s (%d plans, hash=%s) · Overrides=%d · CommsQueue=%d",
      RF.VERSION,
      s.loaded and "OK" or "missing",
      s.planCount,
      s.bundleHash and string.sub(tostring(s.bundleHash), 1, 8) or "none",
      RF.Profile.CountOverrides(),
      RF.Comms and RF.Comms.GetQueueLength() or 0
    ))
  else
    RF.Print("Commands: /rf (settings) · /rf unlock · /rf lock · /rf test · /rf ver · /rf status · /rf boss [id|next] · /rf profile [name|spec <name>] · /rf push [clear] · /rf paste · /rf pull [s] · /rf break [m] · /rf mute")
  end
end

if RF.IsWoW then
  _G.SLASH_ROOMFORTY1 = "/rf"
  _G.SLASH_ROOMFORTY2 = "/roomforty"
  _G.SlashCmdList.ROOMFORTY = handleSlash
  RF.RegisterCallback("SETTING_CHANGED", Settings, function()
    Settings.Refresh()
  end)
end

return Settings
