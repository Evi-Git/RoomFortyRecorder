-- [RoomForty_Auras] The guild's sound rules (RoomForty_Data.auraRules): which are for me,
-- which file each one plays, and the ones I muted.

local RF = _G.RoomForty
local Rules = {}
RF.Auras.Rules = Rules

local MUTED_KEY = "auras.mutedSounds" -- rule ids with commas between
local RAID_WARNING_FILE = 567397 -- the file of the game's Raid Warning: AddAuraSound takes no SOUNDKIT id
local TRIGGERS = { gain = 0, stack = 1, fade = 2 } -- Enum.UnitAuraSoundTrigger
local UNITS = { me = true, cotank = true, raid = true, boss = true }

local function usable(rule)
  if type(rule) ~= "table" or type(rule.id) ~= "string" or type(rule.sound) ~= "string" then return false end
  local spell = rule.spellId
  if type(spell) ~= "number" or spell < 1 or spell > 9999999 or spell % 1 ~= 0 then return false end
  if not TRIGGERS[rule.on] or not UNITS[rule.unit] then return false end
  -- A filter we can't read must not widen who hears it.
  return (rule.who == nil or type(rule.who) == "table") and (rule.diffs == nil or type(rule.diffs) == "table")
end

--- Every usable rule as `{ rule, doc }`: the `always` ones, then boss by boss. The next
--- boss can't be known, and a sound is for one spell, so all of them count.
function Rules.All()
  local data = RF.GetData()
  local docs = data and type(data.auraRules) == "table" and data.auraRules or {}
  local ids = {}
  for id, list in pairs(docs) do
    if type(list) == "table" and (id == "always" or tonumber(id)) then ids[#ids + 1] = id end
  end
  table.sort(ids, function(a, b) return (tonumber(a) or 0) < (tonumber(b) or 0) end)
  local out = {}
  for _, doc in ipairs(ids) do
    for _, rule in ipairs(docs[doc]) do
      if usable(rule) then out[#out + 1] = { rule = rule, doc = doc } end
    end
  end
  return out
end

function Rules.Trigger(rule)
  return TRIGGERS[rule.on]
end

--- The raid difficulty I am in (14 to 17), or nil.
function Rules.Difficulty()
  if type(GetInstanceInfo) ~= "function" then return nil end
  local ok, _, kind, difficulty = pcall(GetInstanceInfo)
  if not ok or RF.IsSecret(kind) or RF.IsSecret(difficulty) or kind ~= "raid" then return nil end
  if type(difficulty) ~= "number" or difficulty < 14 or difficulty > 17 then return nil end
  return difficulty
end

local function inList(list, value)
  for _, one in ipairs(list) do
    if one == value then return true end
  end
  return false
end

--- Whether this rule is for me here. A rule with `who` needs the reminders' matcher:
--- without it nobody hears it.
function Rules.Applies(rule, difficulty, identity, roster)
  if Rules.IsMuted(rule.id) then return false end
  if rule.diffs and not inList(rule.diffs, difficulty) then return false end
  if not rule.who then return true end
  local reminders = RF.GetModule("Reminders")
  local matcher = reminders and reminders.TagMatcher
  if not matcher then return false end
  for _, who in ipairs(rule.who) do
    if matcher.MatchesWho(who, identity, nil, roster) then return true end
  end
  return false
end

-- A path or file id for a sound name, or nil for an unknown one or a SOUNDKIT id.
local function fileFor(name)
  local sound, isKit = RF.Theme.FetchSound(name)
  if sound and not isKit then return sound end
  if isKit and name == "Raid Warning" then return RAID_WARNING_FILE end
  return nil
end

--- The file a rule's sound plays: the name as reminders read it, else the warning sound.
--- Never silence.
function Rules.SoundFile(name)
  return fileFor(name) or fileFor(RF.Profile.Get("audio.warnSound")) or RAID_WARNING_FILE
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
