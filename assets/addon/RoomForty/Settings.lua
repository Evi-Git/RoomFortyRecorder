-- [RoomForty] The `/tk` window and the slash command router.
--
-- The window draws `Profile.PAGES` (Profile.lua): a menu where every page is always
-- in the same place, a page header with the feature's own switch, and its settings
-- as rows in named groups. The search and "Changed by me" use the same rows. Overview,
-- Reminders, Version check and Profiles draw something of their own first (`CONTENT`).

local RF = _G.RoomForty
local Settings = {}
RF.Settings = Settings

local WINDOW_W, WINDOW_H, HEADER_H = 980, 660, 48
local MENU_W = 208
local PAGE_HEAD_H = 72
local CONTENT_W = 726 -- of a page's rows, with the scrollbar's room kept free
local CONTROL_W = 218

local ui = {
  frame = nil,
  page = "overview",
  search = "",
  overridesOnly = false,
  updatedOnly = false, -- what the guild changed since you set it
  rowPool = {},
  groupPool = {},
  actionButtons = {},
  content = {}, -- by page id: the frame a page draws itself
  liveTestRunning = false,
}

local function liveTestLabel()
  return ui.liveTestRunning and "Stop the test" or "Play a test"
end

local function isModuleInstalled(modName)
  return modName == nil or RF.GetModule(modName) ~= nil
end

local function plural(n, word)
  return string.format("%d %s%s", n, word, n == 1 and "" or "s")
end

-- ---- What the buttons on top of a page do ----------------------------------
--   closes   asked after `run`: did a window open, that this one should make room for?
--            Never in a fight.

local function isOpen(name)
  return function()
    local frame = _G[name]
    return frame ~= nil and frame:IsShown()
  end
end

Settings.ACTIONS = {
  timeline = { label = "Open the timeline", width = 140, closes = isOpen("RoomFortyTimelineFrame"), run = function() RF.FireCallback("OPEN_TIMELINE", "") end },
  timelineTest = { label = "Try it on a made-up fight", width = 176, closes = isOpen("RoomFortyTimelineFrame"), run = function() RF.FireCallback("OPEN_TIMELINE", "test") end },
  test = { label = liveTestLabel, width = 108, tip = "30 seconds of reminders and voice, as in a fight. Escape stops it too.", run = function() RF.FireCallback("RUN_LIVE_TEST") end },
  version = { label = "Version check", width = 120, tip = "Who has the addon, which version, the plan and loot.", run = function()
    if RF.ReadyCheck then RF.ReadyCheck.RunVersionCheck() end
  end },
  lootTest = { label = "See it with made-up loot", width = 170, module = "Loot",
    closes = function() return not RF.EncounterInProgress() end, run = function() RF.FireCallback("LOOT_CMD", "test") end },
  lootTrades = { label = "Items to hand over", width = 140, closes = isOpen("RoomFortyTradesFrame"), module = "Loot", run = function() RF.FireCallback("LOOT_CMD", "trades") end },
  lootBags = { label = "Loot in your bags", width = 130, closes = isOpen("RoomFortyBagsFrame"), module = "Loot", tip = "Drops you can still trade: ask the raid who wants them. For the loot council, with lead or assist.",
    enabled = function() return RF.Loot ~= nil and RF.Loot.IsEnabled() and RF.Loot.AmLead() end, run = function() RF.FireCallback("LOOT_CMD", "bags") end },
  push = { label = "Send the plan now", width = 140, tip = "Raid leader or assistant only.", enabled = function() return RF.IsOfficer() end, run = function() RF.FireCallback("PUSH_LIVE_PLAN") end },
  paste = { label = "Paste a note", width = 108, tip = "For yourself, or to share with the raid.", run = function() RF.FireCallback("OPEN_PASTE_DIALOG") end },
  clearPush = { label = "Remove what was sent", width = 156, tip = "Sent plans and pasted notes. The synced plan stays.", run = function() RF.FireCallback("CLEAR_LIVE_PUSH", "") end },
  clearPaste = { label = "Remove pasted notes", width = 146, tip = "Only what you pasted.", run = function() RF.FireCallback("CLEAR_PASTED_NOTES") end },
}

local function actionButton(parent, id)
  local btn = ui.actionButtons[id]
  if btn then return btn end
  local action = Settings.ACTIONS[id]
  btn = RF.Widgets.CreateButton(parent, {
    width = action.width,
    height = 32,
    fontSize = 14,
    tooltip = action.tip,
    onClick = function()
      action.run()
      -- Two windows on top of each other are hard to read.
      local fighting = type(InCombatLockdown) == "function" and InCombatLockdown()
      if action.closes and not fighting and action.closes() then ui.frame:Hide() end
      Settings.Refresh()
    end,
  })
  ui.actionButtons[id] = btn
  return btn
end

local function paintAction(btn, id)
  local action = Settings.ACTIONS[id]
  btn:SetLabel(type(action.label) == "function" and action.label() or action.label)
  btn:SetEnabledState(isModuleInstalled(action.module) and (action.enabled == nil or action.enabled() == true))
end

-- ---- Header ----------------------------------------------------------------

-- How many of your own settings the guild changed since. None without its data: what they
-- would be compared with is then only the addon's defaults.
local function guildChanges()
  local data = RF.GetData()
  if not RF.GetDataSummary().loaded or (data and data.status == "serverUnsupported") then return 0 end
  return RF.Profile.CountGuildUpdated()
end

local function refreshSyncPill()
  local s = RF.GetDataSummary()
  local data = RF.GetData()
  if data and data.status == "serverUnsupported" then
    ui.frame.syncPill:SetStatus("Server update needed", "amber")
  elseif guildChanges() > 0 then
    ui.frame.syncPill:SetStatus(string.format("Guild changed %d", guildChanges()), "amber")
  elseif s.loaded then
    ui.frame.syncPill:SetStatus("Plan synced", "green")
  else
    ui.frame.syncPill:SetStatus("Not synced", "muted")
  end
end

local function printSyncStatus()
  local s = RF.GetDataSummary()
  local data = RF.GetData()
  if data and data.status == "serverUnsupported" then
    RF.Print("Guild server needs an update — tell an officer to update the guild server.")
  elseif s.loaded then
    RF.Print(string.format(
      "Synced · week %s · %s · hash %s",
      tostring(s.week or "?"), plural(s.planCount, "plan"), string.sub(tostring(s.bundleHash or ""), 1, 8)
    ))
  else
    RF.Print("Not synced yet. Run the Toolkit app and type /reload in game.")
  end
end

-- What this filter was called before is typed as a word too: "overrides".
local function onlyMine()
  local typed = string.lower(RF.Trim(ui.search))
  return ui.overridesOnly or (#typed >= 8 and string.sub("overrides only", 1, #typed) == typed)
end

local function isFiltered()
  return ui.overridesOnly or ui.updatedOnly or RF.Trim(ui.search) ~= ""
end

local function refreshMineButton()
  ui.frame.overridesBtn:SetLabel(string.format("Changed by me (%d)", RF.Profile.CountOverrides()))
  ui.frame.overridesBtn:SetActiveState(onlyMine())
end

local function clearFilter()
  ui.search = ""
  ui.overridesOnly, ui.updatedOnly = false, false
  ui.frame.searchBox:SetText("")
  ui.frame.searchBox:ClearFocus() -- a click on a button doesn't, and the next key press would search
end

-- ---- One setting: its value, where it comes from, its control --------------

local function formatValue(v, item)
  if item.kind == "multi" then
    return RF.Profile.ChoiceNames(v, item.options) or item.none
  elseif type(v) == "boolean" then
    return v and "On" or "Off"
  elseif item.kind == "lsm_sound" and RF.Sounds then
    return RF.Sounds.Label(v)
  end
  for _, option in ipairs(item.options or {}) do
    if option[1] == v then return option[2] end
  end
  return tostring(v)
end

local function setToggle(item, value)
  local modName = string.match(item.key, "^modules%.([^%.]+)%.enabled$")
  if modName then
    RF.SetModuleEnabled(modName, value)
  else
    RF.Profile.SetOverride(item.key, value)
  end
end

-- "Reset" on what you changed, "Guild updated" with Keep and Accept on what the guild
-- changed after you did. The caller places the four.
local function addProvenance(holder, parent)
  local link = CreateFrame("Button", nil, parent)
  link.label = link:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  link.label:SetPoint("LEFT", link, "LEFT", 0, 0)
  RF.Theme.StyleFontString(link.label, 13, "accentText", "window")
  link.label:SetText("Reset")
  link:SetSize(40, 18)
  link:SetScript("OnEnter", function(self) RF.Theme.StyleFontString(self.label, 13, "textPrimary", "window") end)
  link:SetScript("OnLeave", function(self) RF.Theme.StyleFontString(self.label, 13, "accentText", "window") end)
  holder.resetBtn = link

  holder.prov = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  holder.prov:SetWordWrap(false)
  holder.prov:SetJustifyH("LEFT")
  RF.Theme.StyleFontString(holder.prov, 13, "statusAmber", "window")
  local function small(label, width)
    return RF.Widgets.CreateButton(parent, { label = label, width = width, height = 21, fontSize = 13 })
  end
  holder.keepBtn = small("Keep", 48)
  holder.acceptBtn = small("Accept", 58)
  holder.acceptBtn:SetPoint("LEFT", holder.keepBtn, "RIGHT", 6, 0)
end

local PROV_W = CONTENT_W - CONTROL_W - 44 - 122 -- beside Keep and Accept

-- A holder with less room has its own `provWidth` and a shorter `provText`.
local function paintProvenance(holder, item, locked)
  local prov = (locked or item.kind == "button") and "guild" or RF.Profile.GetProvenance(item.key)
  local updated = prov == "updated"
  local function reset()
    -- What is half typed must not come back after the reset.
    for _, box in ipairs({ holder.textInput or false, holder.slider and holder.slider.editBox or false }) do
      if box and box:HasFocus() then box:GetScript("OnEscapePressed")(box) end
    end
    RF.Profile.ResetToGuildDefault(item.key)
  end
  holder.resetBtn:SetShown(prov == "override")
  holder.resetBtn:SetScript("OnClick", reset)
  RF.Theme.StyleFontString(holder.prov, 13, "statusAmber", "window")
  holder.prov:SetWidth(0)
  holder.prov:SetText(updated and ((holder.provText or "Guild updated: now ") .. formatValue(RF.Profile.GetGuildDefault(item.key), item)) or "")
  holder.prov:SetShown(updated)
  local room = holder.provWidth or PROV_W
  if holder.prov:GetStringWidth() > room then holder.prov:SetWidth(room) end
  holder.keepBtn:SetShown(updated)
  holder.keepBtn:SetScript("OnClick", function()
    RF.Profile.AcknowledgeGuildUpdate(item.key)
  end)
  holder.acceptBtn:SetShown(updated)
  holder.acceptBtn:SetScript("OnClick", reset)
  return updated
end

local function acquireRow(parent, idx)
  local row = ui.rowPool[idx]
  if row then
    return row
  end
  row = CreateFrame("Frame", nil, parent)
  row.hover = row:CreateTexture(nil, "BACKGROUND")
  row.hover:SetAllPoints(row)
  local hov = RF.Theme.GetColor("bgCardHover")
  row.hover:SetColorTexture(hov[1], hov[2], hov[3], 1)
  row.hover:Hide()
  row.line = row:CreateTexture(nil, "BORDER")
  row.line:SetHeight(RF.Theme.Pixel(parent))
  row.line:SetPoint("TOPLEFT", row, "TOPLEFT", 0, 0)
  row.line:SetPoint("TOPRIGHT", row, "TOPRIGHT", 0, 0)
  local div = RF.Theme.GetColor("divider")
  row.line:SetColorTexture(div[1], div[2], div[3], div[4])

  local ctrlCol = CreateFrame("Frame", nil, row)
  ctrlCol:SetWidth(CONTROL_W)
  ctrlCol:SetPoint("TOPRIGHT", row, "TOPRIGHT", -14, 0)
  ctrlCol:SetPoint("BOTTOMRIGHT", row, "BOTTOMRIGHT", -14, 0)
  row.ctrlCol = ctrlCol

  row.label = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.label:SetJustifyH("LEFT")
  row.label:SetWordWrap(false)
  row.desc = row:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  row.desc:SetPoint("TOPLEFT", row.label, "BOTTOMLEFT", 0, -2)
  row.desc:SetWidth(CONTENT_W - CONTROL_W - 44)
  row.desc:SetJustifyH("LEFT")
  row.desc:SetWordWrap(true)

  addProvenance(row, row)
  row.resetBtn:SetPoint("LEFT", row.label, "RIGHT", 10, 0)
  row.keepBtn:SetPoint("LEFT", row.prov, "RIGHT", 10, 0)

  -- One of each control; a row shows the one its setting needs.
  local W = RF.Widgets
  row.toggle = W.CreateToggleSwitch(ctrlCol, { showLabel = false })
  row.slider = W.CreateSliderWithInput(ctrlCol, { width = CONTROL_W, boxWidth = 54, fontSize = 13 })
  row.dropdown = W.CreateDropdown(ctrlCol, { width = CONTROL_W, height = 28, fontSize = 13.5 })
  row.textInput = W.CreateEditBox(ctrlCol, { width = CONTROL_W, height = 28, fontSize = 13.5 })
  row.action = W.CreateButton(ctrlCol, { width = CONTROL_W, height = 30, fontSize = 14, variant = "accent" })
  for _, control in ipairs({ row.toggle, row.slider, row.dropdown, row.textInput, row.action }) do
    control:SetPoint("RIGHT", ctrlCol, "RIGHT", 0, 0)
  end

  row:EnableMouse(true)
  row:SetScript("OnEnter", function(self)
    if not self._isLocked then self.hover:Show() end
  end)
  row:SetScript("OnLeave", function(self) self.hover:Hide() end)
  row:SetScript("OnHide", function(self) self.hover:Hide() end)

  ui.rowPool[idx] = row
  return row
end

local function dropdownOptions(item)
  if item.kind == "select" or item.kind == "multi" then
    return item.options
  elseif item.kind == "lsm_sound" then
    local list = RF.Theme.SoundOptions()
    if item.none then
      table.insert(list, 1, { "None", "None" })
    end
    return list
  end
  local mediaType = item.kind == "lsm_font" and "font" or "statusbar"
  local list = {}
  for i, name in ipairs(RF.Theme.ListMedia(mediaType)) do
    -- Each font's name is written in it.
    list[i] = { name, name, mediaType == "font" and RF.Theme.GetFont(name) or nil }
  end
  return list
end

local function paintText(row, item, value, locked)
  local profile = RF.Profile.GetActiveProfileName()
  local box = row.textInput
  box.placeholder:SetText(item.placeholder or "")
  local saved = tostring(value or "")
  box._suppressCommit = true
  box:SetText(saved)
  if locked then box:ClearFocus() end
  box._suppressCommit = false
  box:EnableMouse(not locked)
  if type(box.SetEnabled) == "function" then box:SetEnabled(not locked) end
  box:SetAlpha(locked and 0.45 or 1)
  local function commit(self)
    if self._suppressCommit or locked then return end
    -- Typed for another profile (a spec change switched it): not this one's.
    if RF.Profile.GetActiveProfileName() ~= profile then return end
    local typed = RF.Trim(self:GetText() or "")
    if typed ~= saved then
      saved = typed
      RF.Profile.SetOverride(item.key, typed)
    end
  end
  box:SetScript("OnEnterPressed", function(self)
    commit(self)
    self:ClearFocus()
  end)
  box:SetScript("OnEscapePressed", function(self)
    self._suppressCommit = true
    self:SetText(saved)
    self:ClearFocus()
    self._suppressCommit = false
  end)
  box:SetScript("OnEditFocusLost", function(self)
    local border = RF.Theme.GetColor("borderHairline")
    self:SetBackdropBorderColor(border[1], border[2], border[3], border[4])
    commit(self)
  end)
end

local function paintControl(row, item, locked)
  local kind = item.kind
  local value = RF.Profile.Get(item.key)
  local isList = kind == "select" or kind == "multi" or string.sub(kind, 1, 4) == "lsm_"
  row.toggle:SetShown(kind == "toggle")
  row.slider:SetShown(kind == "slider")
  row.dropdown:SetShown(isList)
  row.textInput:SetShown(kind == "text")
  row.action:SetShown(kind == "button")

  -- Saves without drawing the page again, which would end a drag or close a menu.
  local profile = RF.Profile.GetActiveProfileName()
  local function saveInPlace(val)
    -- As above: the page was drawn for another profile.
    if RF.Profile.GetActiveProfileName() ~= profile then return end
    ui.suppressFullRefresh = true
    RF.Profile.SetOverride(item.key, val)
    ui.suppressFullRefresh = false
    refreshSyncPill()
    refreshMineButton()
    if ui.content.reminders and ui.content.reminders:IsShown() then ui.content.reminders.Paint() end
    local wasUpdated = row.prov:IsShown()
    if not paintProvenance(row, item, locked) and wasUpdated then
      -- The row keeps its height until the page is drawn again, so the line says what happened.
      RF.Theme.StyleFontString(row.prov, 13, "textSecondary", "window")
      row.prov:SetText(RF.Profile.GetProvenance(item.key) == "override" and "Kept yours." or "Same as the guild's.")
      row.prov:Show()
    end
  end

  if kind == "toggle" then
    row.toggle:SetEnabledState(not locked)
    row.toggle:SetValue(value == true, true)
    row.toggle:SetOnChange(function(on) setToggle(item, on) end)
  elseif kind == "slider" then
    row.slider:Configure({
      min = item.min, max = item.max, step = item.step, value = value, disabled = locked, onChange = saveInPlace,
    })
  elseif kind == "button" then
    row.action:SetLabel(item.button)
    row.action:SetEnabledState(not locked)
    row.action:SetScript("OnClick", function(self)
      if not self._enabled then return end
      ui.frame:Hide()
      RF.FireCallback(item.event)
    end)
  elseif kind == "text" then
    paintText(row, item, value, locked)
  elseif isList then
    local drop = row.dropdown
    drop:SetMulti(kind == "multi", item.none)
    drop:SetMenuWidth(kind == "lsm_sound" and 300 or nil)
    drop:SetOptions(dropdownOptions(item))
    drop:SetValue(kind == "lsm_sound" and RF.Sounds and RF.Sounds.Listed(value) or value, true)
    drop:SetEnabledState(not locked)
    drop:SetOnChange(kind == "multi" and saveInPlace or function(picked)
      RF.Profile.SetOverride(item.key, picked)
      if kind == "lsm_sound" and RF.Audio then
        local sound, isKit = RF.Theme.FetchSound(picked)
        if sound then RF.Audio.PlayFile(sound, nil, isKit) end
      end
    end)
  end
end

--- Draws one setting and returns its height.
local function paintRow(row, item, first)
  local locked = not isModuleInstalled(item.requiresModule)
  row._isLocked = locked
  row:Show() -- a hidden text may have no size yet
  row.line:SetShown(not first)

  RF.Theme.StyleFontString(row.label, 14.5, locked and "textMuted" or "textPrimary", "window")
  row.label:SetText(item.label)
  RF.Theme.StyleFontString(row.desc, 13, locked and "textMuted" or "textSecondary", "window")
  row.desc:SetText(item.desc)
  local updated = paintProvenance(row, item, locked)
  paintControl(row, item, locked)

  local textH = row.label:GetStringHeight()
  if item.desc ~= "" then
    textH = textH + 2 + row.desc:GetStringHeight()
  end
  row.prov:ClearAllPoints()
  row.prov:SetPoint("TOPLEFT", item.desc ~= "" and row.desc or row.label, "BOTTOMLEFT", 0, -6)
  if updated then
    textH = textH + 6 + 21
  end
  local height = math.max(44, math.ceil(textH) + 16)
  row.label:ClearAllPoints()
  row.label:SetPoint("TOPLEFT", row, "TOPLEFT", 14, -math.floor((height - textH) / 2))
  row:SetHeight(height)
  return height
end

-- ---- Page content ----------------------------------------------------------

local function acquireGroup(parent, idx)
  local group = ui.groupPool[idx]
  if group then return group end
  group = {}
  group.title = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  group.title:SetJustifyH("LEFT")
  RF.Theme.StyleFontString(group.title, 13.5, "textSoft", "window")
  group.box = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  RF.Theme.ApplyBackdrop(group.box, "bgCard", "borderHairline")
  ui.groupPool[idx] = group
  return group
end

local function cardText(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  fs:SetJustifyH("LEFT")
  fs:SetWordWrap(false)
  RF.Theme.StyleFontString(fs, size, color, "window")
  return fs
end

-- Overview: the main switches as cards, this week's plan, and the version check.
local CARD_GAP, CARD_H, SECTION_H = 10, 62, 58
local CARD_W = (CONTENT_W - CARD_GAP) / 2
local CARD_TEXT_W = CARD_W - 64 - 64 -- between the icon and the switch

local function createSwitchCard(parent, entry)
  local card = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  card.entry = entry
  card:SetSize(CARD_W, CARD_H)
  RF.Theme.ApplyBackdrop(card, "bgCard", "borderHairline")
  card.iconBox = CreateFrame("Frame", nil, card, "BackdropTemplate")
  card.iconBox:SetSize(38, 38)
  card.iconBox:SetPoint("LEFT", card, "LEFT", 14, 0)
  card.icon = card.iconBox:CreateTexture(nil, "ARTWORK")
  card.icon:SetSize(21, 21)
  card.icon:SetPoint("CENTER", card.iconBox, "CENTER", 0, 0)
  RF.Theme.SetIcon(card.icon, entry.icon)
  card.label = cardText(card, 15, "textPrimary")
  card.label:SetPoint("BOTTOMLEFT", card, "LEFT", 64, 1)
  card.desc = cardText(card, 13, "textSecondary")
  card.desc:SetPoint("TOPLEFT", card, "LEFT", 64, -3)
  card.desc:SetWidth(CARD_TEXT_W)
  card.toggle = RF.Widgets.CreateToggleSwitch(card, { showLabel = false })
  card.toggle:SetPoint("RIGHT", card, "RIGHT", -14, 0)
  addProvenance(card, card)
  card.provText, card.provWidth = "Guild: now ", CARD_TEXT_W - 122
  card.resetBtn:SetPoint("LEFT", card.label, "RIGHT", 10, 0)
  card.prov:SetPoint("TOPLEFT", card, "LEFT", 64, -5)
  card.keepBtn:SetPoint("LEFT", card.prov, "RIGHT", 8, 0)
  card:EnableMouse(true)
  local function backdrop(key)
    return function() RF.Theme.ApplyBackdrop(card, key, "borderHairline") end
  end
  card:SetScript("OnEnter", backdrop("bgCardHover"))
  card:SetScript("OnLeave", backdrop("bgCard"))
  card:SetScript("OnHide", backdrop("bgCard"))
  return card
end

local function paintSwitchCard(card)
  local entry = card.entry
  local item = RF.Profile.GetItem(entry[1])
  local locked = not isModuleInstalled(item.requiresModule)
  local on = RF.Profile.Get(item.key) == true and not locked
  RF.Theme.ApplyBackdrop(card.iconBox, on and "bgAccentBtn" or "bgSidebar", "borderHairline")
  local tint = RF.Theme.GetColor(on and "accentText" or "textSecondary")
  card.icon:SetVertexColor(tint[1], tint[2], tint[3], 1)
  RF.Theme.StyleFontString(card.label, 15, locked and "textMuted" or "textPrimary", "window")
  card.label:SetText(item.label)
  card.desc:SetText(locked and "Not loaded. Restart WoW." or not on and entry.off or entry.text)
  card.toggle:SetEnabledState(not locked)
  card.toggle:SetValue(RF.Profile.Get(item.key) == true, true)
  card.toggle:SetOnChange(function(value) setToggle(item, value) end)
  card.desc:SetShown(not paintProvenance(card, item, locked))
end

-- A box with a title, a line and room for buttons on the right.
local function createSection(parent, title, y)
  local box = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  box:SetSize(CONTENT_W, SECTION_H)
  box:SetPoint("TOPLEFT", parent, "TOPLEFT", 0, y)
  RF.Theme.ApplyBackdrop(box, "bgCard", "borderHairline")
  box.title = cardText(box, 15, "textPrimary")
  box.title:SetPoint("BOTTOMLEFT", box, "LEFT", 14, 1)
  box.title:SetText(title)
  box.line = cardText(box, 13, "textSecondary")
  box.line:SetPoint("TOPLEFT", box, "LEFT", 14, -3)
  return box
end

-- The page's buttons, right to left.
local function placeActions(box, child, ids)
  local x = -14
  for i, id in ipairs(ids) do
    local btn = actionButton(child, id)
    btn:SetVariant(i == 1 and id == "timeline" and "accent" or "secondary")
    paintAction(btn, id)
    btn:SetFrameLevel(box:GetFrameLevel() + 2)
    btn:ClearAllPoints()
    btn:SetPoint("RIGHT", box, "RIGHT", x, 0)
    btn:Show()
    x = x - btn:GetWidth() - 8
  end
end

local function planLine()
  local summary = RF.GetDataSummary()
  if summary.status == "serverUnsupported" then
    return "The guild server needs an update. Tell an officer."
  end
  local reminders = RF.GetModule("Reminders")
  local week = reminders and reminders.Engine and reminders.Engine.WeekSummary()
  if not week or (week.bosses == 0 and not summary.loaded) then
    return "Not synced yet. Run the Toolkit app, then type /reload."
  elseif week.bosses == 0 then
    return week.older and "No plan for this week yet. Until there is one, the last one plays." or "No plan for this week yet."
  end
  local bosses = plural(week.bosses, "boss")
  if week.bosses > 1 then bosses = week.bosses .. " bosses" end
  local mine = week.mine == 0 and "No reminders for you." or plural(week.mine, "reminder") .. " for you."
  local changed = week.changedAt and ", changed " .. RF.AgoText(RF.ServerTime() - week.changedAt) or ""
  return bosses .. changed .. ". " .. mine
end

local function paintOverview(child)
  local f = ui.content.overview
  if not f then
    f = CreateFrame("Frame", nil, child)
    f.cards = {}
    local rowH = CARD_H + CARD_GAP
    for i, entry in ipairs(RF.Profile.GetPage("overview").cards) do
      local card = createSwitchCard(f, entry)
      card:SetPoint("TOPLEFT", f, "TOPLEFT", (i - 1) % 2 * (CARD_W + CARD_GAP), -math.floor((i - 1) / 2) * rowH)
      f.cards[i] = card
    end
    local y = -math.ceil(#f.cards / 2) * rowH - 4
    f.plan = createSection(f, "This week's plan", y)
    f.before = createSection(f, "Before the raid", y - SECTION_H - 14)
    f.before.line:SetText("See who has the addon, the plan and loot.")
    f:SetSize(CONTENT_W, -y + 2 * SECTION_H + 14)
  end
  for _, card in ipairs(f.cards) do paintSwitchCard(card) end
  f.plan.line:SetText(planLine())
  placeActions(f.plan, child, { "timeline", "test" })
  placeActions(f.before, child, { "version" })
  return f
end

-- Reminders: how they look with these settings. Drawn on a change only.
local function paintLook()
  local f = ui.content.reminders
  local def = RF.Preview.GroupForStyle(RF.Profile.Get("reminders.displayMode"))
  f:SetAlpha(RF.Profile.Get("modules.Reminders.enabled") == true and 1 or 0.6)
  RF.Preview.PaintStill(f.stage, def)
end

local function paintReminders(child)
  local f = ui.content.reminders
  if not f then
    f = CreateFrame("Frame", nil, child, "BackdropTemplate")
    f:SetSize(CONTENT_W, 118)
    RF.Theme.ApplyBackdrop(f, "bgCard", "borderHairline")
    f:SetBackdropColor(0.13, 0.18, 0.21, 1) -- as bright as a raid: on black everything is readable
    f.title = cardText(f, 13, "textSoft")
    f.title:SetPoint("TOPLEFT", f, "TOPLEFT", 12, -8)
    f.title:SetText("How it looks in a fight")
    f.stage = CreateFrame("Frame", nil, f)
    f.stage:SetSize(CONTENT_W, 118)
    f.stage:SetPoint("TOPLEFT", f, "TOPLEFT", 0, 0)
    f.Paint = paintLook
    ui.content.reminders = f
  end
  f:Show() -- a hidden text may have no size yet
  paintLook()
  return f
end

-- Profiles: which one is in use, and what to do with it.
local function ensureProfileCard(parent)
  if ui.frame.profCard then return ui.frame.profCard end
  local W = RF.Widgets
  local card = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  card:SetSize(CONTENT_W, 138)
  RF.Theme.ApplyBackdrop(card, "bgCard", "borderHairline")
  card.title = card:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  card.title:SetPoint("TOPLEFT", 14, -10)
  RF.Theme.StyleFontString(card.title, 14.5, "textPrimary", "window")
  card.title:SetText("In use now")
  card.info = card:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  card.info:SetPoint("TOPLEFT", card.title, "BOTTOMLEFT", 0, -2)
  RF.Theme.StyleFontString(card.info, 13, "textSecondary", "window")

  card.picker = W.CreateDropdown(card, {
    width = CONTROL_W,
    height = 28,
    fontSize = 13.5,
    onChange = function(name)
      RF.Profile.SelectProfile(name)
    end,
  })
  card.picker:SetPoint("TOPRIGHT", card, "TOPRIGHT", -14, -13)

  -- Reset and Delete take a second click, within five seconds.
  local armed = nil
  local function disarm()
    armed = nil
    card.resetAllBtn:SetLabel("Reset to the guild's settings")
    card.deleteBtn:SetLabel("Delete")
  end
  card.DisarmConfirms = disarm
  local function twice(btn, run)
    if armed == btn then
      disarm()
      return run()
    end
    disarm()
    armed = btn
    btn:SetLabel("Click again to confirm")
    if type(_G.C_Timer) == "table" and type(_G.C_Timer.After) == "function" then
      _G.C_Timer.After(5, function()
        if armed == btn then disarm() end
      end)
    end
  end
  local function button(label, width, variant, tip, onClick)
    return W.CreateButton(card, {
      label = label, width = width, height = 28, fontSize = 13.5, variant = variant, tooltip = tip, onClick = onClick,
    })
  end

  card.nameBox = W.CreateEditBox(card, { width = 170, height = 28, fontSize = 13.5, placeholder = "Name of a new one" })
  card.nameBox:SetPoint("TOPLEFT", card, "TOPLEFT", 14, -60)
  card.createBtn = button("Copy this one", 116, "accent", "Makes a new profile with these settings and switches to it.", function()
    disarm()
    local ok, res = RF.Profile.CreateProfile(card.nameBox:GetText() or "", RF.Profile.GetActiveProfileName())
    if ok then
      card.nameBox:SetText("")
      card.nameBox:ClearFocus()
      RF.Print("Switched to profile: " .. tostring(res))
    else
      RF.PrintError(res or "Could not create profile.")
    end
  end)
  card.createBtn:SetPoint("LEFT", card.nameBox, "RIGHT", 8, 0)
  card.bindBtn = button("Use it for my spec", 136, "secondary", "Needs \"Switch when I change spec\" below.", function()
    disarm()
    local specId, name = RF.Profile.BindCurrentSpec(RF.Profile.GetActiveProfileName())
    if specId then
      RF.Print(string.format("Bound current specialization to profile '%s'.", name))
    else
      RF.PrintError("Could not detect current specialization.")
    end
    Settings.Refresh()
  end)
  card.bindBtn:SetPoint("TOPLEFT", card, "TOPLEFT", 14, -96)
  card.resetAllBtn = button("", 196, "danger", "Everything you changed in this profile, also sizes set while moving things on screen.", function(self)
    twice(self, function()
      RF.Profile.ResetActiveProfileOverrides()
      RF.Print("Reset everything you changed in profile '" .. RF.Profile.GetActiveProfileName() .. "'.")
    end)
  end)
  card.resetAllBtn:SetPoint("LEFT", card.bindBtn, "RIGHT", 8, 0)
  card.deleteBtn = button("", 160, "danger", "Deletes this profile. The last one stays.", function(self)
    twice(self, function()
      local name = RF.Profile.GetActiveProfileName()
      local ok, err = RF.Profile.DeleteProfile(name)
      if ok then
        RF.Print("Deleted profile '" .. tostring(name) .. "'.")
      else
        RF.PrintError(err or "Could not delete profile.")
      end
    end)
  end)
  card.deleteBtn:SetPoint("LEFT", card.resetAllBtn, "RIGHT", 8, 0)
  disarm()

  ui.frame.profCard = card
  return card
end

local function paintProfiles(child)
  local card = ensureProfileCard(child)
  local names, options = RF.Profile.ListProfiles(), {}
  for i, name in ipairs(names) do
    options[i] = { name, name }
  end
  card.picker:SetOptions(options)
  card.picker:SetValue(RF.Profile.GetActiveProfileName(), true)
  card.info:SetText(plural(RF.Profile.CountOverrides(), "setting") .. " changed by you.")
  card.DisarmConfirms()
  card.deleteBtn:SetEnabledState(#names > 1)
  return card
end

-- What a page draws itself, above its settings or with `below` after them: `paint`
-- returns the frame, sized; `opened` runs when you come to the page.
local CONTENT = {
  overview = { paint = paintOverview },
  reminders = { paint = paintReminders },
  version = {
    paint = function(child) return RF.ReadyCheck.PaintPage(child, CONTENT_W) end,
    opened = function() RF.ReadyCheck.OnPageOpened() end,
  },
  profiles = { paint = paintProfiles },
  auras = { below = true, paint = function(child)
    local list = RF.Auras and RF.Auras.SoundsPage
    return list and list.Paint(child, CONTENT_W)
  end },
}

-- A line above the settings, when there is something to say about the page.
local function pageNote(page)
  if page.requiresModule and not isModuleInstalled(page.requiresModule) then
    return "This part isn't loaded. Restart WoW after an update, or tick the Toolkit's addons in the game's addon list.", "statusAmber"
  elseif page.requiresModule == "QoL" and RF.Profile.Get("modules.QoL.enabled") ~= true then
    return "Group and comfort tools are off, so nothing here runs. Turn them on in Overview.", "statusAmber"
  elseif page.id == "share" then
    local reminders = RF.GetModule("Reminders")
    if reminders and reminders.LivePush then
      return reminders.LivePush.GetStatusSummary(), "textSoft"
    end
  end
end

-- The matches, under the page and group they are in.
local function filteredGroups()
  local mine = onlyMine()
  local items = RF.Profile.QuerySchema({
    search = not mine and not ui.updatedOnly and ui.search or "", overridesOnly = mine, updatedOnly = ui.updatedOnly,
  })
  local out = {}
  for _, item in ipairs(items) do
    local title = RF.Profile.GetPage(item.page).label
    if item.group and item.group ~= title then title = title .. "  ·  " .. item.group end
    local last = out[#out]
    if not last or last[1] ~= title then
      last = { title, {} }
      out[#out + 1] = last
    end
    last[2][#last[2] + 1] = item
  end
  return out, #items, mine
end

local function paintPageHeader(page, count, mine)
  local head = ui.frame.pageHead
  local master = page and page.master
  local title, intro
  if page then
    title, intro = page.label, page.intro
  elseif ui.updatedOnly then
    title = "Changed by the guild"
    intro = count == 0 and "Nothing new." or "You had set these yourself. Keep yours, or accept the guild's."
  elseif mine then
    title, intro = "Changed by me", count == 0 and "You use the guild's settings everywhere." or plural(count, "setting") .. " you set differently from the guild."
  else
    title, intro = "Search", count == 0 and "No setting has that word." or plural(count, "setting") .. " found."
  end
  head.title:SetText(title)
  head.intro:SetText(intro)
  head.clearBtn:SetShown(page == nil)
  head.toggle:SetShown(master ~= nil)
  if master then
    local locked = not isModuleInstalled(master.requiresModule)
    head.toggle:SetEnabledState(not locked)
    head.toggle:SetValue(RF.Profile.Get(master.key) == true, true)
    head.toggle:SetOnChange(function(on) setToggle(master, on) end)
    paintProvenance(head, master, locked)
  else
    for _, part in ipairs({ head.resetBtn, head.prov, head.keepBtn, head.acceptBtn }) do
      part:Hide()
    end
  end
end

local function renderContent()
  local child = ui.frame.scrollWrap.child
  for _, row in ipairs(ui.rowPool) do row:Hide() end
  for _, group in ipairs(ui.groupPool) do
    group.title:Hide()
    group.box:Hide()
  end
  for _, btn in pairs(ui.actionButtons) do btn:Hide() end
  ui.frame.note:Hide()

  local page, groups, count, mine
  if isFiltered() then
    groups, count, mine = filteredGroups()
  else
    page = RF.Profile.GetPage(ui.page)
    groups = page.cards and {} or page.groups -- cards are its settings already
  end
  -- Drawn again, a page's own frame stays up: a click on it isn't lost.
  for id, frame in pairs(ui.content) do
    if not page or page.id ~= id then frame:Hide() end
  end
  paintPageHeader(page, count, mine)

  local y = -14
  local function paintContent()
    local content = CONTENT[page.id]
    local frame = content.paint(child)
    if not frame then return end
    ui.content[page.id] = frame
    frame:ClearAllPoints()
    frame:SetPoint("TOPLEFT", child, "TOPLEFT", 0, y)
    frame:Show()
    y = y - frame:GetHeight() - 14
  end
  if page then
    if CONTENT[page.id] and not CONTENT[page.id].below then paintContent() end
    local x = 0
    for _, entry in ipairs(page.actions or {}) do
      local btn = actionButton(child, entry[1])
      btn:SetVariant(entry.main and "accent" or "secondary")
      paintAction(btn, entry[1])
      btn:ClearAllPoints()
      btn:SetPoint("TOPLEFT", child, "TOPLEFT", x, y)
      btn:Show()
      x = x + btn:GetWidth() + 8
    end
    if x > 0 then y = y - 32 - 14 end
    local text, color = pageNote(page)
    if text then
      local note = ui.frame.note
      RF.Theme.StyleFontString(note, 13.5, color, "window")
      note:SetText(text)
      note:ClearAllPoints()
      note:SetPoint("TOPLEFT", child, "TOPLEFT", 0, y)
      note:Show()
      y = y - math.ceil(note:GetStringHeight()) - 14
    end
  end

  -- What a switched-off feature would do, still there to set up.
  local alpha = page and page.master and RF.Profile.Get(page.master.key) ~= true and 0.6 or 1
  local used = 0
  for g, entry in ipairs(groups) do
    local group = acquireGroup(child, g)
    group.title:ClearAllPoints()
    group.title:SetPoint("TOPLEFT", child, "TOPLEFT", 0, y)
    group.title:SetText(entry[1])
    group.title:SetAlpha(alpha)
    group.title:Show()
    y = y - 23
    group.box:ClearAllPoints()
    group.box:SetPoint("TOPLEFT", child, "TOPLEFT", 0, y)
    group.box:SetAlpha(alpha)
    group.box:Show()
    local top = y
    y = y - 1
    for i, item in ipairs(entry[2]) do
      used = used + 1
      local row = acquireRow(child, used)
      row:SetFrameLevel(group.box:GetFrameLevel() + 1)
      row:ClearAllPoints()
      row:SetPoint("TOPLEFT", child, "TOPLEFT", 1, y)
      row:SetWidth(CONTENT_W - 2)
      row:SetAlpha(alpha)
      y = y - paintRow(row, item, i == 1)
    end
    y = y - 1
    group.box:SetSize(CONTENT_W, top - y)
    y = y - 16
  end
  if page and CONTENT[page.id] and CONTENT[page.id].below then paintContent() end

  child:SetHeight(math.max(1, 4 - y))
  ui.frame.scrollWrap.UpdateScrollRange()
end

-- ---- Menu ------------------------------------------------------------------
-- Built once. Changing the page only repaints it, so nothing in it ever moves.

local function isPageOn(page)
  if not isModuleInstalled(page.requiresModule) then return false end
  if page.requiresModule == "QoL" and RF.Profile.Get("modules.QoL.enabled") ~= true then return false end
  return page.master == nil or RF.Profile.Get(page.master.key) == true
end

local function paintMenuButton(btn)
  local active = btn.page.id == ui.page and not isFiltered()
  local lit = active or btn._hovered
  local bg = RF.Theme.GetColor(active and "bgAccentBtn" or "bgCardHover")
  btn.bg:SetColorTexture(bg[1], bg[2], bg[3], lit and 1 or 0)
  btn.stripe:SetShown(active)
  local tint = RF.Theme.GetColor(active and "accentText" or "textSecondary")
  btn.icon:SetVertexColor(tint[1], tint[2], tint[3], 1)
  RF.Theme.StyleFontString(btn.label, 14, lit and "textPrimary" or "textSoft", "window")
  btn.tag:SetText(isPageOn(btn.page) and "" or "Off")
end

-- Tells the page you came to it. Whoever calls this draws it next.
local function pageOpened()
  local content = not isFiltered() and CONTENT[ui.page]
  if content and content.opened then
    ui.suppressFullRefresh = true
    content.opened()
    ui.suppressFullRefresh = false
  end
end

local function goTo(pageId)
  ui.page = pageId
  clearFilter()
  pageOpened()
  Settings.Refresh()
  ui.frame.scrollWrap.ScrollToTop()
end

local function buildMenu(sidebar)
  local buttons, section, y = {}, nil, -8
  for i, page in ipairs(RF.Profile.PAGES) do
    if page.section ~= section then
      section = page.section
      local head = sidebar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
      head:SetPoint("BOTTOMLEFT", sidebar, "TOPLEFT", 17, y - 19)
      RF.Theme.StyleFontString(head, 12.5, "textSecondary", "window")
      head:SetText(section)
      y = y - 22
    end
    local btn = CreateFrame("Button", nil, sidebar)
    btn:SetSize(MENU_W - 16, 26)
    btn:SetPoint("TOPLEFT", sidebar, "TOPLEFT", 8, y)
    btn.page = page
    btn.bg = btn:CreateTexture(nil, "BACKGROUND")
    btn.bg:SetAllPoints(btn)
    btn.stripe = btn:CreateTexture(nil, "OVERLAY")
    btn.stripe:SetWidth(2)
    btn.stripe:SetPoint("TOPLEFT", btn, "TOPLEFT", 0, 0)
    btn.stripe:SetPoint("BOTTOMLEFT", btn, "BOTTOMLEFT", 0, 0)
    local cy = RF.Theme.GetColor("accentCyan")
    btn.stripe:SetColorTexture(cy[1], cy[2], cy[3], 1)
    btn.icon = btn:CreateTexture(nil, "ARTWORK")
    btn.icon:SetSize(17, 17)
    btn.icon:SetPoint("LEFT", btn, "LEFT", 9, 0)
    RF.Theme.SetIcon(btn.icon, page.icon)
    btn.label = btn:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    btn.label:SetPoint("LEFT", btn, "LEFT", 35, 0)
    btn.label:SetWordWrap(false)
    RF.Theme.StyleFontString(btn.label, 14, "textSoft", "window")
    btn.label:SetText(page.label)
    btn.tag = btn:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    btn.tag:SetPoint("RIGHT", btn, "RIGHT", -9, 0)
    RF.Theme.StyleFontString(btn.tag, 12, "textSecondary", "window")
    btn:SetScript("OnEnter", function(self)
      self._hovered = true
      paintMenuButton(self)
    end)
    btn:SetScript("OnLeave", function(self)
      self._hovered = false
      paintMenuButton(self)
    end)
    btn:SetScript("OnHide", function(self) self._hovered = false end)
    btn:SetScript("OnClick", function()
      goTo(page.id)
    end)
    buttons[i] = btn
    y = y - 27
  end
  return buttons
end

-- ---- Window ----------------------------------------------------------------

-- Lead or assist can change while the page is open. The loot council says so with
-- LOOT_CHANGED on every change of the group.
local rosterWatch = {}

local function repaintBags()
  local btn = ui.actionButtons.lootBags
  if btn and btn:IsShown() then paintAction(btn, "lootBags") end
end

local function ensureWindow()
  if ui.frame or not RF.IsWoW then
    return
  end
  local W = RF.Widgets
  local f = W.CreateWindowShell({
    name = "RoomFortySettingsFrame",
    width = WINDOW_W,
    height = WINDOW_H,
    headerHeight = HEADER_H,
    title = "Toolkit",
    titleSize = 18,
    subtitleSize = 13,
    logoSize = 30,
    subtitle = "by Room Forty · v" .. RF.VERSION,
  })
  ui.frame = f
  f.rowPool, f.actions, f.content = ui.rowPool, ui.actionButtons, ui.content
  f:HookScript("OnShow", function() RF.RegisterCallback("LOOT_CHANGED", rosterWatch, repaintBags) end)
  f:HookScript("OnHide", function() RF.UnregisterCallback("LOOT_CHANGED", rosterWatch) end)

  f.syncPill = W.CreateSyncStatusPill(f.header, {
    height = 28, minWidth = 100, maxWidth = 190, fontSize = 13.5,
    tooltip = "What the guild changed, or how fresh the plan is.",
    onClick = function()
      if guildChanges() == 0 then return printSyncStatus() end
      local on = not ui.updatedOnly
      clearFilter()
      ui.updatedOnly = on
      Settings.Refresh()
      f.scrollWrap.ScrollToTop()
    end,
  })
  f.syncPill:SetPoint("RIGHT", f.closeBtn, "LEFT", -8, 0)

  f.overridesBtn = W.CreateButton(f.header, {
    width = 142,
    height = 28,
    fontSize = 13.5,
    tooltip = "Only what you set differently from the guild.",
    onClick = function()
      local on = not onlyMine()
      clearFilter()
      ui.overridesOnly = on
      Settings.Refresh()
      f.scrollWrap.ScrollToTop()
    end,
  })
  f.overridesBtn:SetPoint("RIGHT", f.syncPill, "LEFT", -8, 0)

  f.searchBox = W.CreateEditBox(f.header, {
    width = 220,
    height = 28,
    fontSize = 13.5,
    leftInset = 30,
    placeholder = "Search",
    showClear = true,
    onTextChanged = function(text)
      if text == ui.search then return end
      ui.search = text
      ui.overridesOnly, ui.updatedOnly = false, false
      Settings.Refresh()
      f.scrollWrap.ScrollToTop()
    end,
  })
  f.searchBox:SetPoint("RIGHT", f.overridesBtn, "LEFT", -8, 0)
  local glass = f.searchBox:CreateTexture(nil, "OVERLAY")
  glass:SetSize(15, 15)
  glass:SetPoint("LEFT", f.searchBox, "LEFT", 9, 0)
  RF.Theme.SetIcon(glass, "search")
  local soft = RF.Theme.GetColor("textSecondary")
  glass:SetVertexColor(soft[1], soft[2], soft[3], 1)

  local sidebar = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  sidebar:SetWidth(MENU_W)
  sidebar:SetPoint("TOPLEFT", f.body, "TOPLEFT", 0, 0)
  sidebar:SetPoint("BOTTOMLEFT", f.body, "BOTTOMLEFT", 0, 0)
  RF.Theme.ApplyBackdrop(sidebar, "bgSidebar", "borderHairline")
  f.sidebar = sidebar
  f.navButtons = buildMenu(sidebar)

  f.moveBtn = W.CreateButton(sidebar, {
    label = "Move on screen",
    width = MENU_W - 16,
    height = 32,
    fontSize = 14,
    variant = "accent",
    tooltip = "Shows everything on your screen with samples, to move and size it.",
    onClick = function() RF.Preview.Enter() end, -- in a fight it refuses, and this window stays
  })
  f.moveBtn:SetPoint("BOTTOMLEFT", sidebar, "BOTTOMLEFT", 8, 8)
  local arrows = f.moveBtn:CreateTexture(nil, "OVERLAY")
  arrows:SetSize(16, 16)
  arrows:SetPoint("RIGHT", f.moveBtn.label, "LEFT", -8, 0)
  RF.Theme.SetIcon(arrows, "move")
  local tint = RF.Theme.GetColor("accentText")
  arrows:SetVertexColor(tint[1], tint[2], tint[3], 1)

  local head = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  head:SetHeight(PAGE_HEAD_H)
  head:SetPoint("TOPLEFT", sidebar, "TOPRIGHT", 0, 0)
  head:SetPoint("TOPRIGHT", f.body, "TOPRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(head, "bgSidebar", "borderHairline")
  f.pageHead = head
  head.title = head:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  head.title:SetPoint("BOTTOMLEFT", head, "LEFT", 20, 1)
  RF.Theme.StyleFontString(head.title, 21, "textPrimary", "window")
  head.intro = head:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  head.intro:SetPoint("TOPLEFT", head, "LEFT", 20, -4)
  head.intro:SetPoint("RIGHT", head, "RIGHT", -16, 0)
  head.intro:SetJustifyH("LEFT")
  head.intro:SetWordWrap(false)
  RF.Theme.StyleFontString(head.intro, 13.5, "textSoft", "window")
  head.toggle = W.CreateToggleSwitch(head, { fontSize = 14 })
  head.toggle:SetPoint("RIGHT", head, "RIGHT", -16, 13)
  addProvenance(head, head)
  head.resetBtn:SetPoint("RIGHT", head.toggle, "LEFT", -8, 0)
  head.acceptBtn:ClearAllPoints()
  head.acceptBtn:SetPoint("RIGHT", head.toggle, "LEFT", -16, 0)
  head.keepBtn:SetPoint("RIGHT", head.acceptBtn, "LEFT", -6, 0)
  head.prov:SetPoint("RIGHT", head.keepBtn, "LEFT", -10, 0)
  head.clearBtn = W.CreateButton(head, {
    label = "Clear", width = 70, height = 28, fontSize = 13.5,
    onClick = function()
      clearFilter()
      Settings.Refresh()
    end,
  })
  head.clearBtn:SetPoint("RIGHT", head, "RIGHT", -16, 0)

  local well = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  well:SetPoint("TOPLEFT", head, "BOTTOMLEFT", 0, 0)
  well:SetPoint("BOTTOMRIGHT", f.body, "BOTTOMRIGHT", 0, 0)
  RF.Theme.ApplyBackdrop(well, "bgWell", "borderHairline")
  f.scrollWrap = W.CreateScrollContainer(well, {
    top = 2, bottom = 2, left = 20, right = 2, childWidth = CONTENT_W, fixedChildWidth = true, wheelStep = 50,
  })
  f.note = f.scrollWrap.child:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  f.note:SetWidth(CONTENT_W)
  f.note:SetJustifyH("LEFT")
  f.note:SetWordWrap(true)
end

--- Draws the page again. Every change of a setting or profile does this by itself
--- (SETTING_CHANGED, PROFILE_CHANGED).
function Settings.Refresh()
  if ui.suppressFullRefresh or not ui.frame or not ui.frame:IsShown() then
    return
  end
  -- Drawing hides the rows, and a hidden box saves what was typed: that comes first.
  ui.suppressFullRefresh = true
  for _, row in ipairs(ui.rowPool) do
    row.textInput:ClearFocus()
    row.slider.editBox:ClearFocus()
  end
  ui.suppressFullRefresh = false
  refreshSyncPill()
  refreshMineButton()
  for _, btn in ipairs(ui.frame.navButtons) do
    paintMenuButton(btn)
  end
  renderContent()
end

--- Makes room for Move on screen: hides the window and returns its page, or nil when it
--- wasn't open.
function Settings.StepAside()
  if not ui.frame or not ui.frame:IsShown() then return nil end
  ui.frame:Hide()
  return ui.page
end

--- Back after `StepAside`, as it was. A moment later: the Escape that ended Move on
--- screen would close it too. Not when a fight started in between.
function Settings.ComeBack()
  C_Timer.After(0, function()
    if RF.Preview.IsActive() or (type(InCombatLockdown) == "function" and InCombatLockdown()) then return end
    pageOpened()
    ui.frame:Show()
    Settings.Refresh()
  end)
end

--- Opens the window, on a page of `Profile.PAGES` if one is named.
function Settings.Open(page)
  ensureWindow()
  if not ui.frame then return end
  RF.Preview.Exit()
  ui.frame:GoHome()
  ui.frame:Show()
  if RF.Profile.GetPage(page) then
    goTo(page)
  else
    Settings.Refresh()
  end
end

function Settings.Toggle()
  ensureWindow()
  if not ui.frame then
    return
  end
  RF.Preview.Exit()
  local moved = ui.frame:GoHome()
  if ui.frame:IsShown() and not moved then
    ui.frame:Hide()
  else
    if not ui.frame:IsShown() then pageOpened() end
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
  elseif cmd == "lock" or ((cmd == "move" or cmd == "preview") and RF.IsCancelWord(rest)) then
    RF.Preview.Done()
  elseif cmd == "move" or cmd == "preview" then
    RF.Preview.Toggle()
  elseif cmd == "unlock" then
    RF.Preview.Enter()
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
  elseif cmd == "pace" then
    if RF.QoL and RF.QoL.Pace then
      RF.FireCallback("PACE_CMD", rest)
    else
      RF.Print("Pace needs a full WoW restart after the update.")
    end
  elseif cmd == "qol" then
    local sub, arg = string.match(rest or "", "^(%S+)%s*(.*)$")
    if string.lower(sub or "") == "test" then
      RF.FireCallback("QOL_TEST_NOTICE", arg)
    else
      Settings.Open("invites")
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
    RF.Print("Commands: /tk (settings) · /tk move · /tk test [cancel] · /tk qol [test [cancel]] · /tk ver · /tk status · /tk boss [id|next] · /tk timeline [test|boss [difficulty]] · /tk profile [name|spec <name>] · /tk push [clear] · /tk paste [clear] · /tk personal [test [cancel]|clear] · /tk pull [s|cancel] · /tk break [m|cancel] · /tk timers [on|off|test|check|stats] · /tk loot [on|off|test|open|answer|council|trades|bags|add] · /tk pace [test [cancel]] · /tk mute")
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
      and not RF.IsSecret(value) and string.lower(value) == word then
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
  for _, event in ipairs({ "SETTING_CHANGED", "PROFILE_CHANGED" }) do
    RF.RegisterCallback(event, Settings, function()
      RF.Theme.CheckWindowFont()
      Settings.Refresh()
    end)
  end
  RF.RegisterCallback("VERSION_CHECK_CHANGED", Settings, function()
    if ui.page == "version" and not ui.suppressFullRefresh and ui.frame and ui.frame:IsShown() and not isFiltered() then
      renderContent()
    end
  end)
  -- A test can start before the window exists, so its state is kept here.
  RF.RegisterCallback("LIVE_TEST_CHANGED", Settings, function(_, running)
    ui.liveTestRunning = running == true
    if ui.actionButtons.test then
      paintAction(ui.actionButtons.test, "test")
    end
  end)
end

return Settings
