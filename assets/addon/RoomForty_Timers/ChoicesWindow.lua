-- [RoomForty_Timers] `/tk timers bosses`: pick a boss, set what each ability does.
-- Works with the module off, and in combat (the game side applies after the fight).

local RF = _G.RoomForty
local Timers = RF.Timers
local Window = {}
Timers.ChoicesWindow = Window

local WIDTH, HEIGHT, LIST_W = 820, 580, 232
local ROW_H, PANEL_H = 32, 286
local DIFFICULTIES = { { 17, "LFR" }, { 14, "Normal" }, { 15, "Heroic" }, { 16, "Mythic" } }
local UNKNOWN_REASON = "Works once we have logged this boss a few times."
local COLORS = {
  { "red", "Red", 0.97, 0.27, 0.27 }, { "orange", "Orange", 1, 0.55, 0.1 },
  { "yellow", "Yellow", 0.98, 0.85, 0.15 }, { "green", "Green", 0.2, 0.83, 0.4 },
  { "blue", "Blue", 0.25, 0.55, 1 }, { "purple", "Purple", 0.68, 0.4, 0.95 },
  { "pink", "Pink", 0.98, 0.45, 0.75 }, { "white", "White", 1, 1, 1 },
}
local BIG_TEXT = { { "default", "When Blizzard says dangerous" }, { "always", "Always" }, { "never", "Never" } }
local SOUNDS = {
  { "soundWarn", "Sound at the warning" },
  { "soundSoon", "Sound near the end" },
  { "soundCast", "Sound at the cast" },
}

local ui = nil
local state = { boss = nil, open = nil, showNever = false, armed = false }

local function inCombat()
  return type(InCombatLockdown) == "function" and InCombatLockdown() == true
end

local function text(parent, size, color)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color or "textPrimary", "window")
  fs:SetJustifyH("LEFT")
  return fs
end

local function at(region, parent, x, y, width)
  region:ClearAllPoints()
  region:SetPoint("TOPLEFT", parent, "TOPLEFT", x, -y)
  if width then region:SetWidth(width) end
end

local function tooltip(row)
  row:SetScript("OnEnter", function(self)
    local tip = _G.GameTooltip
    if not tip or not self.spellId or type(tip.SetSpellByID) ~= "function" then return end
    tip:SetOwner(self, "ANCHOR_RIGHT")
    if pcall(tip.SetSpellByID, tip, self.spellId) then tip:Show() end
  end)
  row:SetScript("OnLeave", function()
    if _G.GameTooltip then _G.GameTooltip:Hide() end
  end)
end

-- ---- Values -----------------------------------------------------------------

local function colorKey(color)
  if type(color) ~= "table" then return "default" end
  for _, c in ipairs(COLORS) do
    if color.r == c[3] and color.g == c[4] and color.b == c[5] then return c[1] end
  end
  return "custom"
end

local function colorOptions(current)
  local out = { { "default", "Blizzard's color" } }
  for _, c in ipairs(COLORS) do
    out[#out + 1] = { c[1], string.format("|cff%02x%02x%02x%s|r", c[3] * 255, c[4] * 255, c[5] * 255, c[2]) }
  end
  if current == "custom" then out[#out + 1] = { "custom", "Custom" } end
  return out
end

-- File sounds only: Blizzard can't play the game's built-in ones for a timer.
local function soundOptions(current)
  local out, found = { { "", "None" } }, current == ""
  for _, option in ipairs(RF.Theme.SoundOptions()) do
    local file, isKit = RF.Theme.FetchSound(option[1])
    if file and not isKit then
      out[#out + 1] = option
      found = found or option[1] == current
    end
  end
  if not found then out[#out + 1] = { current, current .. " (missing)" } end
  return out
end

-- ---- Changes ----------------------------------------------------------------

-- The reset's second click is for right after the first, not for after other work.
local function disarm()
  state.armed = false
end

local function change(field, value)
  local ability = ui.panel.ability
  if not ability then return end
  disarm()
  local ok, reason = Timers.Abilities.Set(state.boss, ability, field, value)
  if not ok then RF.PrintError(reason) end
  Window.Refresh()
end

local function commitName()
  local panel = ui.panel
  local ability = panel.nameFor
  if not ability or not ability.known then return end
  disarm()
  local typed = RF.Trim(panel.name:GetText() or "")
  if typed == (Timers.Abilities.Value(state.boss, ability, "name") or "") then return end
  local ok, reason = Timers.Abilities.Set(state.boss, ability, "name", typed ~= "" and typed or nil)
  if not ok then RF.PrintError(reason) end
  Window.Refresh()
end

-- Leaving a row or boss: the typed name is saved first, to the ability it was typed for.
local function leaveName()
  if ui and ui.panel.name:HasFocus() then ui.panel.name:ClearFocus() end
end

-- ---- The options under an open ability ---------------------------------------

local function label(panel, y, words)
  local fs = text(panel, 12.5, "textSecondary")
  at(fs, panel, 14, y + 8) -- in line with the middle of its control
  fs:SetText(words)
  return fs
end

local function buildPanel(parent)
  local panel = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  panel:SetHeight(PANEL_H)
  RF.Theme.ApplyBackdrop(panel, "bgWell", "borderHairline")

  label(panel, 7, "Bar")
  panel.bar = RF.Widgets.CreateToggleSwitch(panel, { onChange = function(on) change("bar", on) end })
  at(panel.bar, panel, 170, 8)
  local msg = text(panel, 12.5, "textSecondary")
  at(msg, panel, 280, 14)
  msg:SetText("Warning message")
  panel.message = RF.Widgets.CreateToggleSwitch(panel, { onChange = function(on) change("message", on) end })
  at(panel.message, panel, 400, 8)

  label(panel, 36, "Big text")
  panel.big = RF.Widgets.CreateDropdown(panel, { width = 220, options = BIG_TEXT, onChange = function(v)
    if v == "default" then
      change("emphasize", nil)
    else
      change("emphasize", v == "always")
    end
  end })
  at(panel.big, panel, 170, 38)

  label(panel, 66, "Color")
  panel.color = RF.Widgets.CreateDropdown(panel, { width = 220, onChange = function(v)
    if v == "custom" then return end
    for _, c in ipairs(COLORS) do
      if c[1] == v then return change("color", { r = c[3], g = c[4], b = c[5] }) end
    end
    change("color", nil)
  end })
  at(panel.color, panel, 170, 68)

  panel.sounds = {}
  for i, sound in ipairs(SOUNDS) do
    local field, y = sound[1], 66 + i * 30
    label(panel, y, sound[2])
    local drop = RF.Widgets.CreateDropdown(panel, { width = 220, menuWidth = 300, onChange = function(v)
      change(field, v ~= "" and v or nil)
    end })
    at(drop, panel, 170, y + 2)
    local play = RF.Widgets.CreateButton(panel, { label = "Play", width = 48, height = 24, onClick = function()
      local file, isKit = RF.Theme.FetchSound(drop:GetValue())
      if file and not isKit and not RF.Audio.PlayFile(file) then
        RF.Print("Nothing played: sound is off in /tk settings.")
      end
    end })
    at(play, panel, 398, y + 3)
    panel.sounds[field] = { drop = drop, play = play }
  end

  label(panel, 186, "Countdown")
  panel.countdown = RF.Widgets.CreateToggleSwitch(panel, { onChange = function(on) change("countdown", on or nil) end })
  at(panel.countdown, panel, 170, 188)

  label(panel, 216, "Own name")
  panel.name = RF.Widgets.CreateEditBox(panel, {
    width = 220, placeholder = "Blizzard's name",
    onEscape = function(box)
      box:SetText(panel.nameFor and Timers.Abilities.Value(state.boss, panel.nameFor, "name") or "")
    end,
  })
  at(panel.name, panel, 170, 218)
  panel.name:HookScript("OnEditFocusLost", commitName)

  panel.reason = text(panel, 11.5, "statusAmber")
  at(panel.reason, panel, 14, 252, 380)
  panel.reset = RF.Widgets.CreateButton(panel, { label = "Reset", width = 64, height = 24, onClick = function()
    if not panel.ability then return end
    disarm()
    -- Not through leaveName: a half-typed name must not come back after the reset.
    panel.nameFor = nil
    panel.name:ClearFocus()
    Timers.Abilities.Clear(state.boss, panel.ability)
    Window.Refresh()
  end })
  at(panel.reset, panel, 440, 244)
  panel:Hide()
  return panel
end

local function fillPanel(ability)
  local panel, A, boss = ui.panel, Timers.Abilities, state.boss
  panel.ability = ability
  panel.bar:SetValue(A.Value(boss, ability, "bar") ~= false, true)
  panel.message:SetValue(A.Value(boss, ability, "message") ~= false, true)
  local big = A.Value(boss, ability, "emphasize")
  panel.big:SetValue(big == true and "always" or big == false and "never" or "default", true)
  local color = colorKey(A.Value(boss, ability, "color"))
  panel.color:SetOptions(colorOptions(color))
  panel.color:SetValue(color, true)
  for field, sound in pairs(panel.sounds) do
    local value = A.Value(boss, ability, field) or ""
    if RF.Sounds then value = RF.Sounds.Listed(value) end
    sound.drop:SetOptions(soundOptions(value))
    sound.drop:SetValue(value, true)
    sound.play:SetEnabledState(value ~= "")
  end

  local known = ability.known == true
  panel.countdown:SetValue(A.Value(boss, ability, "countdown") == true, true)
  panel.countdown:SetEnabledState(known)
  -- Don't overwrite what is being typed.
  if panel.nameFor ~= ability or not panel.name:HasFocus() then
    panel.nameFor = ability
    panel.name:SetText(A.Value(boss, ability, "name") or "")
  end
  panel.name:EnableMouse(known)
  if type(panel.name.SetEnabled) == "function" then panel.name:SetEnabled(known) end
  panel.name:SetAlpha(known and 1 or 0.45)
  panel.reason:SetText(known and "" or ("Countdown and own name: " .. UNKNOWN_REASON))
  panel.reset:SetEnabledState(A.HasChoice(boss, ability))
end

-- ---- Rows -------------------------------------------------------------------

local function stateWords(ability)
  local A, boss, words = Timers.Abilities, state.boss, {}
  local function add(word) words[#words + 1] = word end
  local color = A.Value(boss, ability, "color")
  if color then add(string.format("|cff%02x%02x%02x#|r", color.r * 255, color.g * 255, color.b * 255)) end
  if A.Value(boss, ability, "bar") == false then add("bar off") end
  local big = A.Value(boss, ability, "emphasize")
  if big ~= nil then add(big and "big text" or "no big text") end
  if A.Value(boss, ability, "message") == false then add("no message") end
  if A.Value(boss, ability, "soundWarn") or A.Value(boss, ability, "soundSoon")
    or A.Value(boss, ability, "soundCast") then
    add("sound")
  end
  if A.Value(boss, ability, "countdown") then add("countdown") end
  if A.Value(boss, ability, "name") then add("renamed") end
  return table.concat(words, " · ")
end

local function abilityRow(i)
  local row = ui.rows[i]
  if row then return row end
  row = CreateFrame("Button", nil, ui.right.child, "BackdropTemplate")
  row:SetHeight(ROW_H)
  row.icon = row:CreateTexture(nil, "ARTWORK")
  row.icon:SetSize(22, 22)
  row.icon:SetPoint("LEFT", row, "LEFT", 8, 0)
  row.name = text(row, 13)
  row.name:SetPoint("LEFT", row.icon, "RIGHT", 8, 0)
  row.name:SetWidth(220)
  row.name:SetWordWrap(false)
  row.tags = text(row, 11.5, "textMuted")
  row.tags:SetPoint("LEFT", row.name, "RIGHT", 8, 0)
  row.tags:SetPoint("RIGHT", row, "RIGHT", -8, 0)
  row.tags:SetWordWrap(false)
  tooltip(row)
  row:SetScript("OnClick", function(self)
    if not self.ability.timed then return end
    disarm()
    leaveName()
    state.open = state.open ~= self.spellId and self.spellId or nil
    Window.Refresh()
  end)
  -- Only the rows that never get a timer use this.
  row.reset = RF.Widgets.CreateButton(row, { label = "Reset", width = 52, height = 20, fontSize = 11.5,
    onClick = function()
      disarm()
      Timers.Abilities.Clear(state.boss, row.ability)
      Window.Refresh()
    end })
  row.reset:SetPoint("RIGHT", row, "RIGHT", -8, 0)
  ui.rows[i] = row
  return row
end

local function placeRow(i, ability, y)
  local row = abilityRow(i)
  row.ability, row.spellId = ability, ability.spellId
  row:ClearAllPoints()
  row:SetPoint("TOPLEFT", ui.right.child, "TOPLEFT", 8, -y)
  row:SetPoint("TOPRIGHT", ui.right.child, "TOPRIGHT", -8, -y)
  RF.Theme.ApplyBackdrop(row, state.open == ability.spellId and "bgCardHover" or "bgCard", "borderHairline")
  row.icon:SetTexture(ability.icon)
  row.name:SetText(ability.name)
  row.tags:SetText(ability.timed and stateWords(ability) or "")
  if not ability.timed and Timers.Abilities.HasChoice(state.boss, ability) then
    row.reset:Show()
  else
    row.reset:Hide()
  end
  row:Show()
  return y + ROW_H + 4
end

local function statsText(encounterId)
  local lines = {}
  for _, difficulty in ipairs(DIFFICULTIES) do
    local s = Timers.Results and Timers.Results.Get(encounterId, difficulty[1])
    if s then
      lines[#lines + 1] = string.format("%s: kills %d, wipes %d%s", difficulty[2], s.kills or 0, s.wipes or 0,
        s.best and (", best " .. Timers.Results.Clock(s.best)) or "")
    end
  end
  return #lines > 0 and table.concat(lines, "\n") or "No pulls yet.", math.max(1, #lines)
end

local function renderBoss(name)
  local child = ui.right.child
  for _, row in ipairs(ui.rows) do row:Hide() end
  if not state.boss then
    ui.panel:Hide()
    ui.title:SetText("No bosses yet")
    ui.stats:SetText("Close the Adventure Guide, leave combat, then open this again.")
    ui.resetBoss:Hide()
    ui.neverButton:Hide()
    child:SetHeight(80)
    ui.right.UpdateScrollRange()
    return false
  end

  ui.title:SetText(name)
  local words, lineCount = statsText(state.boss)
  ui.stats:SetText(words)
  ui.resetBoss:Show()
  ui.resetBoss:SetLabel(state.armed and "Click again to reset all" or "Reset this boss")

  local list, listKnown = Timers.Abilities.For(state.boss)
  local y, n, never, opened = 40 + lineCount * 15, 0, {}, false
  for _, ability in ipairs(list) do
    if ability.timed then
      n = n + 1
      y = placeRow(n, ability, y)
      if state.open == ability.spellId then
        at(ui.panel, child, 8, y - 4)
        ui.panel:SetPoint("TOPRIGHT", child, "TOPRIGHT", -8, -(y - 4))
        fillPanel(ability)
        -- Not hidden and shown again: that would drop a name being typed.
        ui.panel:Show()
        opened = true
        y = y + PANEL_H
      end
    else
      never[#never + 1] = ability
    end
  end
  if not opened then ui.panel:Hide() end
  if #list == 0 then
    ui.empty:SetText("No abilities found for this boss yet.")
    at(ui.empty, child, 12, y)
    ui.empty:Show()
    y = y + 24
  else
    ui.empty:Hide()
  end
  if #never > 0 then
    at(ui.neverButton, child, 8, y + 8)
    ui.neverButton:SetLabel((state.showNever and "Hide" or "Show") .. ": Never on a timer (" .. #never .. ")")
    ui.neverButton:Show()
    y = y + 40
    for i = 1, state.showNever and #never or 0 do
      n = n + 1
      y = placeRow(n, never[i], y)
    end
  else
    ui.neverButton:Hide()
  end
  child:SetHeight(y + 12)
  ui.right.UpdateScrollRange()
  return listKnown
end

-- ---- The window -------------------------------------------------------------

local function renderList(raids)
  local child, y, headers, buttons = ui.left.child, 6, 0, 0
  for _, fs in ipairs(ui.headers) do fs:Hide() end
  for _, b in ipairs(ui.bosses) do b:Hide() end
  local selected = nil
  for _, raid in ipairs(raids) do
    headers = headers + 1
    local head = ui.headers[headers] or text(child, 11.5, "textMuted")
    ui.headers[headers] = head
    at(head, child, 8, y + 4, LIST_W - 24)
    head:SetText(raid.name)
    head:Show()
    y = y + 22
    for _, boss in ipairs(raid.bosses) do
      buttons = buttons + 1
      local b = ui.bosses[buttons]
      if not b then
        b = RF.Widgets.CreateButton(child, { width = LIST_W - 24, height = 24, fontSize = 12.5, variant = "ghost", fixed = true, justify = "LEFT",
          onClick = function(self) Window.Select(self.encounterId) end })
        ui.bosses[buttons] = b
      end
      b.encounterId = boss.encounterId
      b:SetLabel(boss.name)
      b:SetActiveState(boss.encounterId == state.boss)
      at(b, child, 6, y)
      b:Show()
      if boss.encounterId == state.boss then selected = boss end
      y = y + 26
    end
  end
  child:SetHeight(y + 8)
  ui.left.UpdateScrollRange()
  return selected
end

local function renderNotices(listKnown)
  local lines = {}
  local on = Timers.IsOn()
  if not on then lines[#lines + 1] = "Boss timers are off." end
  if Timers.HasBossMod() then
    lines[#lines + 1] = "BigWigs or DBM is on: colors, sounds and hiding wait until it's off."
  end
  if inCombat() then lines[#lines + 1] = "You are in combat: changes apply after the fight." end
  if state.boss and not listKnown then
    lines[#lines + 1] = "Blizzard's timer list isn't there yet, so every ability is listed."
  end
  ui.notice:SetText(table.concat(lines, "\n"))
  if on then ui.turnOn:Hide() else ui.turnOn:Show() end
  ui.notices:SetHeight(#lines > 0 and #lines * 16 + 14 or 1)
end

function Window.Refresh()
  if not ui or not ui.frame:IsShown() then return end
  local raids = Timers.Abilities.Raids()
  if not state.boss and raids[1] then state.boss = raids[1].bosses[1].encounterId end
  local selected = renderList(raids)
  local listKnown = renderBoss(selected and selected.name or ("Boss " .. tostring(state.boss)))
  renderNotices(listKnown)
end

function Window.Select(encounterId)
  leaveName()
  state.boss, state.open, state.showNever, state.armed = encounterId, nil, false, false
  if ui then ui.right.ScrollToTop() end
  Window.Refresh()
end

local function build()
  local f = RF.Widgets.CreateWindowShell({
    name = "RoomFortyTimerChoicesFrame", width = WIDTH, height = HEIGHT,
    title = "Bosses and abilities", subtitle = "Boss timers",
    onClose = function()
      RF.Widgets.CloseAllDropdowns()
      leaveName()
      state.armed = false
    end,
  })
  ui = { frame = f, rows = {}, headers = {}, bosses = {} }

  local notices = CreateFrame("Frame", nil, f.body)
  notices:SetPoint("TOPLEFT", f.body, "TOPLEFT", 0, 0)
  notices:SetPoint("TOPRIGHT", f.body, "TOPRIGHT", 0, 0)
  notices:SetHeight(1)
  ui.notices = notices
  ui.notice = text(notices, 12.5, "statusAmber")
  at(ui.notice, notices, 12, 7, WIDTH - 180)
  ui.turnOn = RF.Widgets.CreateButton(notices, { label = "Turn them on", width = 108, height = 24, variant = "accent",
    onClick = function() RF.SetModuleEnabled("Timers", true) end })
  ui.turnOn:SetPoint("TOPRIGHT", notices, "TOPRIGHT", -12, -4)

  local left = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
  left:SetWidth(LIST_W)
  left:SetPoint("TOPLEFT", notices, "BOTTOMLEFT", 0, 0)
  left:SetPoint("BOTTOMLEFT", f.body, "BOTTOMLEFT", 0, 0)
  RF.Theme.ApplyBackdrop(left, "bgSidebar", "borderHairline")
  ui.left = RF.Widgets.CreateScrollContainer(left, { top = 2, bottom = 2, left = 2, right = 2, childWidth = LIST_W - 14,
    fixedChildWidth = true })

  local right = CreateFrame("Frame", nil, f.body)
  right:SetPoint("TOPLEFT", left, "TOPRIGHT", 0, 0)
  right:SetPoint("BOTTOMRIGHT", f.body, "BOTTOMRIGHT", 0, 0)
  ui.right = RF.Widgets.CreateScrollContainer(right, { top = 2, bottom = 2, left = 2, right = 2,
    childWidth = WIDTH - LIST_W - 20 })

  local child = ui.right.child
  ui.title = text(child, 15)
  at(ui.title, child, 10, 10, 340)
  ui.stats = text(child, 12, "textSecondary")
  at(ui.stats, child, 10, 32, 340)
  ui.empty = text(child, 12.5, "textMuted")
  ui.resetBoss = RF.Widgets.CreateButton(child, { width = 160, height = 24, variant = "danger", onClick = function()
    if not state.armed then
      state.armed = true
    else
      state.armed = false
      ui.panel.nameFor = nil
      ui.panel.name:ClearFocus()
      Timers.Choices.Reset(state.boss)
    end
    Window.Refresh()
  end })
  ui.resetBoss:SetPoint("TOPRIGHT", child, "TOPRIGHT", -8, -10)
  ui.neverButton = RF.Widgets.CreateButton(child, { width = 240, height = 24, variant = "ghost", onClick = function()
    disarm()
    state.showNever = not state.showNever
    Window.Refresh()
  end })
  ui.panel = buildPanel(child)

  local events = CreateFrame("Frame")
  events:SetScript("OnEvent", function() Window.Refresh() end)
  events:RegisterEvent("PLAYER_REGEN_DISABLED")
  events:RegisterEvent("PLAYER_REGEN_ENABLED")
end

function Window.Open(encounterId)
  if not RF.IsWoW then return end
  if not ui then build() end
  ui.frame:GoHome()
  ui.frame:Show()
  ui.frame:Raise() -- over `/tk` when opened from there
  if encounterId then
    Window.Select(encounterId)
  else
    Window.Refresh()
  end
end

function Window.Get()
  return ui, state
end

local function refresh() Window.Refresh() end
RF.RegisterCallback("MODULE_TOGGLED", Window, refresh)
RF.RegisterCallback("PROFILE_CHANGED", Window, function()
  disarm()
  if ui then ui.panel.nameFor = nil end -- never carry a typed name to another profile
  Timers.Abilities.Forget()
  Window.Refresh()
end)
RF.RegisterCallback("TIMERS_RESULT", Window, refresh)
RF.RegisterCallback("TIMERS_CHOICES", Window, function(_, encounterId) Window.Open(encounterId) end)
