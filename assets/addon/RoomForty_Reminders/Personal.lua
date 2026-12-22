-- [RoomForty_Reminders] `/rf personal` helper for the personal layer (Wave 6).
--
--   /rf personal                                  per boss: overrides, added lines, pasted lines
--   /rf personal test [encounterId] [difficultyId] mute + retime two of your cooldowns (for a /reload check)
--   /rf personal test cancel                      undo exactly what the test changed (also after a /reload)
--   /rf personal clear <encounterId> [difficultyId] clear the personal layer of one boss
--
-- Storage and the server reconcile live in PlanMerge.lua; this file is only the
-- chat front end until the in-game editor (6.1b) exists.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Personal = {}
Reminders.Personal = Personal

local function count(t)
  local n = 0
  if type(t) == "table" then
    for _ in pairs(t) do
      n = n + 1
    end
  end
  return n
end

local function bossLabel(key)
  local enc, diff = string.match(key, "^(%d+)%-(%d+)$")
  if enc == "0" then
    return "untagged paste (" .. key .. ")"
  end
  return string.format("boss %s, difficulty %s", enc or key, diff or "?")
end

--- Chat lines for the overview: one per boss bucket, tombstones read "cleared".
function Personal.Summary(dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local keys = {}
  if type(db) == "table" and type(db.personalReminders) == "table" then
    for key, bucket in pairs(db.personalReminders) do
      if type(bucket) == "table" then
        keys[#keys + 1] = key
      end
    end
  end
  table.sort(keys)
  local lines = {}
  for i = 1, #keys do
    local bucket = db.personalReminders[keys[i]]
    local overrides = count(bucket.overrides)
    local added, pasted = 0, 0
    if type(bucket.custom) == "table" then
      for j = 1, #bucket.custom do
        local op = bucket.custom[j]
        if type(op) == "table" then
          if op.source == "paste" then
            pasted = pasted + 1
          else
            added = added + 1
          end
        end
      end
    end
    if overrides == 0 and added == 0 and pasted == 0 then
      lines[#lines + 1] = string.format("%s: cleared", bossLabel(keys[i]))
    else
      lines[#lines + 1] = string.format("%s: %d overrides, %d added lines, %d pasted lines", bossLabel(keys[i]), overrides, added, pasted)
    end
  end
  return lines
end

--- Boss for `/rf personal test` without ids: the one the Reminders module has loaded
--- (what `/rf boss` / zone-in picked), else the first plan in Data.lua.
function Personal.DefaultBoss()
  local Engine = Reminders.Engine
  if Engine and Engine.GetActivePlan then
    local plan = Engine.GetActivePlan()
    if type(plan) == "table" and tonumber(plan.encounterId) then
      return tonumber(plan.encounterId), tonumber(plan.difficultyId) or 16
    end
  end
  if Engine and Engine.ListAvailableBosses then
    local list = Engine.ListAvailableBosses()
    if list[1] then
      return list[1].encounterId, list[1].difficultyId
    end
  end
  return nil
end

--- Your own cooldown reminders of a boss, as compiled today (sorted by time).
function Personal.MyCooldowns(encounterId, difficultyId)
  local PlanMerge = Reminders.PlanMerge
  local plan, _, timeline = PlanMerge.SelectActivePlan(encounterId, difficultyId)
  local bossKey = PlanMerge.PersonalKeyFor(PlanMerge.BossKey(encounterId, difficultyId), plan)
  local compiled = PlanMerge.CompilePlan(plan, timeline, RF.GetPlayerIdentity(), { bossKey = bossKey })
  local out = {}
  for i = 1, #compiled do
    local r = compiled[i]
    if r.kind == "cd" and r.isMine then
      out[#out + 1] = r
    end
  end
  return out, bossKey
end

local function currentOverride(bossKey, id)
  local db = RF.Profile.GetDB()
  local bucket = type(db.personalReminders) == "table" and db.personalReminders[bossKey]
  local ov = type(bucket) == "table" and type(bucket.overrides) == "table" and bucket.overrides[id]
  return type(ov) == "table" and ov or {}
end

--- Make one test edit and note what it replaced, in the saved variables so it can
--- still be undone after the /reload the test asks for.
local function applyTestEdit(bossKey, reminderId, field, value)
  local db = RF.Profile.GetDB()
  local id = tostring(reminderId)
  db.personalTest = db.personalTest or {}
  table.insert(db.personalTest, { boss = bossKey, id = id, field = field, value = value, prev = currentOverride(bossKey, id)[field] })
  Reminders.PlanMerge.SetOverride(bossKey, id, { [field] = value })
end

--- Undo the test's edits. An edit changed or dismissed since then is left alone.
--- False when there is no test to undo.
function Personal.UndoTest()
  local db = RF.Profile.GetDB()
  local edits = db.personalTest
  if type(edits) ~= "table" then
    return false
  end
  db.personalTest = nil
  for i = 1, #edits do
    local e = edits[i]
    local fields = {}
    for k, v in pairs(currentOverride(e.boss, e.id)) do
      fields[k] = v
    end
    if fields[e.field] == e.value then
      fields[e.field] = e.prev
      Reminders.PlanMerge.ClearOverride(e.boss, e.id)
      if next(fields) ~= nil then
        Reminders.PlanMerge.SetOverride(e.boss, e.id, fields)
      end
    end
  end
  return true
end

local function cancelTest()
  if not Personal.UndoTest() then
    RF.Print("No personal test to undo.")
    return
  end
  RF.Print("Undid the test edits. /reload so the Toolkit picks it up.")
  if Reminders.Engine and Reminders.Engine.Reload then
    Reminders.Engine.Reload()
  end
end

function Personal.RunTest(encId, diffId)
  if not encId then
    encId, diffId = Personal.DefaultBoss()
  end
  if not encId then
    RF.PrintError("No boss plan to test on yet. Officers make them in the Toolkit under Cooldown plans.")
    return false
  end
  diffId = diffId or 16
  local mine, bossKey = Personal.MyCooldowns(encId, diffId)
  if #mine == 0 then
    RF.PrintError(string.format("No cooldowns of yours in %s.", bossLabel(bossKey)))
    return false
  end
  Personal.UndoTest()
  applyTestEdit(bossKey, mine[1].id, "muted", true)
  RF.Print(string.format("Muted: %s", tostring(mine[1].text)))
  if mine[2] then
    applyTestEdit(bossKey, mine[2].id, "offset", -2)
    RF.Print(string.format("Retimed 2s earlier: %s", tostring(mine[2].text)))
  else
    RF.Print("Only one cooldown of yours here, so nothing to retime.")
  end
  RF.Print("Now /reload so the Toolkit picks it up. /rf personal test cancel undoes it.")
  if Reminders.Engine and Reminders.Engine.Reload then
    Reminders.Engine.Reload()
  end
  return true
end

function Personal.Run(rest)
  local sub, arg = string.match(RF.Trim(rest or ""), "^(%S+)%s*(.*)$")
  sub = string.lower(sub or "")
  local a, b = string.match(arg or "", "^(%d+)%s*(%d*)$")
  if sub == "" then
    local lines = Personal.Summary()
    if #lines == 0 then
      RF.Print("Nothing personal yet. Try /rf personal test")
    end
    for i = 1, #lines do
      RF.Print(lines[i])
    end
  elseif sub == "test" and arg ~= "" and RF.IsCancelWord(arg) then
    cancelTest()
  elseif sub == "test" then
    Personal.RunTest(tonumber(a), tonumber(b))
  elseif sub == "clear" then
    if not a then
      RF.PrintError("Usage: /rf personal clear <encounterId> [difficultyId]")
      return
    end
    local key = Reminders.PlanMerge.BossKey(tonumber(a), tonumber(b) or 16)
    Reminders.PlanMerge.ClearBoss(key)
    RF.Print(string.format("Cleared your personal layer for %s. /reload so the Toolkit picks it up.", bossLabel(key)))
    if Reminders.Engine and Reminders.Engine.Reload then
      Reminders.Engine.Reload()
    end
  else
    RF.Print("Usage: /rf personal · /rf personal test [encounterId] [difficultyId] · /rf personal test cancel · /rf personal clear <encounterId> [difficultyId]")
  end
end

if RF.IsWoW then
  RF.RegisterCallback("PERSONAL_CMD", Personal, function(_, rest)
    Personal.Run(rest)
  end)
end

return Personal
