-- [RoomForty_Loot] `/tk loot`: status, the on/off switch, and a made-up session
-- to check the whole flow alone before there are windows. A test session is
-- never sent to anyone and never reaches the ledger.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup
local Session = Loot.Session

local RAIDERS = { "testmage-nowhere", "testpriest-nowhere", "testrogue-nowhere" }
local ITEMS = { "Test Band (ring)", "Test Token (tier)" }
local TEST_USAGE = "/tk loot test [show | award <item> <copy> <name> | undo <item> <copy> | again <item> | skip <item> | end]"

local function shortName(key)
  local name = string.match(key, "^([^%-]+)") or key
  return (string.gsub(name, "^%l", string.upper))
end

--- The newest test session, or nil.
local function current()
  local best
  for _, s in pairs(Loot.Sessions()) do
    if s.x and (not best or s.open.q > best.open.q) then best = s end
  end
  return best
end

local function answerAs(s, i, key, a, note)
  Session.ApplyAnswer(s, i, key, a, note, { 600 }, s.open.q + 1)
end

local function summary(s)
  RF.Print(string.format("Test loot session%s (local only):", s.closed and " (ended)" or ""))
  for i = 1, #s.items do
    local item = s.items[i]
    RF.Print(string.format(" %d. %s x%d, %s", i, ITEMS[i] or item.l, item.c, Session.State(s, i)))
    for _, key in ipairs(Session.Answered(s, i)) do
      local a = Session.Answer(s, i, key)
      local button = Setup.Answer(a.a)
      RF.Print(string.format("    %s: %s%s", shortName(key), button and button.label or a.a,
        a.n and (" (" .. a.n .. ")") or ""))
    end
    for k = 1, item.c do
      local winner = Session.Winner(s, i, k)
      RF.Print(string.format("    copy %d: %s", k, winner and shortName(winner) or "not awarded"))
    end
  end
end

local function start()
  -- Only one test at a time, so old ones don't fill the saved sessions.
  local store = Loot.Sessions()
  for id, s in pairs(store) do
    if s.x then store[id] = nil end
  end
  local sid = Loot.Open({
    b = 0, d = 14, x = true,
    items = { { l = "item:900001::::" }, { l = "item:900001::::" }, { l = "item:900002::::" } },
  })
  local s = Loot.Get(sid)
  s.items[2].token = true
  answerAs(s, 1, RAIDERS[1], "absolute-bis")
  answerAs(s, 1, RAIDERS[2], "major-upgrade", "replaces a weak ring")
  answerAs(s, 1, RAIDERS[3], "tmog")
  answerAs(s, 2, RAIDERS[1], "4p")
  answerAs(s, 2, RAIDERS[2], "2p")
  answerAs(s, 2, RAIDERS[3], "catalyze")
  -- Loot.Open announced it before the token mark and answers were in.
  RF.FireCallback("LOOT_CHANGED", sid, nil)
  return s
end

local function findRaider(s, i, name)
  name = string.lower(name or "")
  for _, key in ipairs(Session.Answered(s, i)) do
    if string.lower(shortName(key)) == name then return key end
  end
  return nil
end

local function runTest(rest)
  local words = {}
  for word in string.gmatch(rest, "%S+") do words[#words + 1] = word end
  local sub, a1, a2, a3 = words[1], words[2], words[3], words[4]
  sub = string.lower(sub or "")
  if sub == "" then return summary(start()) end
  local s = current()
  if not s then
    return RF.PrintError("No test session. Start one with /tk loot test.")
  end
  Loot.TouchTest(s.id)
  local i, k = tonumber(a1), tonumber(a2)
  local ok = false
  if sub == "show" then
    ok = true
  elseif sub == "award" and i and k and s.items[i] then
    local key = findRaider(s, i, a3)
    local answer = key and Session.Answer(s, i, key)
    ok = key ~= nil and Loot.Award(s.id, i, k, key, answer.a)
  elseif sub == "undo" and i and k then
    ok = Loot.Undo(s.id, i, k)
  elseif (sub == "again" or sub == "skip") and i then
    ok = Loot.SetItemState(s.id, i, sub)
  elseif sub == "end" then
    ok = Loot.Close(s.id)
  end
  if not ok then
    return RF.PrintError("Nothing changed. " .. TEST_USAGE)
  end
  summary(s)
end

local function status()
  local key, why = Loot.LootLeader()
  RF.Print("Loot council is " .. (Loot.IsEnabled() and "ON" or "OFF (/tk loot on)"))
  if Setup.Reason() then RF.Print(Setup.Reason()) end
  RF.Print(key and string.format("Loot leader: %s (%s)", shortName(key), why) or ("No loot leader: " .. why))
  if Loot.IsEnabled() and key == RF.GetPlayerKey() then
    local guild, ours, all = Loot.IsGuildRaid()
    RF.Print(Loot.Running() and (guild and "Your addon rolls on every raid drop for the guild."
        or string.format("NOT rolling for the guild: only %d of %d here are in it, and it takes more than half.", ours, all))
      or "NOT rolling for the guild: turn on \"Run it when I lead loot\" in /tk, Loot council.")
    local saved = Loot.Running() and guild and Loot.Check and Loot.Check.SavedText()
    if saved then RF.PrintError(saved) end
  end
  if Loot.IsEnabled() and Loot.OtherCouncil() then RF.PrintError(Loot.OtherCouncil()) end
  RF.Print(Setup.AmCouncil() and "You are on the loot council." or "You are not on the loot council.")
  local open = {}
  for _, s in pairs(Loot.Sessions()) do
    if not s.closed then open[#open + 1] = s end
  end
  table.sort(open, function(a, b) return a.t < b.t end)
  RF.Print(string.format("Open sessions: %d", #open))
  for _, s in ipairs(open) do
    RF.Print(string.format("  %s%s: %d item(s)", s.id, s.x and " (test)" or "", #s.items))
  end
end

function Loot.Command(rest)
  local cmd, tail = string.match(RF.Trim(rest or ""), "^(%S*)%s*(.*)$")
  cmd = string.lower(cmd)
  if cmd == "" then
    status()
  elseif cmd == "on" or cmd == "off" then
    RF.SetModuleEnabled("Loot", cmd == "on")
    RF.Print("Loot council is now " .. string.upper(cmd) .. ".")
  elseif cmd == "test" then
    runTest(tail)
  elseif Loot.Words[cmd] then
    Loot.Words[cmd](tail)
  else
    local words = {}
    for word in pairs(Loot.Words) do words[#words + 1] = " · /tk loot " .. word end
    table.sort(words)
    RF.Print("/tk loot [on|off]" .. table.concat(words) .. " · " .. TEST_USAGE)
  end
end

RF.RegisterCallback("LOOT_CMD", Loot, function(_, rest) Loot.Command(rest) end)

return Loot
