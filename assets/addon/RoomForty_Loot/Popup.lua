-- [RoomForty_Loot] The raider's popup: every drop you can use, one click each.
-- It hides for a fight, never takes the keyboard outside its note box, and
-- builds nothing until there is something to show.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup
local Session = Loot.Session
local Items = Loot.Items

local Popup = {}
Loot.Popup = Popup

Popup.ANSWER_SECONDS = 300
Popup.WON_SECONDS = 60
Popup.OPEN_SECONDS = 24 * 3600 -- how far back the command looks
Popup.NOTE_CHARS = 60

local WIDTH, HEADER_H, BAR_H, FOOTER_H = 480, 44, 3, 44
local CARD_W, CARD_PAD, INNER_W = 452, 10, 432
local BUTTON_H, BUTTON_GAP, NOTE_W = 30, 5, 32
local MAX_HEIGHT = 668
local ANCHOR = { point = "TOPLEFT", relPoint = "CENTER", x = 260, y = 320 }

local open = false -- we mean to be on screen
local manual = false -- opened by /tk loot answer: the clock doesn't close it
local onScreen = false -- our own Show, so /tk unlock's or a fight's Hide isn't read as the raider's
local encounter, resumeAt = false, 0
local queued, ticking, asked = false, false, false -- asked: the command came mid-fight
local retrying = false
local comeBack = false -- a fight hid a note not yet sent
local drafts, noteOpen, editing = {}, {}, {} -- by item key: typed text, box shown, card reopened
local firstSeen = {} -- stamps ahead of our clock: when we first saw each
local showOthers = false
local ui = nil

local schedule

-- ---- What to list (no frames) ----------------------------------------------

--- What the raider closed the popup on: sid -> { [i] = "ask again" stamp seen, or 0 }.
local function wishlistRank(me, itemId)
  local data = RF.GetData()
  local chars = data and type(data.loot) == "table" and data.loot.chars
  if type(chars) ~= "table" then return nil end
  for _, c in pairs(chars) do
    if type(c) == "table" and c.key == me and type(c.wishlist) == "table" then
      local wish = c.wishlist[itemId] or c.wishlist[tostring(itemId)]
      return type(wish) == "table" and tonumber(wish.rank) or false
    end
  end
  return nil -- no wishlist data for us: say nothing rather than "not on it"
end

--- A stamp's server time, or for one ahead of our clock the time we first saw it.
local function notAhead(key, at, now)
  key = key .. ":" .. at
  if not firstSeen[key] and at > now then firstSeen[key] = now end
  return math.min(at, firstSeen[key] or at)
end

--- What a card shows about one item. `test` items are made up, so the game never
--- loads them: name them ourselves and let everyone answer.
local function describe(s, i, class)
  local item = s.items[i]
  local d = Items.Describe(item.l)
  local token = (d.token or item.token) and true or false
  local made = s.x and not d.loaded
  local name = made and (token and "Test token " or "Test item ") .. i or d.name
  return d, token, name, made or Items.CanUse(item.l, class)
end

local function itemEntry(s, i, me, now)
  local item = s.items[i]
  local state = Session.State(s, i)
  if state == "skip" then return nil end
  local wonAt, awarded = nil, 0
  for copy = 1, item.c do
    local winner = Session.Winner(s, i, copy)
    if winner then awarded = awarded + 1 end
    if winner == me then
      wonAt = math.max(wonAt or 0, notAhead(s.id .. ":" .. i .. ":won", item.awards[copy].q / 1000, now))
    end
  end
  if wonAt then
    if now - wonAt > Popup.WON_SECONDS then return nil end
  elseif state == "done" or awarded >= item.c then
    return nil
  end
  -- Asking again gives a fresh answer time, or nobody would see it after 5 minutes.
  local start = notAhead(s.id .. ":" .. i, math.max(s.t, item.again and item.again.q / 1000 or 0), now)
  local answer, old = Session.Answer(s, i, me), item.answers[me]
  return {
    key = s.id .. ":" .. i, sid = s.id, i = i, s = s, copies = item.c, l = item.l,
    answer = answer, won = wonAt ~= nil,
    oldNote = not answer and old and old.n or nil, -- asked again: still theirs to resend
    askedAgain = item.again ~= nil, againQ = item.again and item.again.q or 0,
    deadline = start + Popup.ANSWER_SECONDS,
  }
end

--- The list as data: `{ rows, others, pending, otherCopies, deadline }`. With
--- `everything`, items past their answer time are listed too, up to a day old.
function Popup.Collect(everything)
  local me, class, now = RF.GetPlayerKey(), Items.MyClass(), RF.ServerTime()
  local enabled = Loot.IsEnabled()
  local sessions = {}
  for _, s in pairs(Loot.Sessions()) do
    local wanted = enabled
    if s.x then wanted = everything or Loot.MayPopUp(s) end
    if wanted and s.t and not s.closed then sessions[#sessions + 1] = s end
  end
  table.sort(sessions, function(a, b)
    if a.t ~= b.t then return a.t > b.t end
    return a.id > b.id
  end)
  local view = { rows = {}, others = {}, pending = 0, otherCopies = 0 }
  local looks = {} -- gear we can't wear, asked for its looks only: below what we can
  local soonest, latest
  for _, s in ipairs(sessions) do
    for i = 1, Session.MAX_ITEMS do
      local item = s.items[i]
      local e = item and item.l and itemEntry(s, i, me, now)
      local recent = e and now - (e.deadline - Popup.ANSWER_SECONDS) <= Popup.OPEN_SECONDS
      if e and (e.won or now < e.deadline or (everything and recent)) then
        local d, token, name, usable = describe(s, i, class)
        e.info, e.token, e.name = d, token, name
        e.looks = not usable and not token and Items.HasLook(e.l) and Setup.LooksAnswers() or nil
        if usable or e.won or e.looks then
          local list = e.looks and not e.won and looks or view.rows
          list[#list + 1] = e
          if not e.answer and not e.won then
            view.pending = view.pending + 1
            if e.deadline > now then soonest = math.min(soonest or e.deadline, e.deadline) end
          end
        else
          view.others[#view.others + 1] = e
          view.otherCopies = view.otherCopies + e.copies
        end
        if e.deadline > now then latest = math.max(latest or 0, e.deadline) end
      end
    end
  end
  for _, e in ipairs(looks) do view.rows[#view.rows + 1] = e end
  -- The soonest thing still waiting on us, so nothing leaves without warning.
  view.deadline = soonest or latest
  view.wishlist = function(e) return wishlistRank(me, e.info.id) end
  return view
end

--- Is there something new enough to open the popup by itself?
local function hasNews(view)
  local hidden, now = RF.Profile.GetDB().lootPopupHidden or {}, RF.ServerTime()
  for _, e in ipairs(view.rows) do
    if not e.answer and not e.won and now < e.deadline then
      local seen = hidden[e.sid]
      if not seen or not seen[e.i] or e.againQ > seen[e.i] then return true end
    end
  end
  return false
end

--- Closed by hand: stay closed for every drop known now.
local function dismiss()
  local d, store, enabled = RF.Profile.GetDB(), Loot.Sessions(), Loot.IsEnabled()
  local hidden = d.lootPopupHidden or {}
  for sid in pairs(hidden) do
    if enabled and not store[sid] then hidden[sid] = nil end
  end
  for sid, s in pairs(store) do
    if not s.closed and (s.x or enabled) then
      local seen = {}
      for i, item in pairs(s.items) do
        if item.l then seen[i] = item.again and item.again.q or 0 end
      end
      hidden[sid] = seen
      d.lootPopupHidden = hidden -- made only when there is something to keep
    end
  end
end

--- Rows of buttons that fill `avail`, wrapping instead of cutting a label.
--- `items = { { w, fixed } }`; returns `{ { { index, x, w } } }`.
function Popup.LayoutButtons(items, avail, gap)
  local rows, row, used = {}, {}, 0
  local function flush()
    local growable = 0
    for _, b in ipairs(row) do
      if not items[b.index].fixed then growable = growable + 1 end
    end
    local extra = growable > 0 and math.floor((avail - used) / growable) or 0
    local x = 0
    for _, b in ipairs(row) do
      if not items[b.index].fixed then b.w = b.w + extra end
      b.x = x
      x = x + b.w + gap
    end
    rows[#rows + 1] = row
    row, used = {}, 0
  end
  for index, item in ipairs(items) do
    local w = math.min(item.w, avail)
    if #row > 0 and used + gap + w > avail then flush() end
    used = used + (#row > 0 and gap or 0) + w
    row[#row + 1] = { index = index, w = w }
  end
  if #row > 0 then flush() end
  return rows
end

--- "Ring. You wear 331 and 334"
function Popup.WornText(slotName, worn)
  if not worn or #worn == 0 then return slotName end
  return slotName .. ". You wear " .. table.concat(worn, " and ")
end

--- The edge and fill of each answer button, by its kind. Two upgrades or three
--- token sizes share a kind, so the shade follows their place among it.
function Popup.Colors(answers)
  local gold = { edge = { 0.984, 0.749, 0.141 }, fill = { 0.169, 0.133, 0.063 } }
  local blue = { edge = { 0.220, 0.741, 0.973 }, fill = { 0.071, 0.161, 0.227 } }
  local indigo = { edge = { 0.506, 0.549, 0.973 }, fill = { 0.106, 0.122, 0.231 } }
  local plain = { edge = { 0.220, 0.298, 0.400 }, fill = { 0.094, 0.133, 0.192 } }
  local tiers, out, upgrades, seen = 0, {}, 0, 0
  for _, a in ipairs(answers) do
    if a.kind == "tier" then tiers = tiers + 1 end
  end
  for n, a in ipairs(answers) do
    local c = plain
    if a.kind == "bis" then
      c = gold
    elseif a.kind == "upgrade" then
      upgrades = upgrades + 1
      c = upgrades == 1 and blue or indigo
    elseif a.kind == "tier" then
      seen = seen + 1
      local fromTop = tiers - seen -- the server lists 1p first, 4p last
      c = fromTop == 0 and gold or fromTop == 1 and blue or indigo
    end
    out[n] = c
  end
  return out
end

-- ---- Frames ----------------------------------------------------------------

local function fontString(parent, size, color, justify)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  RF.Theme.StyleFontString(fs, size, color, "window")
  fs:SetJustifyH(justify or "LEFT")
  fs:SetWordWrap(false)
  return fs
end

local function showIf(region, on)
  if on then region:Show() else region:Hide() end
end

local function qualityColor(quality)
  local c = quality and ITEM_QUALITY_COLORS and ITEM_QUALITY_COLORS[quality]
  if c then return c.r, c.g, c.b end
  return 0.659, 0.333, 0.969 -- epic: what raid drops are
end

local function dropFocus(card)
  if card.noteBox then card.noteBox:ClearFocus() end
end

local function answerNote(e)
  local draft = drafts[e.key]
  if draft ~= nil then return draft end
  if e.answer then return e.answer.n or "" end
  return e.oldNote or ""
end

--- A note typed under Change that the sent answer doesn't carry.
local function unsent(e)
  local draft = drafts[e.key]
  return editing[e.key] and e.answer ~= nil and draft ~= nil and draft ~= (e.answer.n or "")
end

--- Send our answer with the typed note and what we wore at the pull.
local function send(e, answerId)
  local note = answerNote(e)
  local same = e.answer and e.answer.a == answerId and (e.answer.n or "") == (Loot.CleanNote(note) or "")
  -- Outside a group nothing leaves, and an answer kept here would never be resent.
  if not (same or e.s.x or (IsInGroup and IsInGroup())) then
    RF.Print("You are not in the raid, so your answer was not sent.")
    return false
  end
  -- A later edit keeps the levels first sent: after a /reload we may wear the drop.
  local worn = e.answer and e.answer.w or not e.looks and Items.Worn(e.l) or nil
  Loot.Answer(e.sid, e.i, answerId, note, worn)
  if Session.Answer(e.s, e.i, RF.GetPlayerKey()) then drafts[e.key] = nil end
  return true
end

local function showItemTooltip(owner, e)
  if not (e and GameTooltip and GameTooltip.SetHyperlink) then return end
  GameTooltip:SetOwner(owner, "ANCHOR_RIGHT")
  -- A link the client can't read (a made-up test item) raises.
  if pcall(GameTooltip.SetHyperlink, GameTooltip, e.info.link or e.l) then GameTooltip:Show() end
end

local function hideTooltip()
  if GameTooltip then GameTooltip:Hide() end
end

local function createCard(parent)
  local card = CreateFrame("Frame", nil, parent, "BackdropTemplate")
  card:SetWidth(CARD_W)
  RF.Theme.ApplyBackdrop(card, "bgCard", "borderHairline")

  local border = CreateFrame("Frame", nil, card, "BackdropTemplate")
  border:SetSize(38, 38)
  border:SetPoint("TOPLEFT", card, "TOPLEFT", CARD_PAD, -CARD_PAD)
  RF.Theme.ApplyBackdrop(border, "bgControl", "borderHairline")
  card.iconBorder = border
  card.icon = border:CreateTexture(nil, "ARTWORK")
  card.icon:SetPoint("TOPLEFT", border, "TOPLEFT", 1, -1)
  card.icon:SetPoint("BOTTOMRIGHT", border, "BOTTOMRIGHT", -1, 1)

  card.badge = CreateFrame("Frame", nil, border, "BackdropTemplate")
  card.badge:SetSize(22, 15)
  card.badge:SetPoint("BOTTOMRIGHT", border, "BOTTOMRIGHT", 5, -5)
  RF.Theme.ApplyBackdrop(card.badge, "bgShell", "borderHairline")
  card.badge.text = fontString(card.badge, 11, "textPrimary", "CENTER")
  card.badge.text:SetPoint("CENTER")

  card.name = fontString(card, 13, "textPrimary")
  card.sub = fontString(card, 11.5, "textSecondary")
  card.top = fontString(card, 12.5, "textPrimary", "RIGHT") -- won, asked again, or our answer
  card.wish = fontString(card, 11.5, "textSecondary", "RIGHT")

  card.hover = CreateFrame("Button", nil, card)
  card.hover:SetPoint("TOPLEFT", card, "TOPLEFT", CARD_PAD, -CARD_PAD)
  card.hover:SetSize(260, 38)
  card.hover:SetScript("OnEnter", function(self) showItemTooltip(self, card.entry) end)
  card.hover:SetScript("OnLeave", hideTooltip)
  card.hover:SetScript("OnHide", hideTooltip)

  card.change = RF.Widgets.CreateButton(card, {
    label = "Change", width = 68, height = 28, fontSize = 12.5,
    onClick = function()
      local e = card.entry
      editing[e.key] = true
      noteOpen[e.key] = answerNote(e) ~= ""
      schedule()
    end,
  })
  card.change:SetPoint("TOPRIGHT", card, "TOPRIGHT", -CARD_PAD, -15)

  card.buttons = {}
  card.note = RF.Widgets.CreateButton(card, {
    icon = RF.Theme.FALLBACK_NOTE_ICON, iconCrop = true, keepIconColor = true, width = NOTE_W, height = BUTTON_H,
    variant = "ghost", tooltipTitle = "Add a note",
    onClick = function()
      local key = card.entry.key
      noteOpen[key] = not noteOpen[key]
      Popup.Refresh()
      if card.noteBox then
        if noteOpen[key] then card.noteBox:SetFocus() else card.noteBox:ClearFocus() end
      end
    end,
  })
  return card
end

local function noteBox(card)
  if card.noteBox then return card.noteBox end
  local box = RF.Widgets.CreateEditBox(card, {
    width = INNER_W, height = BUTTON_H, fontSize = 12.5, placeholder = "Note for the council",
    onTextChanged = function(text, userInput)
      if userInput then drafts[card.entry.key] = text end
    end,
    onEnter = function(text, self)
      local e = card.entry
      drafts[e.key] = text
      if e.answer then send(e, e.answer.a) end
      self:ClearFocus()
    end,
  })
  box:SetMaxLetters(Popup.NOTE_CHARS)
  card.noteBox = box
  return box
end

local function answerButton(card, n)
  local b = card.buttons[n]
  if b then return b end
  b = CreateFrame("Button", nil, card, "BackdropTemplate")
  RF.Theme.ApplyBackdrop(b, "bgButton", "borderHairline")
  b.label = fontString(b, 12.5, "textPrimary", "CENTER")
  b.label:SetPoint("CENTER")
  local function paint(self, lift)
    local c = self.color
    if not c then return end
    self:SetBackdropColor(c.fill[1] + lift, c.fill[2] + lift, c.fill[3] + lift, 1)
    self:SetBackdropBorderColor(c.edge[1], c.edge[2], c.edge[3], 1)
  end
  b.Paint = paint
  b:SetScript("OnEnter", function(self) paint(self, 0.06) end)
  b:SetScript("OnLeave", function(self) paint(self, 0) end)
  b:SetScript("OnClick", function(self)
    local e = card.entry
    if not send(e, self.answerId) then return end
    editing[e.key], noteOpen[e.key] = nil, nil
    dropFocus(card)
    schedule()
  end)
  card.buttons[n] = b
  return b
end

--- Fill `card` for `e` and return its height.
local function fillCard(card, e, view)
  card.entry = e
  local d = e.info
  local r, g, b = qualityColor(d.quality)
  card.icon:SetTexture(d.icon)
  RF.Theme.ApplyIconCrop(card.icon, 0.08)
  card.iconBorder:SetBackdropBorderColor(r, g, b, 1)
  showIf(card.badge, e.copies > 1)
  card.badge.text:SetText(e.copies .. "x")

  local folded = e.won or (e.answer ~= nil and not editing[e.key])
  local slot = e.token and d.slotName == "Item" and "Tier token" or d.slotName
  card.name:SetText(e.name)
  card.name:SetTextColor(r, g, b, 1)
  card.sub:SetText(e.looks and slot .. ". Your class can't wear it"
    or Popup.WornText(slot, e.answer and e.answer.w or Items.Worn(e.l)))

  local top, color, wish, right = "", "textPrimary", "", CARD_PAD
  if e.won then
    top, color = "You won this", "statusGreen"
  elseif folded then
    local button = Setup.Answer(e.answer.a)
    top, color = button and button.short or e.answer.a, "accentText"
    right = CARD_PAD + 78 -- room for Change
  else
    if e.askedAgain and not e.answer then top, color = "Asked again", "statusAmber" end
    local rank = view.wishlist(e)
    if rank then
      wish = "Wishlist #" .. rank
    elseif rank == false and not e.looks then
      wish = "Not on your wishlist"
    end
  end
  RF.Theme.StyleFontString(card.top, 12.5, color, "window")
  card.top:SetText(top)
  card.wish:SetText(wish)
  card.top:ClearAllPoints()
  card.top:SetPoint("TOPRIGHT", card, "TOPRIGHT", -right, folded and -22 or -14)
  card.wish:ClearAllPoints()
  card.wish:SetPoint("TOPRIGHT", card, "TOPRIGHT", -CARD_PAD, -32)
  local side = math.max(top ~= "" and card.top:GetStringWidth() or 0, wish ~= "" and card.wish:GetStringWidth() or 0)
  local textW = math.max(120, CARD_W - 58 - right - side - 10)
  card.name:ClearAllPoints()
  card.name:SetPoint("TOPLEFT", card, "TOPLEFT", 58, -14)
  card.name:SetWidth(textW)
  card.sub:ClearAllPoints()
  card.sub:SetPoint("TOPLEFT", card, "TOPLEFT", 58, -32)
  card.sub:SetWidth(textW)
  card.hover:SetWidth(48 + textW)
  showIf(card.change, folded and not e.won)

  if e.oldNote and not folded and noteOpen[e.key] == nil then noteOpen[e.key] = true end

  local height = CARD_PAD + 38
  local answers = folded and {} or e.looks or Setup.Answers(e.token)
  local colors, sizes = Popup.Colors(answers), {}
  for n, a in ipairs(answers) do
    local button = answerButton(card, n)
    button.answerId = a.id
    button.label:SetText(a.short or a.label)
    sizes[n] = { w = math.ceil(button.label:GetStringWidth()) + 18 }
  end
  showIf(card.note, not folded)
  if not folded then
    sizes[#sizes + 1] = { w = NOTE_W, fixed = true }
    for _, row in ipairs(Popup.LayoutButtons(sizes, INNER_W, BUTTON_GAP)) do
      height = height + (height == CARD_PAD + 38 and 9 or BUTTON_GAP)
      for _, spot in ipairs(row) do
        local button = card.note
        if spot.index <= #answers then
          button = card.buttons[spot.index]
          button.color = colors[spot.index]
          -- The one already picked stands out while changing.
          button.Paint(button, e.answer and e.answer.a == button.answerId and 0.1 or 0)
          button:Show()
        end
        button:SetSize(spot.w, BUTTON_H)
        button:ClearAllPoints()
        button:SetPoint("TOPLEFT", card, "TOPLEFT", CARD_PAD + spot.x, -height)
      end
      height = height + BUTTON_H
    end
  end
  for n = #answers + 1, #card.buttons do card.buttons[n]:Hide() end

  if not folded and noteOpen[e.key] then
    local box = noteBox(card)
    local text = answerNote(e)
    -- Redraws come while others answer: leave the box alone unless it is wrong.
    if box:GetText() ~= text and not box:HasFocus() then box:SetText(text) end
    height = height + 9
    box:ClearAllPoints()
    box:SetPoint("TOPLEFT", card, "TOPLEFT", CARD_PAD, -height)
    box:Show()
    height = height + BUTTON_H
  elseif card.noteBox then
    card.noteBox:ClearFocus()
    card.noteBox:Hide()
  end

  height = height + CARD_PAD
  card:SetHeight(height)
  return height
end

local function moveToAnchor(f)
  local p = RF.Profile.GetAnchor("lootPopup", ANCHOR)
  f:ClearAllPoints()
  f:SetPoint(p.point, UIParent, p.relPoint, p.x, p.y)
end

local function savePosition(f)
  RF.Mover.SaveFramePosition("lootPopup", f, "TOPLEFT")
  moveToAnchor(f)
end

local function build()
  local f = RF.Widgets.CreateWindowShell({
    name = "RoomFortyLootPopup", title = "Your loot", width = WIDTH, height = 300, headerHeight = HEADER_H,
    movable = false, clamped = true,
    onClose = function(self)
      -- Still "shown" means the whole UI was hidden, not this window.
      if self:IsShown() or not onScreen then return end
      onScreen, open, manual = false, false, false
      for _, card in pairs(ui.cards) do dropFocus(card) end
      ui.list.ScrollToTop() -- the next opening starts at the newest boss
      dismiss()
    end,
  })
  moveToAnchor(f)

  -- The header moves it.
  f:SetMovable(true)
  f.header:EnableMouse(true)
  f.header:RegisterForDrag("LeftButton")
  f.header:SetScript("OnDragStart", function() f:StartMoving() end)
  f.header:SetScript("OnDragStop", function()
    f:StopMovingOrSizing()
    savePosition(f)
  end)

  f.time = fontString(f.header, 12.5, "statusAmber", "RIGHT")
  f.time:SetPoint("RIGHT", f.header, "RIGHT", -46, 0)
  f.bar = f.body:CreateTexture(nil, "ARTWORK")
  f.bar:SetPoint("TOPLEFT", f.body, "TOPLEFT", 0, 0)
  f.bar:SetHeight(BAR_H)
  local amber = RF.Theme.GetColor("statusAmber")
  f.bar:SetColorTexture(amber[1], amber[2], amber[3], 1)

  local list = RF.Widgets.CreateScrollContainer(f.body, {
    left = 10, right = 2, top = BAR_H, bottom = FOOTER_H, childWidth = CARD_W, fixedChildWidth = true,
  })

  local footer = fontString(f.body, 11.5, "textSecondary")
  footer:SetPoint("BOTTOMLEFT", f.body, "BOTTOMLEFT", 14, 8)
  footer:SetWidth(WIDTH - 32)
  footer:SetWordWrap(true)
  footer:SetText("Only you see your wishlist here. Hides when a fight starts and comes back after.")

  local otherLine = CreateFrame("Frame", nil, list.child)
  otherLine:SetSize(CARD_W, 28)
  otherLine.text = fontString(otherLine, 12, "textSecondary")
  otherLine.text:SetPoint("LEFT", otherLine, "LEFT", 4, 0)
  otherLine.toggle = RF.Widgets.CreateButton(otherLine, {
    label = "Show", width = 60, height = 24, fontSize = 12,
    onClick = function()
      showOthers = not showOthers
      schedule()
    end,
  })
  otherLine.toggle:SetPoint("RIGHT", otherLine, "RIGHT", -4, 0)

  ui = { frame = f, list = list, cards = {}, pool = {}, otherLine = otherLine }
  Popup.ui = ui
end

local function hide()
  if not onScreen then return end
  onScreen = false
  for _, card in pairs(ui.cards) do dropFocus(card) end
  ui.frame:Hide()
end

local function release(used)
  for key, card in pairs(ui.cards) do
    if not used[key] then
      dropFocus(card)
      card:Hide()
      ui.cards[key] = nil
      ui.pool[#ui.pool + 1] = card
    end
  end
end

local function setClock(view)
  local f = ui.frame
  local left = view.deadline and math.max(0, math.ceil(view.deadline - RF.ServerTime()))
  if left then
    f.time:SetText(string.format("%d:%02d", math.floor(left / 60), left % 60))
    f.bar:SetWidth(math.max(1, (WIDTH - 4) * math.min(1, left / Popup.ANSWER_SECONDS)))
    f.bar:Show()
  else
    f.time:SetText("Time is up")
    f.bar:Hide()
  end
end

local function render(view)
  if not ui then build() end
  local f, used, y = ui.frame, {}, 10
  f.subtitleText:SetText(view.pending > 0 and view.pending .. " to answer" or "All answered")
  setClock(view)

  local function place(e)
    -- A card stays with its item, so typing isn't moved to another one.
    local card = ui.cards[e.key] or table.remove(ui.pool) or createCard(ui.list.child)
    ui.cards[e.key], used[e.key] = card, true
    card:ClearAllPoints()
    card:SetPoint("TOPLEFT", ui.list.child, "TOPLEFT", 0, -y)
    card:Show()
    y = y + fillCard(card, e, view) + 8
  end
  for _, e in ipairs(view.rows) do place(e) end

  local line = ui.otherLine
  if view.otherCopies > 0 then
    line.text:SetText(view.otherCopies .. (view.otherCopies == 1 and " drop" or " drops") .. " for other classes")
    line.toggle:SetLabel(showOthers and "Hide" or "Show")
    line:ClearAllPoints()
    line:SetPoint("TOPLEFT", ui.list.child, "TOPLEFT", 0, -y)
    line:Show()
    y = y + 36
    if showOthers then
      for _, e in ipairs(view.others) do place(e) end
    end
  else
    line:Hide()
  end
  release(used)

  local content = y + 2
  local max = math.min(MAX_HEIGHT, math.max(240, (UIParent:GetHeight() or MAX_HEIGHT) - 100))
  local chrome = HEADER_H + 4 + BAR_H + FOOTER_H
  ui.list.child:SetHeight(content)
  f:SetHeight(math.min(max, chrome + content))
  if not f:IsShown() then f:Show() end
  onScreen, comeBack = true, false
  ui.list.UpdateScrollRange()
end

-- ---- When to show ----------------------------------------------------------

-- A boss pull, when no answer could be sent. Loot is decided on the way to the next
-- boss, so trash doesn't count.
local function fighting()
  return encounter or RF.Now() < resumeAt or RF.EncounterInProgress()
end

local function tick()
  if ticking or not (C_Timer and C_Timer.After) then return end
  ticking = true
  C_Timer.After(1, function()
    ticking = false
    if open then Popup.Refresh() end
  end)
end

--- Work out whether to be on screen and draw it. Events call `schedule` instead.
function Popup.Refresh()
  if fighting() then
    open = false
    hide()
    -- When only the game still says so, no event will tell us it stopped.
    if not (encounter or retrying) and RF.Now() >= resumeAt and C_Timer and C_Timer.After then
      retrying = true
      C_Timer.After(1, function()
        retrying = false
        Popup.Refresh()
      end)
    end
    return
  end
  if asked then asked, manual, open = false, true, true end
  local view = Popup.Collect(manual)
  if not open then
    local back = false
    if comeBack then
      for _, e in ipairs(view.rows) do back = back or unsent(e) end
    end
    if back or hasNews(view) or (manual and view.pending > 0) then
      open = true
    else
      manual = false
      return
    end
  end
  if #view.rows == 0 and not (manual and #view.others > 0) then
    open, manual = false, false
    hide()
    return
  end
  render(view)
  tick()
end

--- At most one redraw a frame: a raid's answers arrive in bursts.
schedule = function()
  if not (C_Timer and C_Timer.After) then return Popup.Refresh() end
  if queued then return end
  queued = true
  C_Timer.After(0, function()
    queued = false
    Popup.Refresh()
  end)
end

--- `/tk loot answer`: open it, also after the answer time.
function Popup.Open()
  local view = Popup.Collect(true)
  if #view.rows == 0 and #view.others == 0 then
    RF.Print("No loot to answer.")
    return false
  end
  if fighting() then
    asked = true
    RF.Print("Your loot opens after the pull.")
    return true
  end
  manual, open = true, true
  Popup.Refresh()
  return true
end

local function fightStarts()
  if onScreen then
    for _, card in pairs(ui.cards) do comeBack = comeBack or unsent(card.entry) end
  end
  if onScreen or open then
    open = false
    hide()
  end
end

local function fightEnds()
  resumeAt = RF.Now() + 1
  if C_Timer and C_Timer.After then
    C_Timer.After(1, function()
      resumeAt = 0
      Popup.Refresh()
    end)
  else
    resumeAt = 0
  end
end

function Popup.OnEvent() -- entering the world
  encounter = false
  schedule()
end

RF.RegisterCallback("ENCOUNTER_STARTED", Popup, function()
  encounter = true
  fightStarts()
end)
RF.RegisterCallback("ENCOUNTER_RECOVERED", Popup, function()
  encounter = true
  fightStarts()
end)
RF.RegisterCallback("ENCOUNTER_ENDED", Popup, function()
  encounter = false
  fightEnds()
end)
for _, name in ipairs({ "LOOT_CHANGED", "MODULE_TOGGLED", "SETTING_CHANGED" }) do
  RF.RegisterCallback(name, Popup, function() schedule() end)
end
-- Not a Mover anchor, so the new profile's place is ours to apply.
RF.RegisterCallback("PROFILE_CHANGED", Popup, function()
  if ui then moveToAnchor(ui.frame) end
  schedule()
end)
Loot.Words.answer = function() Popup.Open() end

if RF.IsWoW then
  local events = CreateFrame("Frame")
  events:RegisterEvent("PLAYER_ENTERING_WORLD")
  events:SetScript("OnEvent", function(_, event) Popup.OnEvent(event) end)
end

return Popup
