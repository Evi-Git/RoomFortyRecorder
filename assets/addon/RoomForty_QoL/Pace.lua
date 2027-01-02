-- [RoomForty_QoL] Pace: a bar and a number that say how we do against our last kill (or
-- our best pull) at this second of a raid boss fight (Wave 6.6a). Off by default.
--
-- The game hides a boss's health from us. We hand it a straight line with the old pull's
-- health in it, it puts today's in and draws the difference. We never learn the number:
-- nothing here can say it, play a sound by it, send it or save it.

local RF = _G.RoomForty
local QoL = RF.QoL
local Pace = {}
QoL.Pace = Pace

-- How the server writes an old pull: tools/addon/pace-contract.json.
local STEP = 3 -- seconds from one value of `hp` to the next
local MAX_POINTS = 400
Pace.STEP, Pace.MAX_POINTS = STEP, MAX_POINTS

local REDRAW_SECONDS = 0.5
local QUIET_SECONDS = 10 -- before this a pull says nothing yet
local FULL = 5 -- points ahead that fill the bar, and points behind that empty it
local COLOR_POINTS = 1 -- and that make it all green or all red
local FILL_ALPHA = 0.55
local BOSS = "boss1" -- the contract has only fights with one boss
-- `/tk pace test`: whoever is there against half of their health.
local TEST_HEALTH, TEST_FULL, TEST_TEXT = 50, 25, "test: against 50% health"

local DIFFICULTIES = { [14] = "Normal", [15] = "Heroic", [16] = "Mythic" }
local ORDER = { 16, 15, 14 }

local pull = nil -- what this pull is compared with (`Pace.Read`), and when it began
local testing = false
local ticker = nil
local line, colors, share -- the curves the game draws with
local colorWay = nil -- which of COLOR_WAYS the game takes; nil: none, it stays white
local told = false
local display, makeFrame

function Pace.IsOn()
  return QoL.IsEnabled() and QoL.Get("qol.pace", false) == true
end

-- ---- What the game hides ---------------------------------------------------
-- The only functions that hold a hidden value. Each goes from the game's answer straight
-- into a widget: no operator, `if` or table may touch one, or the game throws an error.

local function paceInto(d, unit)
  local points = UnitHealthPercent(unit, true, line)
  d.bar:SetValue(points)
  d.number:SetFormattedText("%+.1f%%", points)
end

local function nameInto(d, unit)
  local name = UnitName(unit)
  d.name:SetText(name)
end

-- From 12.2 a widget only takes a hidden color that the game has marked as one. What the
-- health call answers isn't marked; what the curve itself answers is.
local function markedColorInto(d, unit)
  local color = colors:Evaluate(UnitHealthPercent(unit, true, share))
  d.bar:SetStatusBarColor(color.r, color.g, color.b, FILL_ALPHA)
  d.number:SetTextColor(color.r, color.g, color.b, 1)
end

-- Before 12.2 a color curve refuses a hidden health, but the health call takes the curve.
local function colorInto(d, unit)
  local color = UnitHealthPercent(unit, true, colors)
  d.bar:SetStatusBarColor(color.r, color.g, color.b, FILL_ALPHA)
  d.number:SetTextColor(color.r, color.g, color.b, 1)
end

-- The same, should it answer with the parts of the color: Blizzard doesn't say which.
local function colorPartsInto(d, unit)
  local r, g, b = UnitHealthPercent(unit, true, colors)
  d.bar:SetStatusBarColor(r, g, b, FILL_ALPHA)
  d.number:SetTextColor(r, g, b, 1)
end

-- ---- End of what the game hides --------------------------------------------

local COLOR_WAYS = { markedColorInto, colorInto, colorPartsInto }

local function plainColor(d, key)
  local c = RF.Theme.GetColor(key)
  d.bar:SetStatusBarColor(c[1], c[2], c[3], FILL_ALPHA)
  d.number:SetTextColor(c[1], c[2], c[3], 1)
end

local function newCurve()
  local curve = C_CurveUtil.CreateCurve()
  curve:SetType(Enum.LuaCurveType.Linear)
  return curve
end

local green, white, red
local function newColors()
  local function themed(key)
    local c = RF.Theme.GetColor(key)
    return CreateColor(c[1], c[2], c[3], 1)
  end
  green, white, red = themed("statusGreen"), themed("textPrimary"), themed("statusRed")
  colors = C_CurveUtil.CreateColorCurve()
  colors:SetType(Enum.LuaCurveType.Linear)
  share = newCurve() -- the health as it is, 0 to 1
  share:AddPoint(0, 0)
  share:AddPoint(1, 1)
  colorWay = Enum.SecretCapability ~= nil and 1 or 2 -- the marks came with 12.2
end

--- False where the game can't draw it.
local function ready()
  if line then return true end
  local ok, curve = pcall(newCurve)
  if not ok or type(UnitHealthPercent) ~= "function" then return false end
  line = curve
  pcall(newColors)
  return true
end

-- Only our own numbers go into the curves. `health` is the old pull's, in percent; the
-- game looks up today's, 0 to 1.
local function aim(health)
  line:ClearPoints()
  line:AddPoint(0, health)
  line:AddPoint(1, health - 100)
end

-- Past its last point a curve stays as it is there.
local function aimColors(health)
  colors:ClearPoints()
  if health >= COLOR_POINTS then colors:AddPoint((health - COLOR_POINTS) / 100, green) end
  colors:AddPoint(health / 100, white)
  if health <= 100 - COLOR_POINTS then colors:AddPoint((health + COLOR_POINTS) / 100, red) end
end

local function paint(d, unit, health)
  while colorWay do
    if pcall(aimColors, health) and pcall(COLOR_WAYS[colorWay], d, unit) then return end
    colorWay = colorWay < #COLOR_WAYS and colorWay + 1 or nil
  end
  plainColor(d, "textPrimary")
end

local function exists(unit)
  local there = UnitExists(unit)
  return not RF.IsSecret(there) and there == true
end

--- Draws `unit` against `health`. False when the game refuses.
local function draw(d, unit, health, full, text)
  d.bar:SetMinMaxValues(-full, full)
  if not pcall(aim, health) or not pcall(paceInto, d, unit) then
    if not told then
      told = true
      RF.PrintError("The game doesn't let us draw the pace bar.")
    end
    return false
  end
  if not pcall(nameInto, d, unit) then d.name:SetText("") end
  paint(d, unit, health)
  d.what:SetText(text)
  return true
end

-- ---- The old pulls ---------------------------------------------------------

local function between(value, low, high)
  return type(value) == "number" and value >= low and value <= high
end

--- "last kill, Dec 29" or "best pull, Dec 30, 12% left".
local function describe(which, record)
  local text = which == "kill" and "last kill" or "best pull"
  if between(record.at, 1e9, 1e10) then
    text = text .. ", " .. string.gsub((_G.date or os.date)("%b %d", record.at), " 0", " ")
  end
  if which == "best" and between(record.left, 0, 1000) then
    local left = record.left / 10
    text = text .. string.format(left < 10 and left % 1 > 0 and ", %.1f%% left" or ", %.0f%% left", left)
  end
  return text
end

--- One pull of an entry of the contract, `which` being "kill" or "best". Nil when it isn't
--- there or not all of it can be read.
function Pace.Read(entry, which)
  local record = type(entry) == "table" and entry[which]
  if type(record) ~= "table" or type(record.hp) ~= "string" then return nil end
  local values, n = {}, 0
  for field in string.gmatch(record.hp .. ",", "([^,]*),") do
    local value = tonumber(field)
    if not between(value, 0, 1000) then return nil end
    if n == MAX_POINTS then break end
    n = n + 1
    values[n] = value
  end
  local seconds = between(record.seconds, 1, 1e5) and record.seconds or nil
  local covers = (n - 1) * STEP
  -- It stops well before the pull did: the boss got health back there.
  local cut = seconds == nil or seconds - covers > 2 * STEP
  return {
    values = values, covers = covers, seconds = seconds, cut = cut,
    died = which == "kill" and not cut, text = describe(which, record),
  }
end

--- The health a boss had `t` seconds into an old pull, in percent. Nil where that can't be
--- compared: past a wipe, or past the second where the boss got health back. Past a kill
--- it is 0.
function Pace.HealthAt(old, t)
  local values = old.values
  local at = math.max(0, t) / STEP
  local i = math.floor(at)
  local from, to = values[i + 1], values[i + 2]
  if from and (to or at == i) then
    return (from + ((to or from) - from) * (at - i)) / 10
  end
  if not old.died then return nil end
  local past, rest = t - old.covers, old.seconds - old.covers
  if past >= rest then return 0 end
  return values[#values] * (1 - past / rest) / 10
end

local function choice()
  if QoL.Get("qol.paceWith", "kill") == "best" then return "best", "kill" end
  return "kill", "best"
end

local function entries()
  local data = RF.GetData()
  return data and type(data.pace) == "table" and data.pace or nil
end

--- What a pull of this boss is compared with, and the pull it isn't. Nil without one.
function Pace.For(encounterId, difficultyId)
  local difficulty, all = RF.RaidDifficulty(difficultyId), entries()
  if not all or not DIFFICULTIES[difficulty] then return nil end
  local entry, first, second = all[encounterId .. "-" .. difficulty], choice()
  local used, other = Pace.Read(entry, first), Pace.Read(entry, second)
  if used then return used, other, second end
  return other, nil, first
end

-- ---- The bar ---------------------------------------------------------------

local function create(name, parent)
  local d = CreateFrame("Frame", name, parent)
  d.body = CreateFrame("Frame", nil, d, "BackdropTemplate")
  d.body:SetPoint("TOPLEFT", d, "TOPLEFT", 0, 0)
  d.bar = CreateFrame("StatusBar", nil, d.body)
  d.bar:SetPoint("TOPLEFT", d.body, "TOPLEFT", 1, -1)
  d.bar:SetPoint("BOTTOMRIGHT", d.body, "BOTTOMRIGHT", -1, 1)
  d.middle = d.bar:CreateTexture(nil, "OVERLAY", nil, -1) -- the same as then; under the words
  d.middle:SetPoint("CENTER", d.bar, "CENTER", 0, 0)
  d.name = d.bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  d.number = d.bar:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  d.what = d:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
  return d
end

local function style(d)
  local width = tonumber(QoL.Get("qol.paceWidth")) or 220
  local height = tonumber(QoL.Get("qol.paceHeight")) or 20
  local font = tonumber(QoL.Get("qol.paceFontSize")) or 13
  local small = math.max(9, font - 2)
  d:SetSize(width, height + 3 + small + 2)
  d.body:SetSize(width, height)
  RF.Theme.ApplyBackdrop(d.body, "barBg", "borderHairline")
  d.bar:SetStatusBarTexture(RF.Theme.GetBarTexture())
  local c = RF.Theme.GetColor("textPrimary")
  d.middle:SetColorTexture(c[1], c[2], c[3], 0.9)
  d.middle:SetSize(2, height - 2)

  -- Fixed boxes, never measured ones: name and number are hidden from us.
  local numberWidth = math.ceil(font * 4.4)
  RF.Theme.StyleFontString(d.number, font, "textPrimary", "hud")
  d.number:ClearAllPoints()
  d.number:SetPoint("RIGHT", d.bar, "RIGHT", -5, 0)
  d.number:SetWidth(numberWidth)
  d.number:SetJustifyH("RIGHT")
  d.number:SetWordWrap(false)
  RF.Theme.StyleFontString(d.name, font, "textPrimary", "hud")
  d.name:ClearAllPoints()
  d.name:SetPoint("LEFT", d.bar, "LEFT", 6, 0)
  d.name:SetPoint("RIGHT", d.bar, "RIGHT", -(numberWidth + 9), 0)
  d.name:SetJustifyH("LEFT")
  d.name:SetWordWrap(false)
  RF.Theme.StyleFontString(d.what, small, "textSoft", "hud")
  d.what:ClearAllPoints()
  d.what:SetPoint("TOPLEFT", d.body, "BOTTOMLEFT", 2, -3)
  d.what:SetWidth(width - 4)
  d.what:SetJustifyH("LEFT")
  d.what:SetWordWrap(false)
end

local function plain(d, name, points, full, text)
  d.bar:SetMinMaxValues(-full, full)
  d.bar:SetValue(points or 0)
  d.number:SetText(points and string.format("%+.1f%%", points) or "")
  d.name:SetText(name)
  d.what:SetText(text)
end

local function sample(d)
  plain(d, "Boss", 2.4, FULL, choice() == "best" and "best pull, Dec 30, 12% left" or "last kill, Dec 29")
  plainColor(d, "statusGreen")
end

local function drawTest(d)
  local unit = exists(BOSS) and BOSS or "target"
  if exists(unit) then return draw(d, unit, TEST_HEALTH, TEST_FULL, TEST_TEXT) end
  plain(d, "Pick a target", nil, TEST_FULL, TEST_TEXT)
  plainColor(d, "textPrimary")
  return true
end

local function stop()
  if ticker then ticker:Cancel() end
  ticker = nil
  if display.frame then display.frame:Hide() end
end

local function redraw()
  local d, shown = display.frame, false
  if pull then
    local t = RF.Now() - pull.startedAt
    local health = Pace.HealthAt(pull, t)
    if not health then
      pull = nil
    elseif t >= QUIET_SECONDS and exists(BOSS) then
      shown = draw(d, BOSS, health, FULL, pull.text)
    end
  end
  if testing and not pull then shown = drawTest(d) end -- a real one is never mixed with it
  if pull or testing then
    d:SetShown(shown)
  else
    stop()
  end
end

local function update()
  if display.previewing or not QoL.IsEnabled() or not (pull or testing) or not ready() then
    stop()
    return
  end
  makeFrame()
  ticker = ticker or C_Timer.NewTicker(REDRAW_SECONDS, redraw)
  redraw()
end

-- A pull that starts, one still running after a /reload, or one we are switched on in.
local function begin()
  local bus = RF.EncounterBus.GetState()
  pull = nil
  -- Without an id we didn't see the fight start, so its clock is a guess.
  if bus.inEncounter and bus.encounterId then
    pull = Pace.For(bus.encounterId, bus.difficultyId)
    if pull then pull.startedAt = bus.startedAt end
  end
  update()
end

local function finish()
  pull = nil
  update()
end

local EVENTS = { ENCOUNTER_STARTED = begin, ENCOUNTER_RECOVERED = begin, ENCOUNTER_ENDED = finish }

function Pace.Refresh()
  local on = Pace.IsOn()
  for event, fn in pairs(EVENTS) do
    if on then RF.RegisterCallback(event, Pace, fn) else RF.UnregisterCallback(event, Pace) end
  end
  testing = testing and QoL.IsEnabled()
  if on then begin() else finish() end
end

-- ---- `/tk pace` ------------------------------------------------------------

local function bossWindow()
  local reminders = RF.GetModule("Reminders")
  return reminders and reminders.TimelineWindow
end

local function bossName(encounterId)
  local window = bossWindow()
  return window and window.BossName(encounterId) or "Boss " .. encounterId
end

local function length(old)
  if not old.seconds then return "" end
  local clock = QoL.CombatTimer.Format
  return string.format(old.cut and " (%s, only the first %s)" or " (%s)", clock(old.seconds), clock(old.covers))
end

--- "last kill, Dec 29 (5:42) · also best pull, Dec 22, 12% left (4:10)": the first is used.
local function describeFor(encounterId, difficulty)
  local used, other, missing = Pace.For(encounterId, difficulty)
  if not used then return "can't be read. Sync with the Toolkit, then /reload" end
  local rest = missing == "kill" and "no kill yet" or "no wipe to compare with"
  if other then rest = "also " .. other.text .. length(other) end
  return used.text .. length(used) .. " · " .. rest
end

function Pace.List()
  local all = entries()
  if not RF.GetData() then
    RF.Print("Not synced yet. Run the Toolkit app and type /reload in game.")
    return
  elseif not all then
    RF.Print("Pace: no old pulls in your data. The guild server may need its update, or you can't see plans.")
    return
  end
  local found, seen = {}, {}
  for key in pairs(all) do
    local encounterId, difficulty = string.match(tostring(key), "^(%d+)%-(%d+)$")
    encounterId, difficulty = tonumber(encounterId), tonumber(difficulty)
    if encounterId and DIFFICULTIES[difficulty] then
      if not seen[encounterId] then found[#found + 1] = encounterId end
      seen[encounterId] = true
    end
  end
  table.sort(found)
  if #found == 0 then
    RF.Print("Pace: no pull of ours to compare with yet.")
  else
    RF.Print("Pace compares with the first pull on each line.")
  end
  for _, encounterId in ipairs(found) do
    for _, difficulty in ipairs(ORDER) do
      if all[encounterId .. "-" .. difficulty] ~= nil then
        RF.Print(string.format("%s, %s: %s", bossName(encounterId), DIFFICULTIES[difficulty],
          describeFor(encounterId, difficulty)))
      end
    end
  end
  local without, window = {}, bossWindow()
  for _, boss in ipairs(window and window.Bosses() or {}) do
    if not seen[boss.encounterId] then without[#without + 1] = window.BossName(boss.encounterId) end
  end
  if #without > 0 then
    RF.Print("No pace for " .. table.concat(without, ", ") .. ": no pull of ours with a log, or more than one boss.")
  end
  if not Pace.IsOn() then RF.Print("The bar is off. Switch it on in /tk, Fight counters.") end
end

function Pace.Test(arg)
  if testing or RF.IsCancelWord(arg) then
    RF.Print(testing and "Pace test ended." or "No pace test is running.")
    testing = false
    update()
  elseif not QoL.IsEnabled() then
    RF.PrintError("Group and comfort tools are off. Switch them on in /tk first.")
  elseif not ready() then
    RF.PrintError("This version of the game can't draw the pace bar.")
  else
    RF.Preview.Exit()
    testing = true
    RF.Print("Pace test: target an enemy and hit it. The bar fills from 75% down to 25% of its health."
      .. " In a boss fight it shows the boss. /tk pace test again ends it.")
    update()
  end
end

function Pace.Command(input)
  local sub, arg = string.match(RF.Trim(input or ""), "^(%S*)%s*(.*)$")
  sub = string.lower(sub)
  if sub == "" then
    Pace.List()
  elseif sub == "test" then
    Pace.Test(arg)
  else
    RF.Print("Use /tk pace or /tk pace test [cancel].")
  end
end

display = {
  id = "pace", label = "Pace", prefix = "qol.pace",
  anchorKey = "qolPace", frameName = "RoomFortyQoLPace",
  anchor = { point = "TOPLEFT", relPoint = "CENTER", savePoint = "TOPLEFT", x = 380, y = 216 },
  rows = {
    { kind = "slider", key = "qol.paceWidth", label = "Bar width", min = 140, max = 420, step = 4 },
    { kind = "slider", key = "qol.paceHeight", label = "Bar height", min = 14, max = 40, step = 1 },
    { kind = "slider", key = "qol.paceFontSize", label = "Text size", min = 10, max = 24, step = 1 },
  },
  create = create, style = style, sample = sample, refresh = Pace.Refresh, lazy = true,
}
if RF.IsWoW then
  makeFrame = QoL.RegisterDisplay(display)
  RF.RegisterCallback("PACE_CMD", Pace, function(_, input) Pace.Command(input) end)
end

return Pace
