-- [RoomForty_Reminders] The reminder editor's pick list (6.1b part c): the active
-- spells you know, read from your spellbook, or the potions, healthstones and
-- on-use gear you carry, filtered as you type. A click hands the id back. Nothing
-- is built before the first open.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Spellbook = {}
Reminders.TimelineSpellbook = Spellbook

local ROW_W, ROW_H = 292, 22

local w = {} -- our frames
local spells, onPick

-- The active spells you know now, by name: no passives and no other spec's.
local function read()
  local book = C_SpellBook
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player or 0
  local spellType = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.Spell or 1
  local out, seen = {}, {}
  for i = 1, book.GetNumSpellBookSkillLines() do
    local tab = book.GetSpellBookSkillLineInfo(i)
    if tab and not tab.shouldHide and (tab.offSpecID or 0) == 0 then
      for slot = tab.itemIndexOffset + 1, tab.itemIndexOffset + tab.numSpellBookItems do
        local item = book.GetSpellBookItemInfo(slot, bank)
        if item and item.itemType == spellType and not item.isPassive and not item.isOffSpec then
          local id, name = item.spellID or item.actionID, item.name
          if type(id) == "number" and type(name) == "string" and not RF.IsSecret(id) and not RF.IsSecret(name)
            and name ~= "" and not seen[id] then
            seen[id] = true
            out[#out + 1] = { id = id, name = name, icon = not RF.IsSecret(item.iconID) and item.iconID or nil }
          end
        end
      end
    end
  end
  table.sort(out, function(a, b)
    if a.name ~= b.name then
      return a.name < b.name
    end
    return a.id < b.id
  end)
  return out
end

--- The list to offer, or nil when there is none or the API surprised us.
function Spellbook.Read()
  if not C_SpellBook then
    return nil
  end
  local ok, list = pcall(read)
  return ok and #list > 0 and list or nil
end

local HEALTHSTONE = 5512
local CONSUMABLE = 0 -- the item class of potions, healthstones, food and flasks

local function readItems()
  local out, seen = {}, {}
  local function add(id, icon, name)
    if type(id) ~= "number" or RF.IsSecret(id) or seen[id] then
      return
    end
    seen[id] = true
    if type(name) ~= "string" or RF.IsSecret(name) or name == "" then
      name = Reminders.PlanMerge.ItemName(id)
    end
    out[#out + 1] = { id = id, name = name, icon = icon and not RF.IsSecret(icon) and icon or RF.Theme.ItemIcon(id) }
  end
  -- Only what can be used: it has a spell.
  local function usable(id)
    return id and not RF.IsSecret(id) and C_Item.GetItemSpell(id) ~= nil
  end
  add(HEALTHSTONE) -- always: the warlock hands it out later
  for bag = 0, (NUM_BAG_SLOTS or 4) do
    for slot = 1, (C_Container.GetContainerNumSlots(bag) or 0) do
      local info = C_Container.GetContainerItemInfo(bag, slot)
      local id = info and info.itemID
      if usable(id) and select(6, C_Item.GetItemInfoInstant(id)) == CONSUMABLE then
        add(id, info.iconFileID, info.itemName)
      end
    end
  end
  for slot = 1, 19 do
    local id = GetInventoryItemID("player", slot)
    if usable(id) then
      add(id)
    end
  end
  table.sort(out, function(a, b)
    if a.name ~= b.name then
      return a.name < b.name
    end
    return a.id < b.id
  end)
  return out
end

--- What you carry that a reminder can be about. A healthstone at the least.
function Spellbook.ReadItems()
  local ok, list = pcall(readItems)
  if ok then
    return list
  end
  return { { id = HEALTHSTONE, name = (Reminders.PlanMerge.ItemName(HEALTHSTONE)), icon = RF.Theme.ItemIcon(HEALTHSTONE) } }
end

function Spellbook.IsShown()
  return w.picker ~= nil and w.picker:IsShown()
end

function Spellbook.ClearFocus()
  if w.filter then
    w.filter:ClearFocus()
  end
end

--- Close the list and give the keyboard back.
function Spellbook.Hide()
  Spellbook.ClearFocus()
  if Spellbook.IsShown() then
    w.picker:Hide()
    RF.Widgets.PopDialog(w.picker)
  end
end

--- Another dialog opened: Escape still closes the open list first.
function Spellbook.Retop()
  if Spellbook.IsShown() then
    RF.Widgets.PushDialog(w.picker)
  end
end

local function row(i)
  local r = w.spellRows[i]
  if not r then
    r = CreateFrame("Button", nil, w.spellScroll.child)
    r:SetSize(ROW_W, ROW_H)
    r:SetPoint("TOPLEFT", w.spellScroll.child, "TOPLEFT", 0, -(i - 1) * ROW_H)
    local hover = r:CreateTexture(nil, "BACKGROUND")
    hover:SetAllPoints(r)
    local c = RF.Theme.GetColor("bgCardHover")
    hover:SetColorTexture(c[1], c[2], c[3], c[4] or 1)
    hover:Hide()
    r.icon = r:CreateTexture(nil, "ARTWORK")
    r.icon:SetSize(18, 18)
    r.icon:SetPoint("LEFT", r, "LEFT", 2, 0)
    r.text = r:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    RF.Theme.StyleFontString(r.text, 11.5, "textPrimary", "window")
    r.text:SetPoint("LEFT", r, "LEFT", 26, 0)
    r:SetScript("OnEnter", function()
      hover:Show()
    end)
    r:SetScript("OnLeave", function()
      hover:Hide()
    end)
    r:SetScript("OnClick", function(self)
      Spellbook.Hide()
      onPick(self.id)
    end)
    w.spellRows[i] = r
  end
  return r
end

local function fill()
  local needle = string.lower(RF.Trim(w.filter:GetText() or ""))
  local n = 0
  for i = 1, #(spells or {}) do
    local spell = spells[i]
    if needle == "" or string.find(string.lower(spell.name), needle, 1, true)
      or string.find(tostring(spell.id), needle, 1, true) then
      n = n + 1
      local r = row(n)
      r.id = spell.id
      r.icon:SetTexture(spell.icon)
      r.text:SetText(spell.name)
      r:Show()
    end
  end
  for i = n + 1, #w.spellRows do
    w.spellRows[i]:Hide()
  end
  w.noSpells:SetText(n == 0 and "Nothing matches." or "")
  w.spellScroll.child:SetHeight(math.max(10, n * ROW_H))
  w.spellScroll.UpdateScrollRange()
  w.spellScroll.ScrollToTop()
end

local function build(parent, top)
  local picker = CreateFrame("Frame", "RoomFortyReminderSpellbook", parent, "BackdropTemplate")
  picker:SetSize(318, 300)
  picker:SetPoint("TOPRIGHT", parent, "TOPRIGHT", -8, -top)
  picker:SetFrameLevel(parent:GetFrameLevel() + 30)
  picker:EnableMouse(true)
  RF.Theme.ApplyGlassFrame(picker, "bgShell", { hairlineKey = "accentCyan" })
  picker:Hide()
  w.picker = picker
  w.filter = RF.Widgets.CreateEditBox(picker, { width = 302, height = 24, placeholder = "Filter your spells", onTextChanged = fill })
  w.filter:SetPoint("TOPLEFT", picker, "TOPLEFT", 8, -8)
  w.spellScroll = RF.Widgets.CreateScrollContainer(picker, { top = 38, bottom = 6, left = 8, right = 6, childWidth = ROW_W, fixedChildWidth = true })
  w.spellRows = {}
  w.noSpells = picker:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(w.noSpells, 11, "textMuted", "window")
  w.noSpells:SetPoint("TOPLEFT", picker, "TOPLEFT", 12, -44)
  -- Escape hides it from the dialog stack.
  picker:SetScript("OnHide", function(self)
    if not self:IsShown() then
      w.filter:ClearFocus()
      RF.Widgets.PopDialog(self)
    end
  end)
end

--- Show `list` over `parent`, `top` down from its top right, or close it when it
--- is open. `pick(id)` gets the one clicked; `placeholder` is the filter's.
function Spellbook.Toggle(parent, top, list, pick, placeholder)
  if Spellbook.IsShown() then
    Spellbook.Hide()
    return
  end
  if not w.picker then
    build(parent, top)
  end
  spells, onPick = list, pick
  w.filter.placeholder:SetText(placeholder or "Filter")
  w.filter:SetText("")
  w.picker:Show()
  RF.Widgets.PushDialog(w.picker)
  fill()
end

function Spellbook.Frames()
  return w
end

return Spellbook
