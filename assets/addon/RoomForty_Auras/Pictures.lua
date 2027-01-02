-- [RoomForty_Auras] The guild's pictures for a boss debuff: an icon, a bar, big text or a
-- ring when it is on me or my co-tank. The ones for anyone in the raid are glows on raid
-- frames, and Healers.lua draws those.
--
-- Blizzard's containers pick the debuff by its traits, draw it, and never tell us. So every
-- button is made before the pull. A picture on me or my co-tank has one of its own, with its
-- words and filters, and a fight only switches it on and off and moves the plain frame it
-- hangs on. A glow takes one on every raider, so the bosses share those: at the pull they
-- get that boss's filters, which Blizzard allows in a fight.

local RF = _G.RoomForty
local Auras = RF.Auras
local Display, Rules = Auras.Display, Auras.Rules
local Pictures = {}
Auras.Pictures = Pictures

-- Auras makes at most 30 containers and 150 buttons. Who goes first: the displays, the
-- pictures on me and my co-tank, then a button on every raider for the healers' glow, one
-- for their list, and one for each of the guild's glows on one boss.
local MAX_CONTAINERS, MAX_BUTTONS, DISPLAY_BUTTONS = 30, 150, 40
local MAX_SINGLE = 32 -- on me and my co-tank together: 3 on every raider still fit
local PER_BOSS = 30 -- rules, the ones for every boss included

local RING = "Interface\\AddOns\\RoomForty\\Media\\Ring.tga"
local FEATURE = { label = "Guild pictures" } -- for errors
local CO_TANK = "Co-tank"

-- One place on the screen for each kind. The next one stands beside or under it.
Pictures.KINDS = {
  { as = "text", key = "auras.picText", anchorKey = "aurasPicText", label = "Guild big text", size = 32, min = 16, max = 72,
    down = true, savePoint = "TOP", default = { point = "TOP", relPoint = "CENTER", x = 0, y = 160 } },
  { as = "ring", key = "auras.picRing", anchorKey = "aurasPicRing", label = "Guild rings", size = 96, min = 48, max = 240,
    savePoint = "TOPLEFT", default = { point = "TOPLEFT", relPoint = "CENTER", x = -48, y = 80 } },
  { as = "icon", key = "auras.picIcon", anchorKey = "aurasPicIcon", label = "Guild icons", size = 44, min = 24, max = 72,
    savePoint = "TOPLEFT", default = { point = "TOPLEFT", relPoint = "CENTER", x = -144, y = 56 } },
  { as = "bar", key = "auras.picBar", anchorKey = "aurasPicBar", label = "Guild bars", size = 24, min = 16, max = 48,
    down = true, savePoint = "TOPLEFT", default = { point = "TOPLEFT", relPoint = "CENTER", x = -110, y = -18 } },
}
local KIND = {}
for _, kind in ipairs(Pictures.KINDS) do KIND[kind.as] = kind end

-- ---- Which pictures ----------------------------------------------------------

-- A spell added to the plan before its name was known is stored by its number.
local function nameOf(rule)
  local name = tostring(rule.name or rule.spellId)
  if name ~= "Spell " .. tostring(rule.spellId) or type(C_Spell) ~= "table" then return name end
  local ok, known = pcall(C_Spell.GetSpellName, rule.spellId)
  return ok and not RF.IsSecret(known) and type(known) == "string" and known ~= "" and known or name
end

local function wordsOf(rule)
  local words = rule.show.text or nameOf(rule)
  return rule.unit == "cotank" and CO_TANK .. ": " .. words or words
end

-- Rules with the same look are one picture, also on two bosses.
local function signature(rule)
  local look = rule.look
  return table.concat({ rule.unit, rule.show.as, rule.show.as == "text" and wordsOf(rule) or "",
    tostring(look.maxDur), tostring(look.dispel), tostring(look.boss) }, "|")
end

-- The traits as Blizzard takes them. What players do to each other is left out, as in the
-- displays: nobody picked that.
local function candidatesFor(look)
  local _, candidates = Display.Filter("all")
  candidates.maxDuration = look.maxDur
  candidates.includeDispelTypes = look.dispel and { [look.dispel] = true } or nil
  candidates.isBossOrRoleAura = look.boss -- as "Boss debuffs only" on the Auras page
  return candidates
end

--- What `entries` (as Rules.Pictures gives them) come to: `single`, the pictures on me and
--- my co-tank, and `raid`, both in the order they get a place: the ones for every boss,
--- then boss by boss, so an old one never pushes out this week's. `by` has all by their
--- sign, and a picture's `docs` its place among the rules of each doc. `left` has the docs
--- of rules that are one too many for their boss, and `out` their ids. `isMine(rule)` says
--- which rules count, `perBoss` how many on one boss. Pure.
function Pictures.Plan(entries, isMine, perBoss)
  local plan = { single = {}, raid = {}, by = {}, left = {}, out = {} }
  local docs, rules = {}, {}
  for _, entry in ipairs(entries) do
    if isMine(entry.rule) then
      local doc = tostring(entry.doc)
      if not rules[doc] then
        rules[doc] = {}
        docs[#docs + 1] = doc
      end
      table.insert(rules[doc], entry.rule)
    end
  end
  local always = math.min(#(rules.always or {}), perBoss)
  for _, doc in ipairs(docs) do
    local room, place = doc == "always" and perBoss or perBoss - always, 0
    for _, unit in ipairs({ "me", "cotank", "raid" }) do
      for _, rule in ipairs(rules[doc]) do -- by id, as the server sorts them
        if rule.unit == unit then
          place = place + 1
          if place > room then
            plan.left[#plan.left + 1] = doc
            plan.out[rule.id] = true
          else
            local sign = signature(rule)
            local picture = plan.by[sign]
            if not picture then
              picture = { sign = sign, as = rule.show.as, unit = unit, words = wordsOf(rule),
                candidates = candidatesFor(rule.look), docs = {}, doc = doc }
              plan.by[sign] = picture
              table.insert(unit == "raid" and plan.raid or plan.single, picture)
            end
            picture.docs[doc] = picture.docs[doc] or place
          end
        end
      end
    end
  end
  return plan
end

-- `doc` for a glow: there can be room for it on one boss and not on another.
local function leaveOut(plan, picture, doc)
  plan.left[#plan.left + 1] = doc or picture.doc
  plan.out[picture.sign .. (doc and "@" .. doc or "")] = true
end

-- What the guild's rules can ever need, whoever I play: the same until the next /reload,
-- so what is kept free for it doesn't change either.
local whole = {}
local function everything()
  local entries = Rules.Pictures()
  if whole.entries ~= entries then
    local plan, units = Pictures.Plan(entries, function() return true end, math.huge), {}
    for _, picture in ipairs(plan.single) do units[picture.unit] = true end
    whole = { entries = entries, single = math.min(MAX_SINGLE, #plan.single), raid = #plan.raid,
      containers = (units.me and 1 or 0) + (units.cotank and 1 or 0) }
  end
  return whole
end

--- The containers kept for pictures on me and my co-tank.
function Pictures.Containers()
  return everything().containers
end

--- How many buttons there can be on each raider.
function Pictures.PerRaider()
  local seats = MAX_CONTAINERS - #Display.LIST - Pictures.Containers()
  return math.floor((MAX_BUTTONS - DISPLAY_BUTTONS - everything().single) / seats)
end

--- Whether there is anything to show or to hear about.
function Pictures.IsWanted()
  return RF.Profile.Get("auras.pictures") == true and #Rules.Pictures() > 0
end

function Pictures.AnyOnRaid()
  return Pictures.IsWanted() and everything().raid > 0
end

-- ---- How they look (the live ones and the samples) -----------------------------

function Pictures.Look(kind)
  local look = Display.Look({ key = kind.key, style = kind.as == "bar" and "bars" or "icons", size = kind.size, harmful = true })
  local size = Display.Number(kind.key .. "Size", kind.size, kind.min, kind.max)
  look.as, look.size, look.width, look.height = kind.as, size, size, size
  look.text = math.floor(size * (kind.as == "ring" and 0.3 or 0.42) + 0.5)
  if kind.as == "bar" then
    look.width = Display.Number("auras.picBarWidth", 220, 100, 400)
    look.text = math.floor(size * 0.55 + 0.5)
  elseif kind.as == "text" then
    look.width, look.height, look.text = size * 10, size + 6, size
  end
  look.signature = look.signature .. "|" .. size .. "|" .. look.width
  return look
end

--- The top left corner of picture `i` of its kind. Pure.
function Pictures.PlaceAt(i, kind, look)
  if kind.down then return 0, (1 - i) * (look.height + look.spacing) end
  return (i - 1) * (look.width + look.spacing), 0
end

local function newText(parent)
  local fs = parent:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  fs:SetWordWrap(false)
  return fs
end

--- Every part a picture of this kind needs, as children of `button`.
function Pictures.MakeParts(button, as, coTank)
  local plain = as == "icon" or as == "bar"
  local parts = plain and Display.MakeParts(button) or {}
  if as == "ring" then
    parts.back = button:CreateTexture(nil, "BACKGROUND")
    parts.ring = RF.Widgets.CreateCountdownRing(button)
  end
  local top = CreateFrame("Frame", nil, button) -- above the swipe
  top:SetAllPoints(button)
  top:SetFrameLevel(button:GetFrameLevel() + 4)
  if not plain then parts.time = newText(top) end
  if as == "ring" then parts.name = newText(top) end
  if as == "text" then
    parts.words = newText(top)
  elseif coTank then
    parts.tag = newText(top)
  end
  return parts
end

local function styleText(button, parts, look, words)
  button:SetSize(look.width, look.height)
  RF.Theme.StyleFontString(parts.words, look.text, "statusAmber", "hud")
  RF.Theme.StyleFontString(parts.time, math.floor(look.text * 0.75), "textPrimary", "hud")
  parts.words:ClearAllPoints()
  parts.words:SetPoint("CENTER", button, "CENTER", 0, 0)
  parts.words:SetText(words)
  parts.time:ClearAllPoints()
  parts.time:SetPoint("LEFT", parts.words, "RIGHT", 8, 0)
end

local function styleRing(button, parts, look)
  local color = RF.Theme.GetColor("statusAmber")
  button:SetSize(look.width, look.height)
  -- A debuff without an end has nothing to count down: the pale ring still shows it.
  parts.back:SetAllPoints(button)
  parts.back:SetTexture(RING)
  parts.back:SetVertexColor(color[1], color[2], color[3], 0.3)
  parts.ring:SetAllPoints(button)
  parts.ring:SetSwipeColor(color[1], color[2], color[3], 1)
  RF.Theme.StyleFontString(parts.time, look.text, "textPrimary", "hud")
  RF.Theme.StyleFontString(parts.name, math.max(9, math.floor(look.size * 0.12)), "textPrimary", "hud")
  parts.time:ClearAllPoints()
  parts.time:SetPoint("CENTER", button, "CENTER", 0, 0)
  parts.name:ClearAllPoints()
  parts.name:SetPoint("TOP", button, "CENTER", 0, -look.size * 0.17)
  parts.name:SetWidth(look.size * 0.66) -- inside the ring
  parts.name:SetJustifyH("CENTER")
end

local TAG_SIZE = { icon = 0.25, bar = 0.5, ring = 0.12 } -- of the picture's size

-- Whose debuff it is, when it isn't mine. Our own text, never handed to Blizzard.
local function styleTag(button, parts, look)
  RF.Theme.StyleFontString(parts.tag, math.max(9, math.floor(look.size * TAG_SIZE[look.as])), "accentText", "hud")
  parts.tag:SetText(CO_TANK)
  parts.tag:ClearAllPoints()
  if look.as == "bar" then
    parts.tag:SetPoint("RIGHT", button, "LEFT", -4, 0) -- in front: the bar has the debuff's name
  elseif look.as == "ring" then
    parts.tag:SetPoint("BOTTOM", button, "CENTER", 0, look.size * 0.18)
  else
    parts.tag:SetPoint("TOP", button, "TOP", 0, -2)
  end
end

--- Size, place and style the parts. It only writes: on a live button everything is hidden.
function Pictures.Style(button, parts, look, words)
  if look.as == "text" then
    styleText(button, parts, look, words)
  elseif look.as == "ring" then
    styleRing(button, parts, look)
  else
    Display.Style(button, parts, look)
  end
  if parts.tag then styleTag(button, parts, look) end
end

-- Style a live button and hand its parts to Blizzard.
local function dress(button, parts, look, words)
  if look.as == "icon" or look.as == "bar" then
    Display.Dress(button, parts, look)
    if parts.tag then styleTag(button, parts, look) end
    return
  end
  button:ClearDurationText()
  button:ClearDurationCooldown()
  button:ClearSpellName()
  Pictures.Style(button, parts, look, words)
  button:SetDurationText(parts.time)
  if look.as == "ring" then
    button:SetDurationCooldown(parts.ring)
    button:SetSpellName(parts.name)
  end
end

-- ---- On me and my co-tank ------------------------------------------------------

local root = nil -- what the containers and plain frames hang in
local anchors, looks = {}, {} -- by kind
local containers = {} -- by unit
local places = {} -- a button each, never more than `everything().single`: none can be taken down again
local glowButtons = 0 -- how many there are for glows on each raider
local plan = nil
local wanted, previewing, pending = false, false, false
local crowded, told = false, {} -- whether one on me or my co-tank has no button, and what was said
local coTank = nil

-- The boss I fight, as the docs are named, or nil.
local function currentBoss()
  local state = RF.EncounterBus and RF.EncounterBus.GetState()
  return state and state.inEncounter and state.encounterId and tostring(state.encounterId) or nil
end

local function isFor(picture, boss)
  return picture.docs.always ~= nil or boss ~= nil and picture.docs[boss] ~= nil
end

-- Blizzard locks every button at once.
local function isLocked()
  for _, place in ipairs(places) do
    if place.button then return not place.button:CanBeAccessedInContext() end
  end
  return Auras.Healers ~= nil and Auras.Healers.IsLocked()
end

-- A place that fails is left alone from then on, and the others go on.
local function guard(place, fn, ...)
  if place.broken then return end
  local ok, err = pcall(fn, ...)
  if ok then return end
  place.broken = true
  Display.Report(FEATURE, err)
  pcall(containers[place.unit].SetAuraSlotEnabled, containers[place.unit], place.key, false)
end

local function makeRoot()
  root = CreateFrame("Frame", "RoomFortyAuras_pictures", UIParent)
  root:SetFrameStrata("MEDIUM")
  root:SetSize(1, 1)
  root:SetPoint("CENTER", UIParent, "CENTER", 0, 0)
  root:SetShown(not previewing)
end

local function anchorOf(kind)
  local anchor = anchors[kind.as]
  if anchor then return anchor end
  anchor = CreateFrame("Frame", "RoomFortyAuras_pic_" .. kind.as, UIParent)
  anchors[kind.as], looks[kind.as] = anchor, Pictures.Look(kind)
  anchor:SetSize(looks[kind.as].width, looks[kind.as].height)
  RF.Mover.RegisterAnchor(kind.anchorKey, anchor, { point = kind.default.point, relPoint = kind.default.relPoint,
    x = kind.default.x, y = kind.default.y, savePoint = kind.savePoint })
  return anchor
end

local function containerOf(unit)
  local container = containers[unit]
  if container then return container end
  if not root then makeRoot() end
  container = Display.NewContainer(root)
  if not container then return nil end
  container:SetAllPoints(root) -- Blizzard sizes it 0 by 0, as it has no groups
  if unit == "me" then container:SetUnit("player") end
  containers[unit] = container
  return container
end

local function newPlace(picture)
  local container = containerOf(picture.unit)
  if not container then return end
  local kind = KIND[picture.as]
  local place = { unit = picture.unit, kind = kind, key = picture.as .. (#places + 1), picture = picture, on = true }
  places[#places + 1] = place
  local anchor = anchorOf(kind)
  place.holder = CreateFrame("Frame", nil, root)
  place.holder:SetSize(1, 1)
  place.holder:SetPoint("TOPLEFT", anchor, "TOPLEFT", 0, 0)
  guard(place, function()
    container:AddAuraSlot(place.key, "HARMFUL", {
      candidateFilters = picture.candidates, sortMethod = Display.SortMethod(),
      -- Before Blizzard locks the button, also after a /reload in a fight.
      initializeFrame = function(button)
        local ok, err = pcall(function()
          button:EnableMouse(false) -- or it eats clicks
          button:SetPoint("TOPLEFT", place.holder, "TOPLEFT", 0, 0)
          place.parts = Pictures.MakeParts(button, kind.as, picture.unit == "cotank")
          dress(button, place.parts, looks[kind.as], picture.words)
          place.button = button
        end)
        if not ok then Display.Report(FEATURE, err) end
      end,
    })
    assert(place.button, "a picture could not be made")
  end)
end

-- Another picture for a button that is there. Never while it is locked.
local function give(place, picture)
  place.picture = picture
  guard(place, function()
    dress(place.button, place.parts, looks[place.kind.as], picture.words)
    containers[place.unit]:SetAuraSlotCandidateFilters(place.key, picture.candidates)
  end)
end

local function placeFor(picture)
  for _, place in ipairs(places) do
    if place.picture.sign == picture.sign then return place end
  end
end

-- One whose picture isn't asked for any more.
local function freePlace(picture)
  for _, place in ipairs(places) do
    if place.unit == picture.unit and place.kind.as == picture.as and place.button and not place.broken
      and not plan.by[place.picture.sign] then
      return place
    end
  end
end

-- Every picture a place of its own. True when one waits for the lock to end.
local function assign(locked)
  local waits = false
  crowded = false
  for _, picture in ipairs(plan.single) do
    if not placeFor(picture) then
      local free = freePlace(picture)
      if free and not locked then
        give(free, picture)
      elseif #places < everything().single then
        newPlace(picture)
      elseif free then
        waits = true
      else
        crowded = true
        leaveOut(plan, picture)
      end
    end
  end
  return waits
end

-- The glows on a boss, or between pulls (nil): first the ones for every boss, then its own.
local function glowsOn(boss)
  local out = {}
  for _, picture in ipairs(plan and plan.raid or {}) do
    if isFor(picture, boss) then out[#out + 1] = picture end
  end
  table.sort(out, function(a, b)
    local first, second = a.docs.always, b.docs.always
    if first and second then return first < second end
    if first or second then return first ~= nil end
    return a.docs[boss] < b.docs[boss]
  end)
  return out
end

-- As many buttons on each raider as the boss with the most glows needs, if they fit.
local function countGlows()
  local docs, seen, most = {}, {}, 0
  for _, picture in ipairs(plan.raid) do
    for doc in pairs(picture.docs) do
      if not seen[doc] then docs[#docs + 1] = doc end
      seen[doc] = true
    end
  end
  for _, doc in ipairs(docs) do most = math.max(most, #glowsOn(doc)) end
  glowButtons = Auras.Healers and Auras.Healers.ClaimGlows(most) or 0
  for _, doc in ipairs(docs) do
    local list = glowsOn(doc)
    for i = glowButtons + 1, #list do
      if doc == "always" or not list[i].docs.always then leaveOut(plan, list[i], doc) end
    end
  end
end

--- The glows for now, one for each button, in the order of a raider's buttons; and how many
--- buttons there are.
function Pictures.Glows()
  local list = wanted and glowsOn(currentBoss()) or {}
  for i = #list, glowButtons + 1, -1 do list[i] = nil end
  return list, glowButtons
end

-- A changed look is put on all pictures of its kind at once, or not at all while they are
-- locked.
local function applyLooks(locked)
  local waits = false
  for _, kind in ipairs(Pictures.KINDS) do
    local had, look = looks[kind.as], Pictures.Look(kind)
    if had and had.signature ~= look.signature then
      if locked then
        waits = true
      else
        looks[kind.as] = look
        anchors[kind.as]:SetSize(look.width, look.height)
        for _, place in ipairs(places) do
          if place.kind == kind and place.button then
            guard(place, dress, place.button, place.parts, look, place.picture.words)
          end
        end
      end
    end
  end
  return waits
end

-- Their container gets its unit before the pull, and again when the raid changes.
local function findCoTank()
  local container = containers.cotank
  if not container then return end
  local had = coTank
  local group, me = Auras.Units.ReadRaid()
  coTank = Auras.Units.CoTank(group, me, had)
  -- The same unit can be another player now, so by name; a hidden name (nil) is never the
  -- same.
  if coTank and (not had or not had.name or had.name ~= coTank.name or had.unit ~= coTank.unit) then
    container:SetUnit(coTank.unit)
    container:UpdateAllAuras()
  end
end

-- On or off, and where: the ones that are on stand side by side, mine first.
local function switch()
  local boss, count, any = currentBoss(), {}, {}
  for _, unit in ipairs({ "me", "cotank" }) do
    for _, picture in ipairs(wanted and plan and plan.single or {}) do
      local place = picture.unit == unit and placeFor(picture)
      if place and not place.broken and isFor(picture, boss) then
        local as = picture.as
        count[as] = (count[as] or 0) + 1
        local x, y = Pictures.PlaceAt(count[as], place.kind, looks[as])
        place.holder:ClearAllPoints()
        place.holder:SetPoint("TOPLEFT", anchors[as], "TOPLEFT", x, y)
        any[place] = true
        any[unit] = true
      end
    end
  end
  for _, place in ipairs(places) do
    local on = any[place] == true
    if place.on ~= on then -- each call makes Blizzard read all auras again
      guard(place, containers[place.unit].SetAuraSlotEnabled, containers[place.unit], place.key, on)
      place.on = on
    end
  end
  for unit, container in pairs(containers) do
    container:SetEnabled(any[unit] == true and (unit ~= "cotank" or coTank ~= nil))
  end
end

-- A button whose picture isn't asked for: a /reload makes the ones that are in its place.
local function anyIdle()
  for _, place in ipairs(places) do
    if not place.broken and not plan.by[place.picture.sign] then return true end
  end
  return false
end

-- Once for each advice: what has no room on the screen.
local function tell()
  if #plan.left == 0 then return end
  local advice = crowded and anyIdle() and "Type /reload to make room." or "Hide some on the Auras page."
  if told[advice] then return end
  told[advice] = true
  local from, named = {}, {}
  for _, doc in ipairs(plan.left) do
    if not named[doc] then
      named[doc] = true
      from[#from + 1] = Rules.BossName(doc)
    end
  end
  RF.Print(string.format("Guild pictures: %d didn't fit, from: %s. %s", #plan.left, table.concat(from, ", "), advice))
end

local function apply()
  local difficulty, identity, data = Rules.Difficulty(), RF.GetPlayerIdentity(), RF.GetData()
  plan = Pictures.Plan(wanted and Rules.Pictures() or {}, function(rule)
    return not Rules.Unseen(rule, difficulty, identity, data and data.roster)
  end, PER_BOSS)
  local locked = isLocked()
  local looksWait = applyLooks(locked)
  local placesWait = assign(locked)
  pending = looksWait or placesWait
  countGlows()
  findCoTank()
  switch()
  tell()
end

local function update()
  local ok, err = pcall(apply)
  if not ok then Display.Report(FEATURE, err) end
end

--- Whether a rule of this doc is for me, and there is no room for its picture.
function Pictures.IsLeftOut(rule, doc)
  if not wanted or not plan then return false end
  local sign = signature(rule)
  return (plan.out[rule.id] or plan.out[sign] or plan.out[sign .. "@" .. tostring(doc)]) == true
end

--- Look at the rules, the settings and who I am again. `active` is false while Auras is off
--- or not where it should show. Safe at any time, also in a fight.
function Pictures.Update(active)
  wanted = active == true and Pictures.IsWanted()
  if wanted or places[1] or glowButtons > 0 then update() end
end

function Pictures.IsPending()
  return pending
end

function Pictures.Retry()
  if pending and not isLocked() then update() end
end

--- A boss fight starts or ends.
function Pictures.OnBoss()
  if not places[1] then return end
  local ok, err = pcall(switch)
  if not ok then Display.Report(FEATURE, err) end
end

function Pictures.SetPreviewing(on)
  previewing = on
  if root then root:SetShown(not on) end
end
