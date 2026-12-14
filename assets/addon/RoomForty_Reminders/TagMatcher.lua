-- [RoomForty_Reminders] Audience & NSRT tag matcher (Wave 6.1a — Pure Lua 5.1).
--
-- Supports both:
--   1. Structured Data.lua `who` values (`all`, `tank`, `healer`, `dps`,
--      `melee`, `ranged`, `g1`..`g8`, `class:PRIEST`, `spec:257`, `row:<id>`).
--   2. Space-separated NSRT `tag:` syntax (`everyone`, `tank`, `healer`,
--      `damager`, `dps`, `melee`, `ranged`, `group1`..`group8`, numeric class
--      ID `1..13`, numeric spec ID, character name or `Name-Realm`).
--   3. Alt-aware roster resolution via `Data.lua.roster.byCharacterKey` so a
--      raider logged on a registered alt still matches their roster card.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local TagMatcher = {}
Reminders.TagMatcher = TagMatcher

local function rosterPlayerForKey(roster, key)
  if type(roster) ~= "table" or type(roster.byCharacterKey) ~= "table" then
    return nil
  end
  if type(key) ~= "string" or key == "" then
    return nil
  end
  return roster.byCharacterKey[key]
end

--- Does a plan row belong to `identity` (exact character key, same roster player
--- alt, or bare character-name fallback when realm is omitted)?
function TagMatcher.MatchesRow(row, identity, roster)
  if type(row) ~= "table" or type(identity) ~= "table" then
    return false
  end
  if row.inactive == true then
    return false
  end
  local rowKey = row.key or RF.AddonKey(row.name, row.realm)
  local myKey = identity.key or RF.AddonKey(identity.nameRealm or identity.name)
  if rowKey ~= "" and myKey ~= "" and rowKey == myKey then
    return true
  end
  -- Alt-aware resolution via guild roster.byCharacterKey (same player id).
  local myPid = identity.playerId or rosterPlayerForKey(roster, myKey)
  local rowPid = rosterPlayerForKey(roster, rowKey)
  if myPid and rowPid and myPid == rowPid then
    return true
  end
  -- Name-only fallback when the row has no realm stored.
  local rowRealm = RF.Trim(tostring(row.realm or ""))
  if rowRealm == "" and row.name and identity.name then
    if string.lower(RF.Trim(row.name)) == string.lower(RF.Trim(identity.name)) then
      return true
    end
  end
  return false
end

--- Match a structured `Data.lua` note `who` specifier.
function TagMatcher.MatchesWho(who, identity, rows, roster)
  if who == nil or who == "" or who == "all" then
    return true
  end
  if type(identity) ~= "table" then
    return false
  end
  if who == "tank" or who == "healer" then
    return identity.role == who
  end
  if who == "dps" or who == "damager" then
    return identity.role == "damager" or identity.role == "dps"
  end
  if who == "melee" or who == "ranged" then
    return identity.range == who
  end
  local grp = string.match(who, "^g([1-8])$")
  if grp then
    return tonumber(grp) == tonumber(identity.subgroup)
  end
  local cls = string.match(who, "^class:(.+)$")
  if cls then
    return string.upper(cls) == string.upper(tostring(identity.classToken or ""))
  end
  local spec = string.match(who, "^spec:(%d+)$")
  if spec then
    return tonumber(spec) == tonumber(identity.specId)
  end
  local rowId = string.match(who, "^row:(.+)$")
  if rowId and type(rows) == "table" and type(rows[rowId]) == "table" then
    return TagMatcher.MatchesRow(rows[rowId], identity, roster)
  end
  return false
end

--- Match a single NSRT tag token against `identity` (+ optional `roster`).
function TagMatcher.MatchesToken(token, identity, roster)
  if type(token) ~= "string" or token == "" or type(identity) ~= "table" then
    return false
  end
  local low = string.lower(RF.Trim(token))
  if low == "" then
    return false
  end
  if low == "everyone" or low == "all" then
    return true
  end
  if low == "tank" or low == "healer" then
    return identity.role == low
  end
  if low == "damager" or low == "dps" then
    return identity.role == "damager" or identity.role == "dps"
  end
  if low == "melee" or low == "ranged" then
    return identity.range == low
  end
  local grp = string.match(low, "^group([1-8])$") or string.match(low, "^g([1-8])$")
  if grp then
    return tonumber(grp) == tonumber(identity.subgroup)
  end
  -- Numeric token: 1..13 is WoW classId; >13 is WoW specId (NSRT convention).
  local num = tonumber(low)
  if num then
    if num >= 1 and num <= 13 then
      local myClassId = tonumber(identity.classId)
      if (not myClassId or myClassId == 0) and identity.classToken then
        myClassId = RF.CLASS_ID_BY_TOKEN[string.upper(identity.classToken)]
      end
      return myClassId == num
    end
    return tonumber(identity.specId) == num
  end
  -- Character name or Name-Realm (plus alt-aware roster resolution).
  local myShort = string.lower(RF.Trim(tostring(identity.name or "")))
  local myKey = identity.key or RF.AddonKey(identity.nameRealm or identity.name)
  if string.find(low, "-", 1, true) then
    local tokKey = RF.AddonKey(token)
    if tokKey == myKey then
      return true
    end
    local myPid = identity.playerId or rosterPlayerForKey(roster, myKey)
    local tokPid = rosterPlayerForKey(roster, tokKey)
    if myPid and tokPid and myPid == tokPid then
      return true
    end
    return false
  end
  if myShort ~= "" and low == myShort then
    return true
  end
  -- Also allow matching another alt's bare name if it resolves uniquely to our playerId.
  local myPid = identity.playerId or rosterPlayerForKey(roster, myKey)
  if myPid and type(roster) == "table" and type(roster.chars) == "table" then
    for _, ch in pairs(roster.chars) do
      if type(ch) == "table" and ch.player == myPid and type(ch.name) == "string" then
        if string.lower(ch.name) == low then
          return true
        end
      end
    end
  end
  return false
end

--- Match a space-separated NSRT `tag:` string (any matching token returns true).
function TagMatcher.MatchesTagString(tagStr, identity, roster)
  if type(tagStr) ~= "string" or RF.Trim(tagStr) == "" then
    return true
  end
  for tok in string.gmatch(tagStr, "%S+") do
    if TagMatcher.MatchesToken(tok, identity, roster) then
      return true
    end
  end
  return false
end

return TagMatcher
