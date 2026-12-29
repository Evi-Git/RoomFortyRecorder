-- [RoomForty] `/tk` 4-Pillar Settings Window & Slash Command Router
-- (Wave 6.1c — Atmospheric Glass GQ-10 / GQ-11 widget kit).
--
-- Addresses QA findings:
--   * Q4  — Dynamic row heights + fixed 232px right control column (zero overlap).
--   * Q5  — Real RF.SliderWithInput (clamped, min/max, scroll wheel, Shift x10).
--   * Q11 — Honest uninstalled status cards on Timers/Loot with disabled controls.
--   * Q12 — Live Push & Paste action card (Paste Note, Push to Raid, Clear Overrides).
--   * Q13 — Header Profile Dropdown + Profiles & Ready Check management bar.
--   * Q14 — Plain-English raider copy throughout.
--   * Q16 — Search breadcrumbs ("Pillar > Page"), sidebar clipping, clean hover resets.
--   * Q19 — Full GQ-10 Atmospheric Glass shell (940x620, 44px gradient header,
--           204px sidebar with 2px cyan active stripe, 6px custom scrollbar).

local RF = _G.RoomForty
local Settings = {}
RF.Settings = Settings

local PILLARS = {
  { id = "Core", pages = { "Appearance & Media", "Audio & Muter", "Profiles & Ready Check" } },
  { id = "Reminders", pages = { "Combat Displays", "Static Raid Note", "Live Push & Paste" } },
  { id = "QoL", requiresModule = "QoL", pages = { "Raid Group Tools", "Consumables & Tooltips", "Combat Log", "Repair & Fight Tools" } },
  { id = "Timers", requiresModule = "Timers", pages = { "Module Status", "Bars and text" } },
  { id = "Loot", requiresModule = "Loot", pages = { "Module Status" } },
}

local ui = {
  frame = nil,
  pillar = "Core",
  page = "Appearance & Media",
  search = "",
  overridesOnly = false,
  rowPool = {},
  navButtons = {},
  liveTestRunning = false,
}

local function liveTestLabel()
  return ui.liveTestRunning and "Stop Test" or "Run 30s Audio Test"
end

local function formatValue(v, item)
  if item.kind == "multi" then
    return RF.Profile.ChoiceNames(v, item.options) or item.none
  end
  if type(v) == "boolean" then
    return v and "On" or "Off"
  end
  return tostring(v)
end

local function isModuleInstalled(modName)
  if not modName then
    return true
  end
  return RF.GetModule(modName) ~= nil
end

local function refreshSyncPill()
  if not ui.frame or not ui.frame.syncPill then
    return
  end
  local s = RF.GetDataSummary()
  local data = RF.GetData()
  if data and data.status == "serverUnsupported" then
    ui.frame.syncPill:SetStatus("Server update needed", "amber")
  elseif s.loaded then
    local upd = RF.Profile.CountGuildUpdated()
    if upd > 0 then
      ui.frame.syncPill:SetStatus(string.format("Synced · %d updated", upd), "amber")
    else
      local plural = (s.planCount == 1) and "plan" or "plans"
      ui.frame.syncPill:SetStatus(string.format("Synced · %d %s", s.planCount, plural), "green")
    end
  else
    ui.frame.syncPill:SetStatus("Not synced", "muted")
  end
end

local function refreshOverridesBtn()
  if not ui.frame or not ui.frame.overridesBtn then
    return
  end
  local n = RF.Profile.CountOverrides()
  ui.frame.overridesBtn:SetLabel(string.format("Overrides (%d)", n))
  ui.frame.overridesBtn:SetActiveState(ui.overridesOnly)
end

local function refreshProfileDropdown()
  if not ui.frame or not ui.frame.profileDropdown then
    return
  end
  local names = RF.Profile.ListProfiles()
  local opts = {}
  for i = 1, #names do
    opts[#opts + 1] = { names[i], names[i] }
  end
  ui.frame.profileDropdown:SetOptions(opts)
  ui.frame.profileDropdown:SetValue(RF.Profile.GetActiveProfileName(), true)
end

-- ---- Reusable Context Cards (Q11 / Q12 / Q13 / Search Banner) --------------

local function ensureContextCards(parent)
  if ui.frame.contextCards then
    return ui.frame.contextCards
  end
  local cards = {}

  -- 1. Filter banner (when Search or Overrides Only is active)
  local filterBanner = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  filterBanner:SetHeight(34)
  RF.Theme.ApplyBackdrop(filterBanner, "bgAccentBtn", "accentCyan")
  filterBanner.text = filterBanner:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  filterBanner.text:SetPoint("LEFT", 12, 0)
  RF.Theme.StyleFontString(filterBanner.text, 11.5, "textPrimary", "window")
  filterBanner.clearBtn = RF.Widgets.CreateButton(filterBanner, {
    label = "Clear Filter",
    width = 90,
    height = 22,
    fontSize = 11,
    variant = "secondary",
    onClick = function()
      ui.search = ""
      ui.overridesOnly = false
      if ui.frame and ui.frame.searchBox then
        ui.frame.searchBox:SetText("")
      end
      Settings.Refresh()
    end,
  })
  filterBanner.clearBtn:SetPoint("RIGHT", -8, 0)
  filterBanner:Hide()
  cards.filterBanner = filterBanner

  -- 2. Q11: Uninstalled module card (Timers / Loot)
  local modBanner = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  modBanner:SetHeight(64)
  RF.Theme.ApplyBackdrop(modBanner, "bgDisabled", "borderHairline")
  local modStripe = modBanner:CreateTexture(nil, "OVERLAY")
  modStripe:SetWidth(3)
  modStripe:SetPoint("TOPLEFT", 1, -1)
  modStripe:SetPoint("BOTTOMLEFT", 1, 1)
  local amb = RF.Theme.GetColor("statusAmber")
  modStripe:SetColorTexture(amb[1], amb[2], amb[3], 0.9)
  modBanner.title = modBanner:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  modBanner.title:SetPoint("TOPLEFT", 14, -12)
  RF.Theme.StyleFontString(modBanner.title, 12.5, "textPrimary", "window")
  modBanner.desc = modBanner:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  modBanner.desc:SetPoint("TOPLEFT", 14, -32)
  modBanner.desc:SetPoint("RIGHT", -14, 0)
  modBanner.desc:SetJustifyH("LEFT")
  RF.Theme.StyleFontString(modBanner.desc, 11.5, "textSecondary", "window")
  modBanner:Hide()
  cards.modBanner = modBanner

  -- 3. Q12: Live Push & Paste Actions Card
  local liveCard = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  liveCard:SetHeight(98)
  RF.Theme.ApplyBackdrop(liveCard, "bgCard", "borderHairline")
  liveCard.title = liveCard:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  liveCard.title:SetPoint("TOPLEFT", 14, -10)
  RF.Theme.StyleFontString(liveCard.title, 12.5, "textPrimary", "window")
  liveCard.title:SetText("Live Note Actions")

  liveCard.status = liveCard:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  liveCard.status:SetPoint("TOPLEFT", 14, -30)
  liveCard.status:SetPoint("RIGHT", -14, 0)
  liveCard.status:SetJustifyH("LEFT")
  RF.Theme.StyleFontString(liveCard.status, 11, "textSecondary", "window")

  liveCard.pasteBtn = RF.Widgets.CreateButton(liveCard, {
    label = "Paste Raid Note",
    width = 128,
    height = 26,
    variant = "secondary",
    tooltipTitle = "Paste Raid Note",
    tooltip = "Open the note paste window (/tk paste) to apply a raid note locally or share it with the raid.",
    onClick = function()
      RF.FireCallback("OPEN_PASTE_DIALOG")
    end,
  })
  liveCard.pasteBtn:SetPoint("BOTTOMLEFT", 14, 12)

  liveCard.pushBtn = RF.Widgets.CreateButton(liveCard, {
    label = "Push Plan to Raid",
    width = 136,
    height = 26,
    variant = "accent",
    tooltipTitle = "Push Plan to Raid",
    tooltip = "Sends your active boss plan to the raid immediately (/tk push). Raid Leader or Assistant required.",
    onClick = function()
      RF.FireCallback("PUSH_LIVE_PLAN")
      Settings.Refresh()
    end,
  })
  liveCard.pushBtn:SetPoint("LEFT", liveCard.pasteBtn, "RIGHT", 8, 0)

  liveCard.clearBtn = RF.Widgets.CreateButton(liveCard, {
    label = "Clear Push & Paste",
    width = 136,
    height = 26,
    variant = "secondary",
    tooltipTitle = "Clear Live Push & Pasted Notes",
    tooltip = "Removes live-pushed raid overrides and pasted notes, so only your synced guild plans are left (/tk push clear).",
    onClick = function()
      RF.FireCallback("CLEAR_LIVE_PUSH", "")
      Settings.Refresh()
    end,
  })
  liveCard.clearBtn:SetPoint("LEFT", liveCard.pushBtn, "RIGHT", 8, 0)

  liveCard.clearPasteBtn = RF.Widgets.CreateButton(liveCard, {
    label = "Clear Pasted Notes",
    width = 136,
    height = 26,
    variant = "secondary",
    tooltipTitle = "Clear Pasted Notes",
    tooltip = "Removes only the notes you pasted (/tk paste clear). Live pushes and synced guild plans stay.",
    onClick = function()
      RF.FireCallback("CLEAR_PASTED_NOTES")
      Settings.Refresh()
    end,
  })
  liveCard.clearPasteBtn:SetPoint("LEFT", liveCard.clearBtn, "RIGHT", 8, 0)
  liveCard:Hide()
  cards.liveCard = liveCard

  -- 4. Q13: Profile Management Card (on Profiles & Ready Check page)
  local profCard = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  profCard:SetHeight(98)
  RF.Theme.ApplyBackdrop(profCard, "bgCard", "borderHairline")
  profCard.title = profCard:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  profCard.title:SetPoint("TOPLEFT", 14, -10)
  RF.Theme.StyleFontString(profCard.title, 12.5, "textPrimary", "window")
  profCard.title:SetText("Profile Management")

  profCard.info = profCard:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  profCard.info:SetPoint("TOPLEFT", 14, -29)
  RF.Theme.StyleFontString(profCard.info, 11, "textSecondary", "window")

  local function disarmProfileConfirms()
    profCard._confirmReset = false
    profCard._confirmDelete = false
    if profCard.resetAllBtn then
      profCard.resetAllBtn:SetLabel("Reset Overrides")
    end
    if profCard.deleteBtn then
      profCard.deleteBtn:SetLabel("Delete Profile")
    end
  end
  profCard.DisarmConfirms = disarmProfileConfirms

  profCard.nameBox = RF.Widgets.CreateEditBox(profCard, {
    width = 152,
    height = 26,
    placeholder = "New profile name...",
  })
  profCard.nameBox:SetPoint("BOTTOMLEFT", 14, 12)

  profCard.createBtn = RF.Widgets.CreateButton(profCard, {
    label = "Create Copy",
    width = 92,
    height = 26,
    variant = "accent",
    tooltipTitle = "Create Profile Copy",
    tooltip = "Creates a new profile copied from your active profile and switches to it.",
    onClick = function()
      disarmProfileConfirms()
      local raw = profCard.nameBox:GetText() or ""
      local ok, res = RF.Profile.CreateProfile(raw, RF.Profile.GetActiveProfileName())
      if ok then
        profCard.nameBox:SetText("")
        profCard.nameBox:ClearFocus()
        RF.Print("Switched to profile: " .. tostring(res))
        Settings.Refresh()
      else
        RF.PrintError(res or "Could not create profile.")
      end
    end,
  })
  profCard.createBtn:SetPoint("LEFT", profCard.nameBox, "RIGHT", 6, 0)

  profCard.bindBtn = RF.Widgets.CreateButton(profCard, {
    label = "Bind to Spec",
    width = 94,
    height = 26,
    variant = "secondary",
    tooltipTitle = "Bind Current Spec",
    tooltip = "Links your current specialization to the active profile when Auto-Switch is enabled.",
    onClick = function()
      disarmProfileConfirms()
      local specId, pname = RF.Profile.BindCurrentSpec(RF.Profile.GetActiveProfileName())
      if specId then
        RF.Print(string.format("Bound current specialization to profile '%s'.", pname))
      else
        RF.PrintError("Could not detect current specialization.")
      end
      Settings.Refresh()
    end,
  })
  profCard.bindBtn:SetPoint("LEFT", profCard.createBtn, "RIGHT", 6, 0)

  -- C10: Two-step confirmation for destructive Reset Overrides.
  profCard.resetAllBtn = RF.Widgets.CreateButton(profCard, {
    label = "Reset Overrides",
    width = 118,
    height = 26,
    variant = "danger",
    tooltipTitle = "Reset All Overrides",
    tooltip = "Click twice to clear every personal override (including Preview gear settings) in the active profile.",
    onClick = function()
      if not profCard._confirmReset then
        disarmProfileConfirms()
        profCard._confirmReset = true
        profCard.resetAllBtn:SetLabel("Confirm Reset?")
        if type(_G.C_Timer) == "table" and type(_G.C_Timer.After) == "function" then
          _G.C_Timer.After(5, function()
            if profCard._confirmReset then
              profCard._confirmReset = false
              profCard.resetAllBtn:SetLabel("Reset Overrides")
            end
          end)
        end
        return
      end
      disarmProfileConfirms()
      RF.Profile.ResetActiveProfileOverrides()
      RF.Print("Reset all personal overrides in profile '" .. RF.Profile.GetActiveProfileName() .. "'.")
      Settings.Refresh()
    end,
  })
  profCard.resetAllBtn:SetPoint("LEFT", profCard.bindBtn, "RIGHT", 6, 0)

  -- C15: Two-step Delete Profile button (disabled when only 1 profile exists).
  profCard.deleteBtn = RF.Widgets.CreateButton(profCard, {
    label = "Delete Profile",
    width = 110,
    height = 26,
    variant = "danger",
    tooltipTitle = "Delete Active Profile",
    tooltip = "Click twice to delete the active profile and switch back to Default. Disabled when only one profile exists.",
    onClick = function()
      local curName = RF.Profile.GetActiveProfileName()
      if not profCard._confirmDelete then
        disarmProfileConfirms()
        profCard._confirmDelete = true
        profCard.deleteBtn:SetLabel("Confirm Delete?")
        if type(_G.C_Timer) == "table" and type(_G.C_Timer.After) == "function" then
          _G.C_Timer.After(5, function()
            if profCard._confirmDelete then
              profCard._confirmDelete = false
              profCard.deleteBtn:SetLabel("Delete Profile")
            end
          end)
        end
        return
      end
      disarmProfileConfirms()
      local ok, err = RF.Profile.DeleteProfile(curName)
      if ok then
        RF.Print("Deleted profile '" .. tostring(curName) .. "'.")
        Settings.Refresh()
      else
        RF.PrintError(err or "Could not delete profile.")
      end
    end,
  })
  profCard.deleteBtn:SetPoint("LEFT", profCard.resetAllBtn, "RIGHT", 6, 0)
  profCard:Hide()
  cards.profCard = profCard

  ui.frame.contextCards = cards
  ui.frame.rowPool = ui.rowPool
  return cards
end

-- ---- Setting Row Card Pool (Q4 zero-overlap + Q5 real widgets) -------------

local function acquireRow(parent, idx)
  local row = ui.rowPool[idx]
  if row then
    return row
  end

  row = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  row:SetHeight(62)
  RF.Theme.ApplyBackdrop(row, "bgCard", "borderHairline")

  local stripe = row:CreateTexture(nil, "OVERLAY")
  stripe:SetWidth(2)
  stripe:SetPoint("TOPLEFT", row, "TOPLEFT", 1, -1)
  stripe:SetPoint("BOTTOMLEFT", row, "BOTTOMLEFT", 1, 1)
  stripe:Hide()
  row.stripe = stripe

  -- Fixed 232px right control column (GQ-10 §2 -> guarantees zero text overlap)
  local ctrlCol = CreateFrame("Frame", nil, row)
  ctrlCol:SetWidth(232)
  ctrlCol:SetPoint("TOPRIGHT", row, "TOPRIGHT", -14, -6)
  ctrlCol:SetPoint("BOTTOMRIGHT", row, "BOTTOMRIGHT", -14, 6)
  row.ctrlCol = ctrlCol

  row.label = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.label:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -10)
  row.label:SetPoint("RIGHT", ctrlCol, "LEFT", -16, 0)
  row.label:SetJustifyH("LEFT")
  row.label:SetWordWrap(false)

  row.desc = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.desc:SetPoint("TOPLEFT", row.label, "BOTTOMLEFT", 0, -4)
  row.desc:SetPoint("RIGHT", ctrlCol, "LEFT", -16, 0)
  row.desc:SetJustifyH("LEFT")
  row.desc:SetWordWrap(true)
  if type(row.desc.SetMaxLines) == "function" then
    row.desc:SetMaxLines(2)
  end

  row.prov = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.prov:SetPoint("TOPLEFT", row.desc, "BOTTOMLEFT", 0, -5)
  row.prov:SetPoint("RIGHT", ctrlCol, "LEFT", -16, 0)
  row.prov:SetJustifyH("LEFT")
  row.prov:SetWordWrap(false)

  -- Embedded control widgets (only the active kind is shown per row)
  row.toggle = RF.Widgets.CreateToggleSwitch(ctrlCol, { showLabel = true })
  row.toggle:SetPoint("RIGHT", ctrlCol, "RIGHT", 0, 0)

  row.slider = RF.Widgets.CreateSliderWithInput(ctrlCol, { width = 228, showMinMax = true })
  row.slider:SetPoint("RIGHT", ctrlCol, "RIGHT", 0, 0)

  row.dropdown = RF.Widgets.CreateDropdown(ctrlCol, { width = 186, height = 26 })
  row.dropdown:SetPoint("RIGHT", ctrlCol, "RIGHT", 0, 0)

  row.textInput = RF.Widgets.CreateEditBox(ctrlCol, { width = 186, height = 26 })
  row.textInput:SetPoint("RIGHT", ctrlCol, "RIGHT", 0, 0)

  row.action = RF.Widgets.CreateButton(ctrlCol, { width = 186, height = 26, variant = "accent" })
  row.action:SetPoint("RIGHT", ctrlCol, "RIGHT", 0, 0)

  -- Provenance action buttons (top-right / bottom-right inside control column or inline left of toggle)
  row.resetBtn = RF.Widgets.CreateButton(ctrlCol, {
    label = "Reset",
    width = 52,
    height = 20,
    fontSize = 10.5,
    variant = "ghost",
  })
  row.resetBtn:SetPoint("BOTTOMRIGHT", ctrlCol, "BOTTOMRIGHT", 0, 0)

  row.keepBtn = RF.Widgets.CreateButton(ctrlCol, {
    label = "Keep",
    width = 48,
    height = 20,
    fontSize = 10.5,
    variant = "ghost",
  })
  row.keepBtn:SetPoint("RIGHT", row.resetBtn, "LEFT", -6, 0)

  row:EnableMouse(true)
  row:SetScript("OnEnter", function(self)
    if self._isLocked then
      RF.Theme.ApplyBackdrop(self, "bgDisabled", "borderHairline")
    elseif self._isUpdated then
      RF.Theme.ApplyBackdrop(self, "bgCardAmber", "statusAmber")
    else
      RF.Theme.ApplyBackdrop(self, "bgCardHover", "borderHairline")
    end
    if self._descTooltip and type(_G.GameTooltip) == "table" then
      _G.GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      _G.GameTooltip:AddLine(self._labelText or "", 0.945, 0.961, 0.976)
      _G.GameTooltip:AddLine(self._descTooltip, 0.580, 0.639, 0.722, true)
      _G.GameTooltip:Show()
    end
  end)
  row:SetScript("OnLeave", function(self)
    if self._isLocked then
      RF.Theme.ApplyBackdrop(self, "bgDisabled", "borderHairline")
    elseif self._isUpdated then
      RF.Theme.ApplyBackdrop(self, "bgCardAmber", "statusAmber")
    else
      RF.Theme.ApplyBackdrop(self, "bgCard", "borderHairline")
    end
    if type(_G.GameTooltip) == "table" then
      _G.GameTooltip:Hide()
    end
  end)

  ui.rowPool[idx] = row
  return row
end

local function renderRows()
  if not ui.frame or not ui.frame.scrollWrap then
    return
  end
  local child = ui.frame.scrollWrap.child
  local cards = ensureContextCards(child)

  for i = 1, #ui.rowPool do
    ui.rowPool[i]:Hide()
  end
  cards.filterBanner:Hide()
  cards.modBanner:Hide()
  cards.liveCard:Hide()
  cards.profCard:Hide()

  local isFiltered = (RF.Trim(ui.search) ~= "") or ui.overridesOnly
  local items = RF.Profile.QuerySchema({
    pillar = ui.pillar,
    page = ui.page,
    search = ui.search,
    overridesOnly = ui.overridesOnly,
  })

  local pal = RF.Theme.GetPalette()
  local y = -10

  -- Contextual top cards
  if isFiltered then
    local fb = cards.filterBanner
    fb:ClearAllPoints()
    fb:SetPoint("TOPLEFT", child, "TOPLEFT", 10, y)
    fb:SetPoint("TOPRIGHT", child, "TOPRIGHT", -10, y)
    local modeDesc = ui.overridesOnly and "Overrides Only" or ("Search: \"" .. RF.Trim(ui.search) .. "\"")
    fb.text:SetText(string.format("%s — %d matching setting%s across all pages", modeDesc, #items, #items == 1 and "" or "s"))
    fb:Show()
    y = y - 44
  else
    -- Q11: Uninstalled module notice on Timers / Loot
    local activePillarDef = nil
    for p = 1, #PILLARS do
      if PILLARS[p].id == ui.pillar then
        activePillarDef = PILLARS[p]
        break
      end
    end
    if activePillarDef and activePillarDef.requiresModule and not isModuleInstalled(activePillarDef.requiresModule) then
      local mb = cards.modBanner
      mb:ClearAllPoints()
      mb:SetPoint("TOPLEFT", child, "TOPLEFT", 10, y)
      mb:SetPoint("TOPRIGHT", child, "TOPRIGHT", -10, y)
      mb.title:SetText("RoomForty " .. activePillarDef.id .. " — Not Installed Yet")
      mb.desc:SetText("Not installed yet — arrives with a later Toolkit update. These controls will unlock automatically once the module is installed.")
      mb:Show()
      y = y - 74
    elseif ui.pillar == "Reminders" and ui.page == "Live Push & Paste" then
      local lc = cards.liveCard
      lc:ClearAllPoints()
      lc:SetPoint("TOPLEFT", child, "TOPLEFT", 10, y)
      lc:SetPoint("TOPRIGHT", child, "TOPRIGHT", -10, y)
      local remMod = RF.GetModule("Reminders")
      local statusLine = "No active boss plan loaded yet."
      if remMod and remMod.LivePush and type(remMod.LivePush.GetStatusSummary) == "function" then
        statusLine = remMod.LivePush.GetStatusSummary()
      end
      lc.status:SetText(statusLine)
      lc.pushBtn:SetEnabledState(RF.IsOfficer())
      lc:Show()
      y = y - 108
    elseif ui.pillar == "Core" and ui.page == "Profiles & Ready Check" then
      local pc = cards.profCard
      pc:ClearAllPoints()
      pc:SetPoint("TOPLEFT", child, "TOPLEFT", 10, y)
      pc:SetPoint("TOPRIGHT", child, "TOPRIGHT", -10, y)
      pc.info:SetText(string.format(
        "Active Profile: |cff38bdf8%s|r  ·  %d personal override%s",
        RF.Profile.GetActiveProfileName(),
        RF.Profile.CountOverrides(),
        RF.Profile.CountOverrides() == 1 and "" or "s"
      ))
      if pc.DisarmConfirms then
        pc.DisarmConfirms()
      end
      if pc.deleteBtn then
        pc.deleteBtn:SetEnabledState(#RF.Profile.ListProfiles() > 1)
      end
      pc:Show()
      y = y - 108
    end
  end

  for i = 1, #items do
    local item = items[i]
    local row = acquireRow(child, i)
    local prov = RF.Profile.GetProvenance(item.key)
    local curVal = RF.Profile.Get(item.key)
    local guildVal = RF.Profile.GetGuildDefault(item.key)
    local locked = (item.requiresModule ~= nil) and not isModuleInstalled(item.requiresModule)

    row._isLocked = locked
    row._isUpdated = (prov == "updated")
    row._labelText = item.label
    row._descTooltip = item.desc

    row:ClearAllPoints()
    row:SetPoint("TOPLEFT", child, "TOPLEFT", 10, y)
    row:SetPoint("TOPRIGHT", child, "TOPRIGHT", -10, y)

    if locked then
      RF.Theme.ApplyBackdrop(row, "bgDisabled", "borderHairline")
      row.stripe:Hide()
    elseif prov == "updated" then
      RF.Theme.ApplyBackdrop(row, "bgCardAmber", "statusAmber")
      row.stripe:SetColorTexture(pal.statusAmber[1], pal.statusAmber[2], pal.statusAmber[3], 1)
      row.stripe:Show()
    elseif prov == "override" then
      RF.Theme.ApplyBackdrop(row, "bgCard", "borderHairline")
      row.stripe:SetColorTexture(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
      row.stripe:Show()
    else
      RF.Theme.ApplyBackdrop(row, "bgCard", "borderHairline")
      row.stripe:Hide()
    end

    RF.Theme.StyleFontString(row.label, 12.5, locked and "textMuted" or "textPrimary", "window")
    row.label:SetText(item.label)

    RF.Theme.StyleFontString(row.desc, 11.5, locked and "textMuted" or "textSecondary", "window")
    row.desc:SetText(item.desc)

    -- Provenance tag + Q16 breadcrumb when searching / filtering
    RF.Theme.StyleFontString(row.prov, 10.5, "textMuted", "window")
    local crumb = isFiltered and string.format("  |cff64748b·  %s > %s|r", item.pillar, item.page) or ""
    local hasProvActions = false

    if item.kind == "button" and not locked then
      row.prov:SetText(crumb)
      row.keepBtn:Hide()
      row.resetBtn:Hide()
    elseif locked then
      row.prov:SetText("|cff64748bModule not installed|r" .. crumb)
      row.keepBtn:Hide()
      row.resetBtn:Hide()
    elseif prov == "guild" then
      local defaultTag = (RF.Profile.IsGuildSupplied and RF.Profile.IsGuildSupplied(item.key)) and "Guild Default" or "Addon Default"
      row.prov:SetText("|cff64748b" .. defaultTag .. "|r" .. crumb)
      row.keepBtn:Hide()
      row.resetBtn:Hide()
    elseif prov == "override" then
      row.prov:SetText("|cff38bdf8Personal Override|r" .. crumb)
      row.keepBtn:Hide()
      row.resetBtn:SetLabel("Reset")
      row.resetBtn:SetScript("OnClick", function()
        RF.Profile.ResetToGuildDefault(item.key)
        Settings.Refresh()
      end)
      row.resetBtn:Show()
      hasProvActions = true
    else
      row.prov:SetText(string.format("|cfffbbf24Guild Updated:|r now %s%s", formatValue(guildVal, item), crumb))
      row.keepBtn:SetLabel("Keep")
      row.keepBtn:SetScript("OnClick", function()
        RF.Profile.AcknowledgeGuildUpdate(item.key)
        Settings.Refresh()
      end)
      row.keepBtn:Show()
      row.resetBtn:SetLabel("Accept")
      row.resetBtn:SetScript("OnClick", function()
        RF.Profile.ResetToGuildDefault(item.key)
        Settings.Refresh()
      end)
      row.resetBtn:Show()
      hasProvActions = true
    end

    -- Control positioning: lift slightly when provenance buttons sit underneath
    local ctrlY = (hasProvActions or item.kind == "multi") and 10 or 0
    row.toggle:Hide()
    row.slider:Hide()
    row.dropdown:Hide()
    row.textInput:Hide()
    row.action:Hide()

    -- Saves without drawing the page again, which would end a drag or close a menu.
    local function saveInPlace(val)
      ui.suppressFullRefresh = true
      RF.Profile.SetOverride(item.key, val)
      ui.suppressFullRefresh = false
      refreshSyncPill()
      refreshOverridesBtn()
      local nextProv = RF.Profile.GetProvenance(item.key)
      if nextProv == "override" then
        row.prov:SetText("|cff38bdf8Personal Override|r" .. crumb)
        row.stripe:SetColorTexture(pal.accentCyan[1], pal.accentCyan[2], pal.accentCyan[3], 1)
        row.stripe:Show()
        row.resetBtn:SetLabel("Reset")
        row.resetBtn:SetScript("OnClick", function()
          RF.Profile.ResetToGuildDefault(item.key)
          Settings.Refresh()
        end)
        row.resetBtn:Show()
        row.keepBtn:Hide()
      elseif nextProv == "guild" then
        local dTag = (RF.Profile.IsGuildSupplied and RF.Profile.IsGuildSupplied(item.key)) and "Guild Default" or "Addon Default"
        row.prov:SetText("|cff64748b" .. dTag .. "|r" .. crumb)
        row.stripe:Hide()
        row.resetBtn:Hide()
        row.keepBtn:Hide()
      end
    end

    if item.kind == "button" then
      row.action:SetLabel(item.button)
      row.action:SetEnabledState(not locked)
      row.action:SetScript("OnClick", function()
        ui.frame:Hide() -- two windows on top of each other are hard to read
        RF.FireCallback(item.event)
      end)
      row.action:Show()
    elseif item.kind == "toggle" then
      row.toggle:ClearAllPoints()
      row.toggle:SetPoint("RIGHT", row.ctrlCol, "RIGHT", 0, ctrlY)
      row.toggle:SetEnabledState(not locked)
      row.toggle:SetValue(curVal == true, true)
      row.toggle:SetOnChange(function(nextVal)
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
      row.toggle:Show()
    elseif item.kind == "slider" then
      row.slider:ClearAllPoints()
      row.slider:SetPoint("RIGHT", row.ctrlCol, "RIGHT", 0, ctrlY)
      row.slider:Configure({
        min = item.min or 0,
        max = item.max or 100,
        step = item.step or 1,
        value = curVal,
        disabled = locked,
        onChange = saveInPlace,
      })
      row.slider:Show()
    elseif item.kind == "select" or item.kind == "lsm_font" or item.kind == "lsm_statusbar" or item.kind == "lsm_sound" then
      local optsList
      if item.kind == "select" then
        optsList = item.options or {}
      elseif item.kind == "lsm_sound" then
        optsList = RF.Theme.SoundOptions()
        if item.none then
          table.insert(optsList, 1, { "None", "None" })
        end
      else
        local mediaType = (item.kind == "lsm_font") and "font" or "statusbar"
        local rawList = RF.Theme.ListMedia(mediaType)
        optsList = {}
        for m = 1, #rawList do
          -- Each font's name is written in it.
          optsList[#optsList + 1] = { rawList[m], rawList[m], mediaType == "font" and RF.Theme.GetFont(rawList[m]) or nil }
        end
      end
      row.dropdown:ClearAllPoints()
      row.dropdown:SetPoint("RIGHT", row.ctrlCol, "RIGHT", 0, ctrlY)
      row.dropdown:SetMulti(false)
      row.dropdown:SetMenuWidth(item.kind == "lsm_sound" and 300 or nil)
      row.dropdown:SetOptions(optsList)
      row.dropdown:SetValue(item.kind == "lsm_sound" and RF.Sounds and RF.Sounds.Listed(curVal) or curVal, true)
      row.dropdown:SetEnabledState(not locked)
      row.dropdown:SetOnChange(function(nextVal)
        RF.Profile.SetOverride(item.key, nextVal)
        if item.kind == "lsm_sound" and RF.Audio then
          local snd, isKit = RF.Theme.FetchSound(nextVal)
          if snd then
            RF.Audio.PlayFile(snd, nil, isKit)
          end
        end
        Settings.Refresh()
      end)
      row.dropdown:Show()
    elseif item.kind == "multi" then
      row.dropdown:ClearAllPoints()
      row.dropdown:SetPoint("RIGHT", row.ctrlCol, "RIGHT", 0, ctrlY)
      row.dropdown:SetMulti(true, item.none)
      row.dropdown:SetMenuWidth(nil)
      row.dropdown:SetOptions(item.options)
      row.dropdown:SetValue(curVal, true)
      row.dropdown:SetEnabledState(not locked)
      row.dropdown:SetOnChange(saveInPlace)
      row.dropdown:Show()
    elseif item.kind == "text" then
      row.textInput:ClearAllPoints()
      row.textInput:SetPoint("RIGHT", row.ctrlCol, "RIGHT", 0, ctrlY)
      if row.textInput.placeholder then
        row.textInput.placeholder:SetText(item.placeholder or "")
      end
      local curStr = tostring(curVal or "")
      row.textInput._suppressCommit = true
      row.textInput:SetText(curStr)
      if locked and type(row.textInput.ClearFocus) == "function" then
        row.textInput:ClearFocus()
      end
      row.textInput._suppressCommit = false
      if type(row.textInput.EnableMouse) == "function" then
        row.textInput:EnableMouse(not locked)
      end
      if type(row.textInput.SetEnabled) == "function" then
        row.textInput:SetEnabled(not locked)
      end
      if type(row.textInput.SetAlpha) == "function" then
        row.textInput:SetAlpha(locked and 0.45 or 1.0)
      end
      local function commitText(self)
        if self._suppressCommit or locked then
          return
        end
        local nextText = RF.Trim(self:GetText() or "")
        if nextText ~= curStr then
          curStr = nextText
          RF.Profile.SetOverride(item.key, nextText)
          Settings.Refresh()
        end
      end
      row.textInput:SetScript("OnEnterPressed", function(self)
        commitText(self)
        self:ClearFocus()
      end)
      row.textInput:SetScript("OnEscapePressed", function(self)
        self._suppressCommit = true
        self:SetText(curStr)
        self:ClearFocus()
        self._suppressCommit = false
      end)
      row.textInput:SetScript("OnEditFocusLost", function(self)
        local p = RF.Theme.GetPalette()
        self:SetBackdropBorderColor(p.borderHairline[1], p.borderHairline[2], p.borderHairline[3], p.borderHairline[4])
        commitText(self)
      end)
      row.textInput:Show()
    end

    -- Q4: Show row first so FontString wrapped height resolves, then size dynamically
    row:Show()
    local labelH = (type(row.label.GetStringHeight) == "function" and row.label:GetStringHeight()) or 15
    local descH = (type(row.desc.GetStringHeight) == "function" and row.desc:GetStringHeight()) or 16
    local provH = (type(row.prov.GetStringHeight) == "function" and row.prov:GetStringHeight()) or 12
    local minH = (item.kind == "slider" or item.kind == "multi" or hasProvActions) and 74 or 62
    local rowH = math.max(minH, math.ceil(10 + labelH + 4 + math.min(descH, 32) + 5 + provH + 10))
    row:SetHeight(rowH)

    y = y - (rowH + 8)
  end

  if #items == 0 then
    if not ui.frame.emptyLabel then
      ui.frame.emptyLabel = child:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      ui.frame.emptyLabel:SetPoint("TOPLEFT", 16, -64)
    end
    RF.Theme.StyleFontString(ui.frame.emptyLabel, 12, "textMuted", "window")
    ui.frame.emptyLabel:SetText("No settings match the active filter.")
    ui.frame.emptyLabel:Show()
  elseif ui.frame.emptyLabel then
    ui.frame.emptyLabel:Hide()
  end

  child:SetHeight(math.max(420, math.abs(y) + 16))
  ui.frame.scrollWrap.UpdateScrollRange()
end

-- ---- Left 4-Pillar Sidebar (204px, 2px cyan active stripe, zero overflow) --

local function acquireNavButton(parent, idx, isSub)
  local btn = ui.navButtons[idx]
  if btn then
    return btn
  end
  btn = CreateFrame("Button", nil, parent)
  btn.bg = btn:CreateTexture(nil, "BACKGROUND")
  btn.bg:SetAllPoints(btn)
  btn.stripe = btn:CreateTexture(nil, "OVERLAY")
  btn.stripe:SetWidth(2)
  btn.stripe:SetPoint("TOPLEFT", btn, "TOPLEFT", 0, -2)
  btn.stripe:SetPoint("BOTTOMLEFT", btn, "BOTTOMLEFT", 0, 2)
  local cy = RF.Theme.GetColor("accentCyan")
  btn.stripe:SetColorTexture(cy[1], cy[2], cy[3], 1)
  btn.stripe:Hide()

  btn.label = btn:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  btn.label:SetJustifyH("LEFT")
  btn.label:SetWordWrap(false)
  RF.Theme.StyleFontString(btn.label, isSub and 11.5 or 12.5, "textSecondary", "window")

  btn:SetScript("OnEnter", function(self)
    if not self._isActive then
      local pal = RF.Theme.GetPalette()
      self.bg:SetColorTexture(pal.bgCardHover[1], pal.bgCardHover[2], pal.bgCardHover[3], 0.9)
      RF.Theme.StyleFontString(self.label, self._fontSize, "textPrimary", "window")
    end
  end)
  btn:SetScript("OnLeave", function(self)
    local pal = RF.Theme.GetPalette()
    if self._isActive then
      self.bg:SetColorTexture(pal.bgAccentBtn[1], pal.bgAccentBtn[2], pal.bgAccentBtn[3], 0.55)
    else
      self.bg:SetColorTexture(0, 0, 0, 0)
      RF.Theme.StyleFontString(self.label, self._fontSize, self._idleColor or "textSecondary", "window")
    end
  end)

  ui.navButtons[idx] = btn
  return btn
end

local function renderSidebar()
  if not ui.frame or not ui.frame.sidebar then
    return
  end
  for i = 1, #ui.navButtons do
    ui.navButtons[i]:Hide()
  end

  local pal = RF.Theme.GetPalette()
  local sidebar = ui.frame.sidebar
  local idx = 0
  local y = -10

  for p = 1, #PILLARS do
    local pil = PILLARS[p]
    idx = idx + 1
    local hdr = acquireNavButton(sidebar, idx, false)
    local isActivePillar = (ui.pillar == pil.id)
    local uninstalled = pil.requiresModule and not isModuleInstalled(pil.requiresModule)

    hdr:ClearAllPoints()
    hdr:SetSize(188, 32)
    hdr:SetPoint("TOPLEFT", sidebar, "TOPLEFT", 8, y)
    hdr.label:ClearAllPoints()
    hdr.label:SetPoint("LEFT", hdr, "LEFT", 12, 0)
    hdr.label:SetPoint("RIGHT", hdr, "RIGHT", -8, 0)
    hdr._fontSize = 12.5
    hdr._isActive = isActivePillar and (#pil.pages <= 1)
    hdr._idleColor = uninstalled and "textMuted" or "textSecondary"

    local suffix = uninstalled and "  |cff64748b(Soon)|r" or ""
    hdr.label:SetText(pil.id .. suffix)
    if isActivePillar then
      RF.Theme.StyleFontString(hdr.label, 12.5, "textPrimary", "window")
      hdr.bg:SetColorTexture(pal.bgAccentBtn[1], pal.bgAccentBtn[2], pal.bgAccentBtn[3], hdr._isActive and 0.55 or 0.25)
      if hdr._isActive then hdr.stripe:Show() else hdr.stripe:Hide() end
    else
      RF.Theme.StyleFontString(hdr.label, 12.5, hdr._idleColor, "window")
      hdr.bg:SetColorTexture(0, 0, 0, 0)
      hdr.stripe:Hide()
    end

    hdr:SetScript("OnClick", function()
      ui.pillar = pil.id
      ui.page = pil.pages[1]
      ui.search = ""
      ui.overridesOnly = false
      if ui.frame and ui.frame.searchBox then
        ui.frame.searchBox:SetText("")
      end
      Settings.Refresh()
      if ui.frame.scrollWrap then
        ui.frame.scrollWrap.ScrollToTop()
      end
    end)
    hdr:Show()
    y = y - 34

    if isActivePillar then
      for pg = 1, #pil.pages do
        local pageName = pil.pages[pg]
        idx = idx + 1
        local sub = acquireNavButton(sidebar, idx, true)
        local activePage = (ui.page == pageName)
        sub:ClearAllPoints()
        sub:SetSize(188, 28)
        sub:SetPoint("TOPLEFT", sidebar, "TOPLEFT", 8, y)
        sub.label:ClearAllPoints()
        sub.label:SetPoint("LEFT", sub, "LEFT", 22, 0)
        sub.label:SetPoint("RIGHT", sub, "RIGHT", -8, 0)
        sub._fontSize = 11.5
        sub._isActive = activePage
        sub._idleColor = "textSecondary"
        sub.label:SetText(pageName)

        if activePage then
          RF.Theme.StyleFontString(sub.label, 11.5, "textPrimary", "window")
          sub.bg:SetColorTexture(pal.bgAccentBtn[1], pal.bgAccentBtn[2], pal.bgAccentBtn[3], 0.55)
          sub.stripe:Show()
        else
          RF.Theme.StyleFontString(sub.label, 11.5, "textSecondary", "window")
          sub.bg:SetColorTexture(0, 0, 0, 0)
          sub.stripe:Hide()
        end

        sub:SetScript("OnClick", function()
          ui.page = pageName
          ui.search = ""
          ui.overridesOnly = false
          if ui.frame and ui.frame.searchBox then
            ui.frame.searchBox:SetText("")
          end
          Settings.Refresh()
          if ui.frame.scrollWrap then
            ui.frame.scrollWrap.ScrollToTop()
          end
        end)
        sub:Show()
        y = y - 30
      end
    end
    y = y - 6
  end
end

-- ---- Window Construction (940x620 GQ-10 Shell) -----------------------------

local function ensureWindow()
  if ui.frame or not RF.IsWoW then
    return
  end
  local f = RF.Widgets.CreateWindowShell({
    name = "RoomFortySettingsFrame",
    width = 940,
    height = 620,
    headerHeight = 44,
    title = "Toolkit",
    subtitle = "by Room Forty · v" .. RF.VERSION,
  })
  ui.frame = f

  -- Header controls (anchored right-to-left from Close button)
  local syncPill = RF.Widgets.CreateSyncStatusPill(f.header, {
    minWidth = 110,
    maxWidth = 175,
    tooltipTitle = "Toolkit Sync Status",
    tooltip = "Click to print detailed sync status in chat.",
    onClick = function()
      local s = RF.GetDataSummary()
      local data = RF.GetData()
      if data and data.status == "serverUnsupported" then
        RF.Print("Guild server needs an update — tell an officer to update the guild server.")
      elseif s.loaded then
        RF.Print(string.format(
          "Synced · week %s · %d plan(s) · hash %s",
          tostring(s.week or "?"), s.planCount, string.sub(tostring(s.bundleHash or ""), 1, 8)
        ))
      else
        RF.Print("Not synced yet. Run the Toolkit app and type /reload in game.")
      end
    end,
  })
  syncPill:SetPoint("RIGHT", f.closeBtn, "LEFT", -8, 0)
  f.syncPill = syncPill

  local previewBtn = RF.Widgets.CreateButton(f.header, {
    label = "Preview Mode",
    width = 104,
    height = 26,
    variant = "accent",
    tooltipTitle = "Preview & Position HUD",
    tooltip = "Hides Settings and shows all 5 HUD anchors looping with live sample alerts and inline gear panels.",
    onClick = function()
      if RF.Preview and type(RF.Preview.Enter) == "function" then
        -- Preview refuses in combat: then Settings stays.
        if RF.Preview.Enter() then f:Hide() end
      elseif RF.Mover then
        f:Hide()
        RF.Mover.Unlock()
      end
    end,
  })
  previewBtn:SetPoint("RIGHT", syncPill, "LEFT", -8, 0)
  f.previewBtn = previewBtn

  local overridesBtn = RF.Widgets.CreateButton(f.header, {
    label = "Overrides (0)",
    width = 104,
    height = 26,
    variant = "secondary",
    tooltipTitle = "Filter Personal Overrides",
    tooltip = "Show only settings you have customized away from the guild default.",
    onClick = function()
      ui.overridesOnly = not ui.overridesOnly
      Settings.Refresh()
    end,
  })
  overridesBtn:SetPoint("RIGHT", previewBtn, "LEFT", -8, 0)
  f.overridesBtn = overridesBtn

  local searchBox = RF.Widgets.CreateEditBox(f.header, {
    width = 172,
    height = 26,
    placeholder = "Search settings...",
    showClear = true,
    onTextChanged = function(txt)
      ui.search = txt or ""
      renderRows()
    end,
  })
  searchBox:SetPoint("RIGHT", overridesBtn, "LEFT", -8, 0)
  f.searchBox = searchBox

  -- Q13: Profile Selector Dropdown in header
  local profileDropdown = RF.Widgets.CreateDropdown(f.header, {
    width = 132,
    height = 26,
    placeholder = "Default",
    onChange = function(name)
      RF.Profile.SelectProfile(name)
      Settings.Refresh()
    end,
  })
  profileDropdown:SetPoint("RIGHT", searchBox, "LEFT", -8, 0)
  f.profileDropdown = profileDropdown

  local profLbl = f.header:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  profLbl:SetPoint("RIGHT", profileDropdown, "LEFT", -6, 0)
  RF.Theme.StyleFontString(profLbl, 10.5, "textMuted", "window")
  profLbl:SetText("Profile:")

  -- Left 204px Sidebar
  local sidebar = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  sidebar:SetWidth(204)
  sidebar:SetPoint("TOPLEFT", f.body, "TOPLEFT", 0, 0)
  sidebar:SetPoint("BOTTOMLEFT", f.body, "BOTTOMLEFT", 0, 0)
  RF.Theme.ApplyBackdrop(sidebar, "bgSidebar", "borderHairline")
  f.sidebar = sidebar

  -- Sidebar bottom quick-tools strip
  local toolDiv = sidebar:CreateTexture(nil, "BORDER")
  toolDiv:SetHeight(1)
  toolDiv:SetPoint("BOTTOMLEFT", sidebar, "BOTTOMLEFT", 8, 96)
  toolDiv:SetPoint("BOTTOMRIGHT", sidebar, "BOTTOMRIGHT", -8, 96)
  local divCol = RF.Theme.GetColor("borderHairline")
  toolDiv:SetColorTexture(divCol[1], divCol[2], divCol[3], 0.45)

  local verBtn = RF.Widgets.CreateButton(sidebar, {
    label = "Version Check",
    width = 188,
    height = 26,
    variant = "secondary",
    tooltipTitle = "Raid Version Matrix (/tk ver)",
    tooltip = "See who in your group has the addon, which version, the plans and loot, and their other raid addons.",
    onClick = function()
      if RF.ReadyCheck then
        RF.ReadyCheck.RunVersionCheck()
      end
    end,
  })
  verBtn:SetPoint("BOTTOMLEFT", sidebar, "BOTTOMLEFT", 8, 64)

  local unlockBtn = RF.Widgets.CreateButton(sidebar, {
    label = "Unlock Mover",
    width = 188,
    height = 26,
    variant = "secondary",
    tooltipTitle = "HUD Mover (/tk unlock)",
    tooltip = "Open the pixel-nudge Mover Inspector for all registered HUD anchors.",
    onClick = function()
      if RF.Mover then
        RF.Mover.Toggle()
      end
    end,
  })
  unlockBtn:SetPoint("BOTTOMLEFT", sidebar, "BOTTOMLEFT", 8, 34)

  local testBtn = RF.Widgets.CreateButton(sidebar, {
    label = liveTestLabel(),
    width = 188,
    height = 24,
    fontSize = 11,
    variant = "ghost",
    tooltipTitle = "Live Test (/tk test)",
    tooltip = "Runs a 30-second live reminder & voice test. Click again or press Esc to stop it.",
    onClick = function()
      RF.FireCallback("RUN_LIVE_TEST")
    end,
  })
  testBtn:SetPoint("BOTTOMLEFT", sidebar, "BOTTOMLEFT", 8, 6)
  f.testBtn = testBtn

  -- Right Content Well + Slim Custom Scrollbar
  local well = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  well:SetPoint("TOPLEFT", sidebar, "TOPRIGHT", 0, 0)
  well:SetPoint("BOTTOMRIGHT", f.body, "BOTTOMRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(well, "bgWell", "borderHairline")
  f.well = well

  f.scrollWrap = RF.Widgets.CreateScrollContainer(well, {
    top = 2,
    bottom = 2,
    left = 2,
    right = 2,
    childWidth = 700,
  })
end

function Settings.Refresh()
  if ui.suppressFullRefresh or not ui.frame or not ui.frame:IsShown() then
    return
  end
  refreshSyncPill()
  refreshOverridesBtn()
  refreshProfileDropdown()
  renderSidebar()
  renderRows()
end

function Settings.Open(pillar, page)
  if pillar then ui.pillar = pillar end
  if page then ui.page = page end
  ensureWindow()
  if ui.frame then
    ui.frame:GoHome()
    ui.frame:Show()
    Settings.Refresh()
  end
end

function Settings.Toggle()
  ensureWindow()
  if not ui.frame then
    return
  end
  local moved = ui.frame:GoHome()
  if ui.frame:IsShown() and not moved then
    ui.frame:Hide()
  else
    ui.frame:Show() -- moved away, it comes back instead of closing
    Settings.Refresh()
  end
end

-- ---- Slash Command Router (`/tk`) ------------------------------------------

local function handleSlash(msg)
  local trimmed = RF.Trim(msg or "")
  local cmd, rest = string.match(trimmed, "^(%S+)%s*(.*)$")
  cmd = string.lower(cmd or "")

  if cmd == "" or cmd == "config" or cmd == "settings" then
    Settings.Toggle()
  elseif cmd == "preview" then
    if RF.Preview then
      if RF.IsCancelWord(rest) then
        RF.Preview.Exit(false)
      else
        RF.Preview.Toggle()
      end
    end
  elseif cmd == "unlock" then
    if RF.Mover then RF.Mover.Unlock() end
  elseif cmd == "lock" then
    if RF.Preview and RF.Preview.IsActive() then RF.Preview.Exit() end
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
    if string.lower(RF.Trim(rest or "")) == "clear" then
      RF.FireCallback("CLEAR_PASTED_NOTES")
    else
      RF.FireCallback("OPEN_PASTE_DIALOG")
    end
  elseif cmd == "personal" then
    RF.FireCallback("PERSONAL_CMD", RF.Trim(rest or ""))
  elseif cmd == "timeline" then
    RF.FireCallback("OPEN_TIMELINE", RF.Trim(rest or ""))
  elseif cmd == "timers" then
    if RF.GetModule("Timers") then
      RF.FireCallback("TIMERS_CMD", RF.Trim(rest or ""))
    else
      RF.Print("Boss timers need a full WoW restart after the update.")
    end
  elseif cmd == "pull" then
    if RF.EncounterBus then RF.EncounterBus.RequestPull(rest) end
  elseif cmd == "break" then
    if RF.EncounterBus then RF.EncounterBus.RequestBreak(rest) end
  elseif cmd == "loot" then
    if RF.GetModule("Loot") then
      RF.FireCallback("LOOT_CMD", rest)
    else
      RF.Print("The loot council needs a full WoW restart after the update.")
    end
  elseif cmd == "qol" then
    local sub, arg = string.match(rest or "", "^(%S+)%s*(.*)$")
    if string.lower(sub or "") == "test" then
      RF.FireCallback("QOL_TEST_NOTICE", arg)
    else
      Settings.Open("QoL", "Raid Group Tools")
    end
  elseif cmd == "mute" then
    local cur = RF.Profile.Get("audio.enabled")
    RF.Profile.SetOverride("audio.enabled", not cur)
    RF.Print("Addon audio: " .. (not cur and "ON" or "MUTED"))
  elseif cmd == "status" then
    local s = RF.GetDataSummary()
    if s.status == "serverUnsupported" then
      RF.Print("Guild server needs an update before plans can sync. Tell an officer.")
    end
    RF.Print(string.format(
      "v%s · Sync=%s (%d plans, hash=%s) · Overrides=%d · CommsQueue=%d",
      RF.VERSION,
      (s.status == "serverUnsupported" and "server outdated") or (s.loaded and "OK") or "not synced",
      s.planCount,
      s.bundleHash and string.sub(tostring(s.bundleHash), 1, 8) or "none",
      RF.Profile.CountOverrides(),
      RF.Comms and RF.Comms.GetQueueLength() or 0
    ))
  else
    RF.Print("Commands: /tk (settings) · /tk preview · /tk unlock · /tk lock · /tk test [cancel] · /tk qol [test [cancel]] · /tk ver · /tk status · /tk boss [id|next] · /tk timeline [test|boss [difficulty]] · /tk profile [name|spec <name>] · /tk push [clear] · /tk paste [clear] · /tk personal [test [cancel]|clear] · /tk pull [s|cancel] · /tk break [m|cancel] · /tk timers [on|off|test|check|stats] · /tk loot [on|off|test|answer|council|trades|add] · /tk mute")
  end
end

-- ---- `/pull` and `/break` --------------------------------------------------
-- The words boss mods use, ours only while nobody else has them.

local SHORT_WORDS = {
  { word = "/pull", list = "ROOMFORTYPULL", request = "RequestPull" },
  { word = "/break", list = "ROOMFORTYBREAK", request = "RequestBreak" },
}

-- Whether another addon registered `word`, and its handler when it can be found.
local function otherOwner(word, ourList)
  local taken = false
  for key, value in pairs(_G) do
    if type(key) == "string" and type(value) == "string" and string.sub(key, 1, 6) == "SLASH_"
      and string.lower(value) == word then
      local name = string.sub(key, 7)
      while string.find(name, "%d$") do
        name = string.sub(name, 1, -2)
        if name == ourList then break end
        taken = true
        local handler = SlashCmdList[name]
        if type(handler) == "function" then return true, handler end
      end
    end
  end
  return taken
end

function Settings.ClaimShortWords()
  local bus = RF.EncounterBus
  if not bus or type(SlashCmdList) ~= "table" then return end
  bus.HookBossMods()
  if bus.HasBossMod() then return end
  for _, short in ipairs(SHORT_WORDS) do
    local hashed = type(hash_SlashCmdList) == "table" and hash_SlashCmdList[string.upper(short.word)]
    if not hashed and not otherOwner(short.word, short.list) then
      _G["SLASH_" .. short.list .. "1"] = short.word
      SlashCmdList[short.list] = function(msg, editBox)
        -- A boss mod that registered the word after us wins.
        local _, theirs = otherOwner(short.word, short.list)
        if theirs then return theirs(msg, editBox) end
        bus[short.request](msg)
      end
    end
  end
end

if RF.IsWoW then
  -- A moment after login, so other addons have registered theirs.
  RF.RegisterCallback("CORE_READY", Settings, function()
    if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
      C_Timer.After(0, Settings.ClaimShortWords)
    else
      Settings.ClaimShortWords()
    end
  end)
  _G.SLASH_ROOMFORTY1 = "/tk"
  _G.SLASH_ROOMFORTY2 = "/toolkit"
  _G.SLASH_ROOMFORTY3 = "/rf" -- what it was before 0.2.8
  _G.SLASH_ROOMFORTY4 = "/roomforty"
  _G.SlashCmdList.ROOMFORTY = handleSlash
  RF.RegisterCallback("SETTING_CHANGED", Settings, function()
    Settings.Refresh()
  end)
  RF.RegisterCallback("PROFILE_CHANGED", Settings, function()
    Settings.Refresh()
  end)
  -- A test can start before the window exists, so its state is kept here.
  RF.RegisterCallback("LIVE_TEST_CHANGED", Settings, function(_, running)
    ui.liveTestRunning = running == true
    if ui.frame then
      ui.frame.testBtn:SetLabel(liveTestLabel())
    end
  end)
end

return Settings
