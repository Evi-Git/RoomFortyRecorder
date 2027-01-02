-- [RoomForty_Auras] For healers: a glow on the raid frame of everyone with a debuff I
-- can dispel, and a list with one row per raider, their debuff as a bar. For everyone: the
-- glows of the guild's pictures (Pictures.lua says which, and when).
--
-- Each raider gets a seat: one of Blizzard's aura containers with a button for the glow,
-- one for the row and some for the pictures. Those buttons are locked in a fight, so they
-- hang on plain frames of ours, and only these are moved. Nothing hangs on a raid frame or
-- is written to it, and we never learn who has a debuff.

local RF = _G.RoomForty
local Auras = RF.Auras
local Display = Auras.Display
local Healers = {}
Auras.Healers = Healers

-- Auras makes at most 30 containers, and the displays have one each.
Healers.MAX = 30 - #Display.LIST

Healers.OVERVIEW = { id = "overview", key = "auras.overview", anchorKey = "aurasOverview", label = "Debuffs of the raid",
  style = "bars", ownName = true, harmful = true, size = 20,
  default = { point = "TOPLEFT", relPoint = "CENTER", x = 386, y = -80 } }
local GLOW, BOTH = { label = "Raid frame glows" }, { label = "Auras for healers" } -- for errors
local PICTURE = { label = "Guild pictures on raid frames" }

local GLOW_FILTER = "HARMFUL|RAID" -- debuffs I can dispel myself
local PICTURE_COLOR = "statusAmber" -- not one of Blizzard's for a dispel type
local DIM = 0.4
Healers.OVER_ROW = 5 -- frame levels from a plain row to the bar on it
local LOOK_AGAIN = { 2, 4, 8 } -- seconds: raid-frame addons, and LibGetFrame, take a moment
local ROLES = { TANK = 1, HEALER = 2, DAMAGER = 3 }

local root, list = nil, nil -- what the containers hang in, and the rows
local seats = {} -- never more than Room(): a frame can't be taken down again
local claimed, claims = {}, 0 -- the kinds of button every seat has, for good
local glowLook, listLook = nil, nil -- what the buttons look like now
local perColumn, lastRow = 1, 0
local wanted, glowOn, listOn = false, false, false
local pictures, buttons = {}, 0 -- the guild's glows for now, and how many buttons each seat has for them
local NOTHING = { maxDuration = 0 } -- filters that no aura passes
local previewing, pending, soon = false, false, false
local tries, waiting, respec, turn = 0, false, false, 0
local known = {} -- by name, as last read: a class or role the game hides in a fight is this
local sat = { size = 0, raid = false, sure = false } -- the group the seats are for; `sure`: whose is whose
local owed = false -- one more look: some raid-frame addons sort a moment after the event

-- A game call's answers, or nil when it fails or they are hidden.
local function ask(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c = pcall(fn, ...)
  if not ok or RF.IsSecret(a) or RF.IsSecret(b) or RF.IsSecret(c) then return nil end
  return a, b, c
end

-- ---- Room ---------------------------------------------------------------------

--- How many raiders can have a seat: pictures on me and my co-tank take one each.
function Healers.Room()
  return Healers.MAX - (Auras.Pictures and Auras.Pictures.Containers() or 0)
end

-- One more button on every seat, if 150 in all allow it. What has one keeps it.
local function claim(key)
  local most = Auras.Pictures and Auras.Pictures.PerRaider() or 2
  if not claimed[key] and claims < most then
    claimed[key], claims = true, claims + 1
  end
  return claimed[key] == true
end

-- "auras.healWho" and my role. Nil: my role isn't known yet, as at a login.
local function isForMe()
  if RF.Profile.Get("auras.healWho") == "everyone" then return true end
  local role = select(5, RF.GetSpecInfo())
  if not role or RF.IsSecret(role) then role = ask(UnitGroupRolesAssigned, "player") end
  if not role or role == "NONE" then return nil end
  return role == "HEALER"
end

local toldFull = false
-- Whether a switch is on, can be for my role, and there is room. There is none only when
-- that came after the guild's pictures took it.
local function claimFor(setting, key)
  if RF.Profile.Get(setting) ~= true or isForMe() == false then return false end
  if claim(key) then return true end
  if wanted and not toldFull then
    toldFull = true
    RF.Print("Auras for healers: the guild's pictures took the room. Type /reload to make some.")
  end
  return false
end

--- How many of `count` guild glows have room, after the two for healers.
function Healers.ClaimGlows(count)
  if count == 0 then return 0 end
  claimFor("auras.glow", "glow")
  claimFor("auras.overview", "row")
  for i = 1, count do
    if not claim("pic" .. i) then return i - 1 end
  end
  return count
end

-- ---- Who ---------------------------------------------------------------------

--- Who gets a seat, in the order of the rows: tanks, healers, damage dealers, each by
--- name. With more than `max`, the last raid groups get none. Pure.
function Healers.Choose(people, max)
  local out, place = {}, {}
  for i, person in ipairs(people) do out[i], place[person] = person, i end
  table.sort(out, function(a, b)
    if a.group ~= b.group then return a.group < b.group end
    return place[a] < place[b]
  end)
  for i = #out, max + 1, -1 do out[i] = nil end
  table.sort(out, function(a, b)
    local roleA, roleB = ROLES[a.role] or 4, ROLES[b.role] or 4
    if roleA ~= roleB then return roleA < roleB end
    return a.name < b.name
  end)
  return out
end

local function isHidden(unit)
  if type(UnitName) ~= "function" then return false end
  local ok, short, realm = pcall(UnitName, unit)
  return ok and (RF.IsSecret(short) or RF.IsSecret(realm))
end

-- The group; whether someone's name isn't known yet (no seat until it is); and whether
-- the game hides names now, so that nobody can be told from anybody.
local function readGroup()
  local people, unknown, hidden = {}, false, false
  local function add(unit, group)
    if hidden or isHidden(unit) then
      hidden = true
      return
    end
    local short, realm = ask(UnitName, unit)
    if not short or short == (UNKNOWNOBJECT or "Unknown") then
      unknown = true
      return
    end
    local name = realm and realm ~= "" and short .. "-" .. realm or short
    local _, class = ask(UnitClass, unit)
    local before = known[name] or {}
    people[#people + 1] = { unit = unit, short = short, name = name, class = class or before.class,
      group = group or before.group or 1, role = ask(UnitGroupRolesAssigned, unit) or before.role }
  end
  local size, raid = ask(GetNumGroupMembers) or 0, ask(IsInRaid) == true
  if raid then
    for i = 1, size do
      local _, _, group = ask(GetRaidRosterInfo, i)
      add("raid" .. i, group)
    end
  else
    add("player")
    for i = 1, size - 1 do add("party" .. i) end
  end
  if not hidden then
    known = {}
    for _, person in ipairs(people) do known[person.name] = person end
  end
  return people, unknown, hidden, size, raid
end

-- ---- How it looks (the live ones and the sample) -------------------------------

function Healers.ListLook()
  local look = Display.Look(Healers.OVERVIEW)
  look.columns = Display.Number("auras.overviewColumns", 2, 1, 5)
  look.dim = RF.Profile.Get("auras.overviewEmpty") ~= "hidden"
  look.signature = table.concat({ look.signature, look.columns, tostring(look.dim) }, "|")
  return look
end

function Healers.GlowWidth()
  return Display.Number("auras.glowWidth", 3, 1, 8)
end

--- The top left corner of row `i` in the list. Pure.
function Healers.RowAt(i, rows, look)
  local column = math.floor((i - 1) / rows)
  return column * (look.width + look.spacing), (column * rows + 1 - i) * (look.height + look.spacing)
end

function Healers.RowsPerColumn(count, look)
  return math.max(1, math.ceil(count / look.columns))
end

function Healers.PaintName(text, person)
  local color = RF.Theme.CLASS_COLORS[person.class or ""] or RF.Theme.GetColor("textPrimary")
  text:SetText(person.short)
  text:SetTextColor(color[1], color[2], color[3], 1)
end

--- The plain row under a button: what stands there while someone has no debuff.
function Healers.MakeRow(parent)
  local row = CreateFrame("Frame", nil, parent)
  row.back = row:CreateTexture(nil, "BACKGROUND")
  row.back:SetAllPoints(row)
  row.name = row:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
  row.name:SetJustifyH("LEFT")
  row.name:SetWordWrap(false)
  return row
end

function Healers.StyleRow(row, look)
  row:SetSize(look.width, look.height)
  row:SetAlpha(DIM)
  local bg = RF.Theme.GetColor("barBg")
  row.back:SetColorTexture(bg[1], bg[2], bg[3], bg[4])
  RF.Theme.StyleFontString(row.name, look.text, "textPrimary", "hud")
  row.name:ClearAllPoints()
  row.name:SetPoint("LEFT", row, "LEFT", look.size + 4, 0) -- where the bar has it
  row.name:SetPoint("RIGHT", row, "RIGHT", -4, 0)
end

function Healers.PaintGlow(edges, colorKey)
  local color = RF.Theme.GetColor(colorKey)
  for _, line in ipairs(edges) do line:SetVertexColor(color[1], color[2], color[3], 1) end
end

--- The glow's edges, on a layer of their own so it can pulse.
function Healers.MakeGlow(button)
  local layer = CreateFrame("Frame", nil, button)
  layer:SetAllPoints(button)
  return { layer = layer, edges = Display.MakeEdges(layer, "OVERLAY") }
end

-- ---- Seats -------------------------------------------------------------------

-- Blizzard locks every button at once.
local function isLocked()
  for _, seat in ipairs(seats) do
    if seat.button and not seat.button:CanBeAccessedInContext() then return true end
  end
  return false
end
Healers.IsLocked = isLocked

-- A seat that fails is left alone from then on, and the others go on.
local function guard(seat, feature, fn, ...)
  if seat.broken then return end
  local ok, err = pcall(fn, ...)
  if ok then return end
  seat.broken = true
  Display.Report(feature, err)
  if seat.row then seat.row:Hide() end
  pcall(seat.container.SetEnabled, seat.container, false)
end

-- The raid frame that shows this raider. The one we have is kept while its `unit` still
-- is theirs: looking through all frames takes long, and in a vehicle some of them call
-- themselves the pet and aren't found.
local function isStillTheirs(frame, unit)
  if ask(frame.IsVisible, frame) ~= true then return false end
  if ask(frame.GetAttribute, frame, "unit") == unit then return true end
  local parent = ask(frame.GetParent, frame) -- LibGetFrame hands out ElvUI's health bar
  return parent ~= nil and ask(parent.GetAttribute, parent, "unit") == unit
end

local function findFrame(seat)
  local unit, had = seat.person.unit, seat.target or seat.above
  if had and isStillTheirs(had, unit) then return had end
  local ok, frame = pcall(RF.Glow.FindFrame, unit)
  return ok and frame or nil
end

-- Where a raid frame stands, to see that it was lifted.
local function layerOf(frame)
  return tostring(ask(frame.GetFrameStrata, frame)) .. tostring(ask(frame.GetFrameLevel, frame))
end

local function addSlot(seat, key, filter, candidates, feature, build)
  seat.slots[key] = true -- once: a second one of the same name throws
  seat.container:AddAuraSlot(key, filter, {
    candidateFilters = candidates, sortMethod = Display.SortMethod(),
    -- Before Blizzard locks the button, also in a fight.
    initializeFrame = function(button)
      local ok, err = pcall(function()
        button:EnableMouse(false) -- or it eats the clicks on the raid frame
        build(button)
        seat.button = button
      end)
      if not ok then Display.Report(feature, err) end
    end,
  })
  seat.shows[key] = true
end

-- Every call makes Blizzard read all auras again, so only on a change.
local function show(seat, key, on)
  if seat.slots[key] and seat.shows[key] ~= on then
    seat.container:SetAuraSlotEnabled(key, on)
    seat.shows[key] = on
  end
end

local function addPulse(button, layer)
  local pulse = layer:CreateAnimationGroup()
  pulse:SetLooping("BOUNCE")
  local fade = pulse:CreateAnimation("Alpha")
  fade:SetFromAlpha(1)
  fade:SetToAlpha(0.35)
  fade:SetDuration(0.45)
  button:AddAuraShownAnimation(pulse)
end

-- The healers' glow is the outermost, and picture `i` stands inside the ones before it.
local function styleGlow(glow)
  local inset = glow.i and (glow.i - 1 + (claimed.glow and 1 or 0)) * (glowLook.width + 1) or 0
  glow.layer:ClearAllPoints()
  glow.layer:SetPoint("TOPLEFT", glow.button, "TOPLEFT", inset, -inset)
  glow.layer:SetPoint("BOTTOMRIGHT", glow.button, "BOTTOMRIGHT", -inset, inset)
  Display.SizeEdges(glow.edges, glowLook.width)
end

-- `i` is the number of a button for pictures, nil for the healers' glow.
local function buildGlow(seat, key, i)
  seat.holder = seat.holder or CreateFrame("Frame", nil, root)
  addSlot(seat, key, i and "HARMFUL" or GLOW_FILTER, i and NOTHING or nil, i and PICTURE or GLOW, function(button)
    seat.above = seat.above or findFrame(seat)
    seat.layer = seat.layer or seat.above and layerOf(seat.above)
    RF.Glow.RaiseAbove(button, seat.above or root)
    button:SetAllPoints(seat.holder)
    local glow = Healers.MakeGlow(button)
    glow.button, glow.i = button, i
    styleGlow(glow)
    if i then
      Healers.PaintGlow(glow.edges, PICTURE_COLOR)
    else
      Display.ColorByType(button, glow.edges, true)
    end
    seat.glows[key] = glow
    pcall(addPulse, button, glow.layer) -- it also glows without
  end)
end

local function labelOf(person)
  return person.short .. "|" .. tostring(person.class)
end

-- The name on a locked button can't change, so a row stays off until it is right. One in
-- white, as the class wasn't known yet, is right.
local function nameBar(seat, locked)
  local label = labelOf(seat.person)
  if seat.label ~= label and not locked then
    Healers.PaintName(seat.parts.name, seat.person)
    seat.label = label
  end
  return seat.label == label or seat.label == seat.person.short .. "|nil"
end

local function buildBar(seat)
  seat.row = Healers.MakeRow(list)
  Healers.StyleRow(seat.row, listLook)
  local which = RF.Profile.Get("auras.overviewWhich")
  local filter, candidates = Display.Filter(which)
  seat.which = which
  addSlot(seat, "row", filter, candidates, Healers.OVERVIEW, function(button)
    button:SetFrameLevel(seat.row:GetFrameLevel() + Healers.OVER_ROW)
    button:SetPoint("TOPLEFT", seat.row, "TOPLEFT", 0, 0)
    seat.parts = Display.MakeParts(button)
    Display.Dress(button, seat.parts, listLook)
    seat.bar = button
    nameBar(seat, false)
  end)
end

local function newSeat()
  if #seats >= Healers.Room() then return nil end
  if not root then
    root = CreateFrame("Frame", "RoomFortyAuras_healers", UIParent)
    root:SetFrameStrata("MEDIUM")
    root:SetSize(1, 1)
    root:SetPoint("CENTER", UIParent, "CENTER", 0, 0)
    root:SetShown(not previewing)
  end
  local container = Display.NewContainer(root)
  if not container then return nil end
  container:SetAllPoints(root) -- Blizzard sizes it 0 by 0, as it has no groups
  local seat = { container = container, slots = {}, shows = {}, glows = {}, signs = {} }
  seats[#seats + 1] = seat
  return seat
end

local function leave(seat)
  seat.person, seat.target = nil, nil
  if seat.row then seat.row:Hide() end
  if seat.holder then seat.holder:ClearAllPoints() end
  pcall(seat.container.SetEnabled, seat.container, false)
end

-- Everyone in `people` a seat of their own, which stays theirs when `raidN` moves on.
-- On a used seat the name can't change in a fight. So who comes back gets the one with
-- their name again, and their place, and anyone else a new one while there are any.
local function sit(people, locked)
  local here, free = {}, {}
  for _, person in ipairs(people) do here[person.name] = person end
  for _, seat in ipairs(seats) do
    local person = seat.person and here[seat.person.name]
    if person then
      here[person.name] = nil
      seat.moved = seat.moved or seat.person.unit ~= person.unit
      seat.person = person
    else
      if seat.person then leave(seat) end
      if not seat.broken then free[#free + 1] = seat end
    end
  end
  local function give(seat, person)
    here[person.name], seat.person, seat.moved = nil, person, true
  end
  for _, person in ipairs(people) do
    for i, seat in ipairs(free) do
      if here[person.name] and seat.label == labelOf(person) then
        give(table.remove(free, i), person)
        break
      end
    end
  end
  for _, person in ipairs(people) do
    if here[person.name] then
      local seat = locked and newSeat() or table.remove(free, 1) or newSeat()
      if not seat then return end
      seat.at = nil
      give(seat, person)
    end
  end
end

-- Names are hidden: everyone keeps their seat. With someone gone or new, `raidN` may be
-- another player. Glows are still right, they go by the number. Rows have a name on them,
-- and no row beats a wrong name.
local function stay(size, raid)
  local people, last = {}, raid and size or math.max(size - 1, 0)
  local moved = size ~= sat.size or raid ~= sat.raid
  if moved then sat.sure = false end
  for _, seat in ipairs(seats) do
    local person = seat.person
    if person and (raid ~= sat.raid or (tonumber(string.match(person.unit, "%d+$")) or 0) > last) then
      leave(seat)
    elseif person then
      people[#people + 1] = person
      seat.moved = seat.moved or moved
    end
  end
  sat.size, sat.raid = size, raid
  return people
end

-- ---- Raid frames ---------------------------------------------------------------

-- A picture's button gets its filters before it is switched on. When the game refuses them,
-- that one glow stays off, and the next look tries again. One without a picture is off, and
-- once the lock has ended it lets nothing through: so it can never show the last boss's,
-- not even when a later call is refused without telling us.
-- `signs` has whose filters a button has: nil for nothing's, false for not known.
local function switchPicture(seat, i, picture, locked)
  local key, sign = "pic" .. i, picture and picture.sign or nil
  if seat.signs[i] ~= sign and (picture or not locked) then
    local filters = picture and picture.candidates or NOTHING
    local ok, err = pcall(seat.container.SetAuraSlotCandidateFilters, seat.container, key, filters)
    seat.signs[i] = sign
    if not ok then
      seat.signs[i], picture = false, nil
      Display.Report(PICTURE, err)
    end
  end
  guard(seat, PICTURE, show, seat, key, picture ~= nil)
end

local function switchPictures(seat, locked)
  local i = 1
  while seat.slots["pic" .. i] and not seat.broken do
    switchPicture(seat, i, seat.target and pictures[i] or nil, locked)
    i = i + 1
  end
end

-- Hang each glow on its raid frame. True when one wasn't found; then, true when one
-- couldn't be lifted above its frame.
local function hangGlows()
  local missing, low, locked = false, false, isLocked()
  for _, seat in ipairs(seats) do
    if seat.person and seat.holder and not seat.broken then
      local frame = findFrame(seat)
      if frame ~= seat.target or not frame then
        seat.holder:ClearAllPoints()
        seat.target = frame and pcall(seat.holder.SetAllPoints, seat.holder, frame) and frame or nil
      end
      local layer = frame and layerOf(frame)
      if frame and seat.button and (seat.above ~= frame or seat.layer ~= layer) then
        if seat.button:CanBeAccessedInContext() then
          for _, glow in pairs(seat.glows) do guard(seat, GLOW, RF.Glow.RaiseAbove, glow.button, frame) end
          seat.above, seat.layer = frame, layer
        else
          low = true
        end
      end
      guard(seat, GLOW, show, seat, "glow", glowOn and seat.target ~= nil)
      missing = missing or not seat.target
    end
    switchPictures(seat, locked)
  end
  return missing, low
end

-- ---- Applying ------------------------------------------------------------------

-- A changed look is put on everything at once, or not at all while buttons are locked.
local function applyLooks(locked)
  local waits = false
  if glowOn or buttons > 0 then
    local width = Healers.GlowWidth()
    local signature = width .. tostring(claimed.glow)
    if glowLook and glowLook.signature ~= signature and locked then
      waits = true
    elseif not glowLook or glowLook.signature ~= signature then
      glowLook = { width = width, signature = signature }
      for _, seat in ipairs(seats) do
        for _, glow in pairs(seat.glows) do guard(seat, GLOW, styleGlow, glow) end
      end
    end
  end
  if listOn then
    local look = Healers.ListLook()
    if listLook and listLook.signature ~= look.signature and locked then
      waits = true
    elseif not listLook or listLook.signature ~= look.signature then
      listLook = look
      list:SetSize(look.width, look.height)
      for _, seat in ipairs(seats) do
        if seat.bar then
          guard(seat, Healers.OVERVIEW, function()
            Healers.StyleRow(seat.row, look)
            Display.Dress(seat.bar, seat.parts, look)
            seat.label = nil -- styling painted over the class color
          end)
        end
      end
    end
  end
  return waits
end

-- Which debuffs: Blizzard lets this change at any time.
local function applyFilter(seat)
  local which = RF.Profile.Get("auras.overviewWhich")
  if seat.which == which then return end
  local filter, candidates = Display.Filter(which)
  seat.container:SetAuraSlotFilterString("row", filter)
  seat.container:SetAuraSlotCandidateFilters("row", candidates)
  seat.which = which
end

local function setUnit(seat)
  if not seat.moved and not respec then return end
  seat.container:SetUnit(seat.person.unit)
  seat.container:UpdateAllAuras() -- the same unit can be another player now
  seat.moved = false
end

local function setGlow(seat)
  if not glowOn then
    show(seat, "glow", false)
  elseif not seat.slots.glow then
    buildGlow(seat, "glow")
  end
end

local function makePictures(seat)
  for i = 1, buttons do
    if not seat.slots["pic" .. i] then buildGlow(seat, "pic" .. i, i) end
  end
end

local function setBar(seat, locked)
  if not listOn then return show(seat, "row", false) end
  if not seat.slots.row then buildBar(seat) end
  applyFilter(seat)
  show(seat, "row", seat.bar ~= nil and sat.sure and nameBar(seat, locked))
end

local function placeRows(people, locked)
  if not locked or lastRow == 0 then
    perColumn, lastRow = Healers.RowsPerColumn(#people, listLook), #people
    local at = {}
    for i, person in ipairs(people) do at[person] = i end
    for _, seat in ipairs(seats) do seat.at = seat.person and at[seat.person] end
  end
  for _, seat in ipairs(seats) do
    if seat.person and seat.row and not seat.broken then
      if not seat.at then -- came in the fight: at the end, so nobody else moves
        lastRow = lastRow + 1
        seat.at = lastRow
      end
      local x, y = Healers.RowAt(seat.at, perColumn, listLook)
      seat.row:ClearAllPoints()
      seat.row:SetPoint("TOPLEFT", list, "TOPLEFT", x, y)
      Healers.PaintName(seat.row.name, seat.person)
      seat.row:SetShown(listLook.dim and sat.sure)
    end
  end
end

local function hideRows()
  lastRow = 0
  for _, seat in ipairs(seats) do
    if seat.row then seat.row:Hide() end
  end
end

local function rest()
  pending, pictures, buttons = false, {}, 0
  hideRows()
  -- Nothing stays on someone else's frame, and whoever comes back is read again.
  sat.sure = false
  for _, seat in ipairs(seats) do
    seat.target, seat.moved = nil, true
    if seat.holder then seat.holder:ClearAllPoints() end
    pcall(seat.container.SetEnabled, seat.container, false)
  end
end

local function makeList()
  list = CreateFrame("Frame", "RoomFortyAuras_overview", UIParent)
  list:SetFrameStrata("MEDIUM")
  list:SetShown(not previewing)
  local at = Healers.OVERVIEW.default
  RF.Mover.RegisterAnchor(Healers.OVERVIEW.anchorKey, list,
    { point = at.point, relPoint = at.relPoint, x = at.x, y = at.y, savePoint = "TOPLEFT" })
end

local function apply()
  glowOn = wanted and claimFor("auras.glow", "glow")
  listOn = wanted and claimFor("auras.overview", "row")
  if (glowOn or listOn) and not isForMe() then glowOn, listOn = false, false end
  pictures, buttons = {}, 0
  if wanted and Auras.Pictures then pictures, buttons = Auras.Pictures.Glows() end
  if not glowOn and not listOn and buttons == 0 then return rest() end

  if listOn and not list then makeList() end
  local locked = isLocked()
  local waits = applyLooks(locked)
  local group, unknown, hidden, size, raid = readGroup()
  if hidden then
    group = stay(size, raid)
  else
    sat.size, sat.raid, sat.sure = size, raid, true
  end
  local people = Healers.Choose(group, Healers.Room())
  if not hidden then sit(people, locked) end
  for _, seat in ipairs(seats) do
    if seat.person then
      guard(seat, BOTH, setUnit, seat)
      guard(seat, GLOW, setGlow, seat)
      guard(seat, PICTURE, makePictures, seat)
      guard(seat, Healers.OVERVIEW, setBar, seat, locked)
      guard(seat, BOTH, seat.container.SetEnabled, seat.container, true)
    end
  end
  respec = false
  if listOn then placeRows(people, locked) else hideRows() end
  local missing = false
  if glowOn or buttons > 0 then
    missing = hangGlows()
  else
    for _, seat in ipairs(seats) do switchPictures(seat, locked) end -- one can be on from before
  end
  -- After a fight once more: sorted, renamed, and with the raid frames made by then.
  pending = waits or missing or hidden or isLocked()
  return missing or unknown
end

-- The looks start over. One still to come was up to eight seconds away: it does nothing.
local function changed()
  tries, owed, waiting, turn = 0, true, false, turn + 1
end

local function update()
  local ok, again = pcall(apply)
  if not ok then return Display.Report(BOTH, again) end
  local after = (again or owed and (glowOn or buttons > 0)) and not waiting and LOOK_AGAIN[tries + 1]
  if not after then return end
  tries, waiting, owed = tries + 1, true, false
  local mine = turn
  C_Timer.After(after, function()
    if mine ~= turn then return end
    waiting = false
    update()
    Auras.WatchPending()
  end)
end

--- Look at the settings, the group and the raid frames again. `active` is false while
--- Auras is off or not where it should show. Safe at any time, also in a fight.
function Healers.Update(active)
  wanted = active == true and (RF.Profile.Get("auras.glow") == true or RF.Profile.Get("auras.overview") == true
    or Auras.Pictures ~= nil and Auras.Pictures.AnyOnRaid())
  changed()
  update()
  if previewing then Healers.SetPreviewing(true) end -- the sample glow looks the new way
end

--- The group, a role or my spec changed. Next frame: raid-frame addons use the same
--- events. True when a look is coming.
function Healers.Later(newSpec)
  respec = respec or newSpec == true -- what I can dispel is another set now
  changed()
  if soon then return true end
  if not wanted then return false end
  soon = true
  C_Timer.After(0, function()
    soon = false
    Auras.Settle() -- the pictures first: they say which glows
    update()
    Auras.WatchPending()
  end)
  return true
end

--- A fight starts: the last moment to catch a raid frame that was moved or remade.
function Healers.OnFightStart()
  if not glowOn and buttons == 0 then return end
  local missing, low = hangGlows()
  pending = pending or missing or low
end

--- A boss fight starts or ends: other pictures show.
function Healers.OnBoss()
  if buttons == 0 then return end
  pictures = Auras.Pictures.Glows()
  local locked = isLocked()
  for _, seat in ipairs(seats) do switchPictures(seat, locked) end
  pending = true -- after the fight the buttons are emptied
end

function Healers.IsPending()
  return pending
end

function Healers.Retry()
  if not pending or isLocked() then return end
  changed()
  update()
end

-- Move on screen: the glow on my own raid frame, when I have one.
local sample = nil
local function showSample(on)
  if sample then sample:Hide() end
  local mine = RF.Profile.Get("auras.glow") == true
  if not on or not Auras.IsOn() or not mine and not (Auras.Pictures and Auras.Pictures.AnyOnRaid()) then return end
  local frame = nil
  for _, person in ipairs((readGroup())) do
    if person.unit == "player" or ask(UnitIsUnit, person.unit, "player") then
      frame = RF.Glow.FindFrame(person.unit)
      break
    end
  end
  if not frame then return end
  if not sample then
    sample = CreateFrame("Frame", nil, UIParent)
    sample.edges = Healers.MakeGlow(sample).edges
  end
  RF.Glow.RaiseAbove(sample, frame)
  sample:ClearAllPoints()
  if not pcall(sample.SetAllPoints, sample, frame) then return end
  Display.SizeEdges(sample.edges, Healers.GlowWidth())
  Healers.PaintGlow(sample.edges, mine and "accentCyan" or PICTURE_COLOR)
  sample:Show()
end

function Healers.SetPreviewing(on)
  previewing = on
  if root then root:SetShown(not on) end
  if list then list:SetShown(not on) end
  showSample(on)
end
