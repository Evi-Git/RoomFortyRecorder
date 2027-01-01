-- [RoomForty_Auras] The guild's sound rules (RoomForty_Data.auraRules): which are for me,
-- which file each one plays, and the ones I muted.

local RF = _G.RoomForty
local Rules = {}
RF.Auras.Rules = Rules

local MUTED_KEY = "auras.mutedSounds" -- rule ids with commas between
-- AddAuraSound takes files, not SOUNDKIT ids. The files of the game's sounds we know, as
-- BigWigs registers them; "Alarm Clock" and "PvP Queue Ready" have none.
local GAME_FILES = { ["Raid Warning"] = 567397, ["Ready Check"] = 567478 }
local FLEX_MYTHIC = 233 -- the Mythic of a boss with a flexible raid size (encounter 3513)
local TRIGGERS = { gain = 0, stack = 1, fade = 2 } -- Enum.UnitAuraSoundTrigger
local UNITS = { me = true, cotank = true, raid = true, boss = true }

local function usable(rule)
  if type(rule) ~= "table" or type(rule.id) ~= "string" or type(rule.sound) ~= "string" then return false end
  local spell = rule.spellId
  if type(spell) ~= "number" or spell < 1 or spell > 9999999 or spell % 1 ~= 0 then return false end
  if not TRIGGERS[rule.on] or not UNITS[rule.unit] then return false end
  -- A filter we can't read must not widen who hears it.
  if rule.who ~= nil and type(rule.who) ~= "table" then return false end
  for _, who in pairs(rule.who or {}) do
    if type(who) ~= "string" then return false end
  end
  return rule.diffs == nil or type(rule.diffs) == "table"
end

-- The bosses with a plan this raid week, by doc id. The week is read as the plans do.
local function thisWeek(data)
  local week = data and type(data.week) == "string" and data.week or nil
  local reminders = RF.GetModule("Reminders")
  local live = reminders and reminders.PlanMerge and reminders.PlanMerge.CurrentRaidWeek()
  if week and live and live > week then week = live end
  return week
end

local function planned(data, week)
  local out = {}
  for _, plan in ipairs(data and type(data.plans) == "table" and data.plans or {}) do
    if type(plan) == "table" and tonumber(plan.encounterId) and (not week or plan.week == week) then
      out[tostring(plan.encounterId)] = true
    end
  end
  return out
end

local NONE = {}
local cache = {}

--- Every usable rule as `{ rule, doc, tier }`, the ones that matter most first, for the cap:
--- the `always` ones, then this week's bosses, then the others, newest boss first. The
--- next boss can't be known, and a sound is for one spell, so all of them count.
--- `tier` is the same for this week's bosses together, and each other boss has its own.
--- Made once per Data.lua; don't change the list.
function Rules.All()
  local data = RF.GetData()
  local docs = data and type(data.auraRules) == "table" and data.auraRules or NONE
  local plans, week = data and data.plans, thisWeek(data)
  if cache.docs == docs and cache.plans == plans and cache.week == week then return cache.list end

  local current, ids = planned(data, week), {}
  for id, list in pairs(docs) do
    if type(list) == "table" and (id == "always" or tonumber(id)) then ids[#ids + 1] = id end
  end
  -- Data.lua writes a boss's id as a number.
  local function rank(id) return id == "always" and 0 or current[tostring(id)] and 1 or 2 end
  table.sort(ids, function(a, b)
    if rank(a) ~= rank(b) then return rank(a) < rank(b) end
    return (tonumber(a) or 0) > (tonumber(b) or 0)
  end)
  local out = {}
  for i, doc in ipairs(ids) do
    local tier = rank(doc) < 2 and rank(doc) or i + 1
    for _, rule in ipairs(docs[doc]) do
      if usable(rule) then out[#out + 1] = { rule = rule, doc = doc, tier = tier } end
    end
  end
  cache = { docs = docs, plans = plans, week = week, list = out }
  return out
end

--- The boss of a doc, by name where the reminders can find one.
function Rules.BossName(doc)
  if doc == "always" then return "Every boss" end
  local reminders = RF.GetModule("Reminders")
  local window = reminders and reminders.TimelineWindow
  return window and window.BossName(tonumber(doc)) or "Boss " .. doc
end

function Rules.Trigger(rule)
  return TRIGGERS[rule.on]
end

--- The raid difficulty I am in (14 to 17), or nil.
function Rules.Difficulty()
  if type(GetInstanceInfo) ~= "function" then return nil end
  local ok, _, kind, difficulty = pcall(GetInstanceInfo)
  if not ok or RF.IsSecret(kind) or RF.IsSecret(difficulty) or kind ~= "raid" then return nil end
  if difficulty == FLEX_MYTHIC then return 16 end
  if type(difficulty) ~= "number" or difficulty < 14 or difficulty > 17 then return nil end
  return difficulty
end

local function inList(list, value)
  for _, one in ipairs(list) do
    if one == value then return true end
  end
  return false
end

local DIFFICULTY_NAMES = { [14] = "Normal", [15] = "Heroic", [16] = "Mythic", [17] = "LFR" }

--- Why I don't hear this rule here, or nil when I do. A rule with `who` needs the
--- reminders' matcher: without it nobody hears it.
function Rules.Silent(rule, difficulty, identity, roster)
  if Rules.IsMuted(rule.id) then return "muted" end
  if rule.diffs and not inList(rule.diffs, difficulty) then
    local names = {}
    for _, one in ipairs(rule.diffs) do names[#names + 1] = DIFFICULTY_NAMES[one] end
    return "only in " .. table.concat(names, ", ")
  end
  if rule.unit == "cotank" and identity.role ~= "tank" then return "only while you tank" end
  if not rule.who then return nil end
  local reminders = RF.GetModule("Reminders")
  local matcher = reminders and reminders.TagMatcher
  if not matcher then return "silent: it names who hears it, which needs the Reminders addon" end
  for _, who in ipairs(rule.who) do
    if matcher.MatchesWho(who, identity, nil, roster) then return nil end
  end
  return "not for you"
end

-- A path or file id for a sound name, or nil for one the game can't play on an aura.
local function fileFor(name)
  if GAME_FILES[name] then return GAME_FILES[name] end
  local sound, isKit = RF.Theme.FetchSound(name)
  if sound and not isKit then return sound end
  return nil
end

--- The file a rule's sound plays: the name as reminders read it, else the warning sound.
--- Never silence. The second value says whether it is the rule's own sound.
function Rules.SoundFile(name)
  local own = fileFor(name)
  if own then return own, true end
  return fileFor(RF.Profile.Get("audio.warnSound")) or GAME_FILES["Raid Warning"], false
end

function Rules.IsMuted(id)
  return RF.Profile.HasChoice(RF.Profile.Get(MUTED_KEY), id)
end

function Rules.SetMuted(id, muted)
  if Rules.IsMuted(id) == muted then return end
  local list = RF.Profile.Get(MUTED_KEY) or ""
  if muted then
    list = list == "" and id or list .. "," .. id
  else
    local kept = {}
    for one in string.gmatch(list, "[^,]+") do
      if one ~= id then kept[#kept + 1] = one end
    end
    list = table.concat(kept, ",")
  end
  RF.Profile.SetOverride(MUTED_KEY, list)
end
