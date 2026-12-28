-- [RoomForty_Timers] How the pull went: kills, wipes and the best time per boss.

local RF = _G.RoomForty
local Timers = RF.Timers
local Results = {}
Timers.Results = Results

local SHORTEST_PULL = 30
-- Only a pull we saw start has a length to trust for a best time.
local sawStart = false

function Results.Get(encounterId, difficultyId)
  local all = RF.Profile.GetDB().bossStats
  return type(all) == "table" and all[tostring(encounterId) .. "-" .. tostring(difficultyId)] or nil
end

function Results.Clock(seconds)
  seconds = math.floor(seconds)
  return string.format("%d:%02d", math.floor(seconds / 60), seconds % 60)
end

-- "24%" for one boss still up, "A 24%, B 31%" for two; nil when we can't say.
local function healthLeft(info)
  if type(info) ~= "table" or RF.IsSecret(info) then return nil end
  if info.remainingHealthPercent ~= nil then info = { info } end
  local bosses = {}
  for _, boss in ipairs(info) do
    local left = type(boss) == "table" and RF.SafeNumber(boss.remainingHealthPercent)
    if left and left > 0 and left <= 1 and #bosses < 2 then
      bosses[#bosses + 1] = {
        name = RF.SafeString(boss.creatureName, ""),
        percent = math.max(1, math.floor(left * 100 + 0.5)) .. "%",
      }
    end
  end
  if #bosses == 1 then return bosses[1].percent end
  if #bosses == 2 then
    return RF.Trim(bosses[1].name .. " " .. bosses[1].percent) .. ", " .. RF.Trim(bosses[2].name .. " " .. bosses[2].percent)
  end
  return nil
end

local function say(result, health)
  -- BigWigs and DBM print their own line.
  if not RF.Profile.Get("timers.resultLines") or Timers.HasBossMod() then return end
  local time = Results.Clock(result.seconds)
  if result.kill then
    local best = result.newBest and result.previousBest
      and (" New best (was " .. Results.Clock(result.previousBest) .. ").") or ""
    RF.Print("Victory: " .. result.name .. " down in " .. time .. "." .. best)
  else
    RF.Print("Wipe on " .. result.name .. " after " .. time .. (health and (", " .. health .. " left.") or "."))
  end
end

-- BigWigs and DBM play their own.
local function sound(kill)
  local name = RF.Profile.Get(kill and "timers.victorySound" or "timers.wipeSound")
  if type(name) ~= "string" or name == "None" or Timers.HasBossMod() then return end
  local file, isKit = RF.Theme.FetchSound(name)
  if file then RF.Audio.PlayFile(file, "Timers", isKit) end
end

function Results.Ended(info)
  local trusted = sawStart
  sawStart = false
  if not Timers.IsOn() or type(info) ~= "table" or not info.wasActive then return end
  local encounterId = info.encounterId
  if not encounterId or encounterId == 0 then return end
  local seconds = RF.Now() - RF.EncounterBus.GetState().startedAt
  if seconds < SHORTEST_PULL then return end

  local db = RF.Profile.GetDB()
  if type(db.bossStats) ~= "table" then db.bossStats = {} end
  local key = encounterId .. "-" .. tostring(info.difficultyId or 0)
  local stats = db.bossStats[key]
  if type(stats) ~= "table" then
    stats = { kills = 0, wipes = 0 }
    db.bossStats[key] = stats
  end
  local now = RF.ServerTime()
  stats.name = info.encounterName or stats.name
  stats.lastAt = now

  local result = {
    encounterId = encounterId, difficultyId = info.difficultyId, name = stats.name or "Boss",
    kill = info.success == true, seconds = seconds, previousBest = stats.best, newBest = false,
  }
  if result.kill then
    stats.kills = (stats.kills or 0) + 1
    stats.firstKillAt = stats.firstKillAt or now
    if trusted and (not stats.best or seconds < stats.best) then
      stats.best, stats.bestAt = seconds, now
      result.newBest = true
    end
  else
    stats.wipes = (stats.wipes or 0) + 1
  end
  result.best = stats.best
  say(result, not result.kill and healthLeft(info.bossHealthInfo) or nil)
  sound(result.kill)
  RF.FireCallback("TIMERS_RESULT", result)
end

RF.RegisterCallback("ENCOUNTER_STARTED", Results, function() sawStart = true end)
RF.RegisterCallback("ENCOUNTER_RECOVERED", Results, function() sawStart = false end)
RF.RegisterCallback("ENCOUNTER_ENDED", Results, function(_, info) Results.Ended(info) end)
