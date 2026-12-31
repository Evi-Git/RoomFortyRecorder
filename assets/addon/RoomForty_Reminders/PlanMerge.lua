-- [RoomForty_Reminders] Monotonic planRev merger & runtime reminder compiler
-- (Wave 6.1a — Pure Lua 5.1).
--
-- Enforces Wave 6 Contract Invariant 2:
--   Every boss plan in `RoomForty_Data.plans` and every live officer broadcast
--   in `RoomFortyDB.livePush[bossKey]` carries a monotonic `planRev`.
--   Within one raid week `max(Data.lua.planRev, livePush.planRev)` wins, so neither
--   a stale Data.lua nor an older raid push overwrites newer assignments. A plan of
--   this week beats another week's, and a push from an earlier week never plays.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local PlanMerge = {}
Reminders.PlanMerge = PlanMerge

local ONE_DAY_SECONDS = 86400

function PlanMerge.BossKey(encounterId, difficultyId)
  return tostring(tonumber(encounterId) or 0) .. "-" .. tostring(tonumber(difficultyId) or 16)
end

--- Compute the current US raid week (`yyyy-mm-dd`, Tuesday 15:00 UTC reset),
--- matching `guild-cloud-server/plans.mjs`'s `weekOf`.
function PlanMerge.CurrentRaidWeek(epochSeconds)
  local sec = tonumber(epochSeconds) or RF.ServerTime()
  if not sec or sec < 1700000000 then
    return nil
  end
  local shifted = sec - (15 * 3600)
  local dateFn = _G.date or os.date
  if type(dateFn) ~= "function" then
    return nil
  end
  local t = dateFn("!*t", shifted)
  if type(t) ~= "table" or not t.wday then
    return nil
  end
  -- Lua `!*t` wday: Sun=1, Mon=2, Tue=3 ... Sat=7.
  local back = (t.wday - 3 + 7) % 7
  local tueEpoch = shifted - (back * ONE_DAY_SECONDS)
  return dateFn("!%Y-%m-%d", tueEpoch)
end

-- The raid week a plan is for. A pushed note doesn't say: the week it was sent in.
local function planWeek(plan)
  if type(plan.week) == "string" then
    return plan.week
  end
  return PlanMerge.CurrentRaidWeek((tonumber(plan.planRev) or 0) / 1000000)
end

--- True for a live push from a raid week before `liveWeek` (nil: now).
function PlanMerge.IsOldPush(plan, liveWeek)
  local week = type(plan) == "table" and planWeek(plan) or nil
  liveWeek = liveWeek or PlanMerge.CurrentRaidWeek()
  return week ~= nil and liveWeek ~= nil and week < liveWeek
end

--- Forget last week's live pushes (at login).
function PlanMerge.DropOldPushes(dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  for key, plan in pairs(type(db) == "table" and type(db.livePush) == "table" and db.livePush or {}) do
    if PlanMerge.IsOldPush(plan) then
      db.livePush[key] = nil
    end
  end
end

-- Whether plan `a` wins over `b`: this raid week's, then the later week's, then the
-- higher `planRev`.
local function planBeats(a, b, liveWeek)
  local weekA, weekB = planWeek(a), planWeek(b)
  if weekA and weekB and weekA ~= weekB then
    if weekA == liveWeek or weekB == liveWeek then
      return weekA == liveWeek
    end
    return weekA > weekB
  end
  return (tonumber(a.planRev) or 0) > (tonumber(b.planRev) or 0)
end

--- Lookup an ability/item in a table that may use canonical numeric keys `[12345]`
--- (PR 2 C5) or string keys `"12345"`.
function PlanMerge.LookupById(tbl, id)
  if type(tbl) ~= "table" or id == nil then
    return nil
  end
  local num = tonumber(id)
  if num and tbl[num] ~= nil then
    return tbl[num]
  end
  local str = tostring(id)
  if tbl[str] ~= nil then
    return tbl[str]
  end
  return nil
end

--- Validate an incoming live-push plan payload before persisting it (C5).
function PlanMerge.ValidatePlanPayload(plan)
  if type(plan) ~= "table" then
    return false, "invalid_plan"
  end
  local encId = tonumber(plan.encounterId)
  if not encId or encId < 0 or encId ~= math.floor(encId) then
    return false, "invalid_encounter"
  end
  if plan.difficultyId ~= nil and type(plan.difficultyId) ~= "number" then
    return false, "invalid_difficulty"
  end
  local rev = tonumber(plan.planRev)
  if not rev or rev < 0 or rev ~= rev or rev == math.huge then
    return false, "invalid_rev"
  end
  -- Reject spoofed far-future revisions (>1 day ahead of server time * 1e6; C5).
  local maxRev = (RF.ServerTime() + ONE_DAY_SECONDS) * 1000000
  if rev > maxRev then
    return false, "rev_too_far_ahead"
  end
  if plan.reminders ~= nil then
    if type(plan.reminders) ~= "table" then
      return false, "invalid_reminders"
    end
    for i = 1, #plan.reminders do
      if type(plan.reminders[i]) ~= "table" then
        return false, "invalid_reminder_entry"
      end
    end
  end
  if plan.staticLines ~= nil then
    if type(plan.staticLines) ~= "table" then
      return false, "invalid_static_lines"
    end
    for i = 1, #plan.staticLines do
      if type(plan.staticLines[i]) ~= "string" then
        return false, "invalid_static_line"
      end
    end
  end
  if plan.assignments ~= nil then
    if type(plan.assignments) ~= "table" then
      return false, "invalid_assignments"
    end
    for i = 1, #plan.assignments do
      local a = plan.assignments[i]
      if type(a) ~= "table" or type(a.text) ~= "string" or (a.tag ~= nil and type(a.tag) ~= "string") then
        return false, "invalid_assignment_entry"
      end
    end
  end
  if plan.rows ~= nil then
    if type(plan.rows) ~= "table" then
      return false, "invalid_rows"
    end
    for _, row in pairs(plan.rows) do
      if type(row) ~= "table" then
        return false, "invalid_row_entry"
      end
    end
  end
  if plan.cds ~= nil then
    if type(plan.cds) ~= "table" then
      return false, "invalid_cds"
    end
    for _, cd in pairs(plan.cds) do
      if type(cd) ~= "table" then
        return false, "invalid_cd_entry"
      end
    end
  end
  if plan.notes ~= nil then
    if type(plan.notes) ~= "table" then
      return false, "invalid_notes"
    end
    for _, note in pairs(plan.notes) do
      if type(note) ~= "table" then
        return false, "invalid_note_entry"
      end
    end
  end
  return true, nil
end

--- Clear stored live-push overrides for one bossKey or all bosses (C5).
function PlanMerge.ClearLivePush(bossKey, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(db) ~= "table" or type(db.livePush) ~= "table" then
    return 0
  end
  if type(bossKey) == "string" and bossKey ~= "" then
    if db.livePush[bossKey] ~= nil then
      db.livePush[bossKey] = nil
      return 1
    end
    return 0
  end
  local cleared = 0
  for k in pairs(db.livePush) do
    db.livePush[k] = nil
    cleared = cleared + 1
  end
  return cleared
end

-- ---- Pasted notes = personal-layer `custom` ops (QA Q2) ---------------------
--
-- A paste used to be stored as a whole plan stamped `planRev = now`, so it
-- replaced every guild plan last edited before it, forever. It is now part of the
-- raider's personal layer: `personalReminders[bossKey].custom[]` entries with
-- `source = "paste"` that are ADDED to the guild plan and never replace it.
--   kind = "reminder" (timed) | "line" (free text) | "assign" (ready-check line)

local UNTAGGED_KEY = "0-16"

-- Clears made this session, so an undo never brings back what one removed.
local bossClears, pasteClears = {}, {}

local function countClear(counts, key)
  counts[key] = (counts[key] or 0) + 1
end

--- Changes when a boss (or, for a pasted entry, the pastes) has been cleared.
function PlanMerge.ClearStamp(bossKey, source)
  local n = bossClears[bossKey] or 0
  if source == "paste" then
    n = n + (pasteClears[bossKey] or 0) + (pasteClears[""] or 0)
  end
  return n
end

local function getBucket(db, bossKey, create)
  if type(db) ~= "table" then
    return nil
  end
  if type(db.personalReminders) ~= "table" then
    if not create then
      return nil
    end
    db.personalReminders = {}
  end
  local bucket = db.personalReminders[bossKey]
  if type(bucket) ~= "table" then
    if not create then
      return nil
    end
    bucket = {}
    db.personalReminders[bossKey] = bucket
  end
  return bucket
end

--- Revision of a personal bucket in epoch ms. A bucket written before 0.2.3 has no
--- `rev`: it counts as `max(op.at) * 1000` over its custom ops, or 1 with none.
function PlanMerge.BucketRev(bucket)
  if type(bucket) ~= "table" then
    return 0
  end
  if type(bucket.rev) == "number" then
    return math.floor(bucket.rev)
  end
  local best = 0
  if type(bucket.custom) == "table" then
    for i = 1, #bucket.custom do
      local op = bucket.custom[i]
      local at = type(op) == "table" and tonumber(op.at) or nil
      if at and at > best then
        best = at
      end
    end
  end
  if best > 0 then
    return math.floor(best * 1000)
  end
  return 1
end

--- Stamp a bucket after an addon write: epoch ms, strictly above its previous rev.
local function stampRev(bucket)
  local prev = PlanMerge.BucketRev(bucket)
  local now = math.floor((RF.ServerTime and RF.ServerTime() or 0) * 1000)
  bucket.rev = math.max(now, prev + 1)
  if type(bucket.overrides) ~= "table" then
    bucket.overrides = {}
  end
  if type(bucket.custom) ~= "table" then
    bucket.custom = {}
  end
  return bucket.rev
end

--- Pasted entries stored for `bossKey`: `{ count, at }`, or nil when there are none.
function PlanMerge.GetPasteInfo(bossKey, dbOverride)
  local bucket = getBucket(dbOverride or (RF.Profile and RF.Profile.GetDB()), bossKey)
  if not bucket or type(bucket.custom) ~= "table" then
    return nil
  end
  local count, at = 0, nil
  for i = 1, #bucket.custom do
    local op = bucket.custom[i]
    if type(op) == "table" and op.source == "paste" then
      count = count + 1
      at = at or tonumber(op.at)
    end
  end
  if count == 0 then
    return nil
  end
  return { count = count, at = at }
end

--- Boss keys that currently hold pasted entries.
function PlanMerge.ListPastedKeys(dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local out = {}
  if type(db) == "table" and type(db.personalReminders) == "table" then
    for key in pairs(db.personalReminders) do
      if PlanMerge.GetPasteInfo(key, db) then
        out[#out + 1] = key
      end
    end
  end
  table.sort(out)
  return out
end

--- Boss keys whose bucket holds lines of the raider's own, added or pasted. A
--- hidden line counts, so its boss can still be picked to show it again.
function PlanMerge.ListLineKeys(dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local out = {}
  if type(db) == "table" and type(db.personalReminders) == "table" then
    for key, bucket in pairs(db.personalReminders) do
      if type(bucket) == "table" and type(bucket.custom) == "table" and next(bucket.custom) ~= nil then
        out[#out + 1] = key
      end
    end
  end
  table.sort(out)
  return out
end

--- Remove pasted entries for one boss or (nil / "") all of them, leaving the
--- raider's own custom reminders and overrides alone. Returns bosses cleared.
function PlanMerge.ClearPaste(bossKey, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local one = type(bossKey) == "string" and bossKey ~= ""
  countClear(pasteClears, one and bossKey or "")
  local keys = one and { bossKey } or PlanMerge.ListPastedKeys(db)
  local cleared = 0
  for k = 1, #keys do
    if PlanMerge.GetPasteInfo(keys[k], db) then
      local bucket = db.personalReminders[keys[k]]
      local kept = {}
      for i = 1, #bucket.custom do
        local op = bucket.custom[i]
        if type(op) ~= "table" or op.source ~= "paste" then
          kept[#kept + 1] = op
        end
      end
      bucket.custom = kept
      -- Never nil: an empty bucket stays as a tombstone (`rev`, no overrides, no
      -- custom) so the clear wins over an older server copy on the next reconcile.
      stampRev(bucket)
      cleared = cleared + 1
    end
  end
  return cleared
end

--- Store a parsed note block as the raider's pasted entries for its boss,
--- replacing an earlier paste for that boss. `baseRev` is the guild plan revision
--- it was pasted on top of (personal-layer sync rebases on it later).
function PlanMerge.StorePaste(block, at, baseRev, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local bossKey = PlanMerge.BossKey(block.encounterId, block.difficultyId)
  PlanMerge.ClearPaste(bossKey, db)
  local bucket = getBucket(db, bossKey, true)
  if type(bucket.custom) ~= "table" then
    bucket.custom = {}
  end
  local seq = 0
  local function add(kind, src)
    seq = seq + 1
    local op = {}
    for k, v in pairs(src) do
      op[k] = v
    end
    op.id = string.format("paste:%d:%d", at, seq)
    op.kind = kind
    op.source = "paste"
    op.at = at
    op.baseRev = baseRev or 0
    bucket.custom[#bucket.custom + 1] = op
  end
  for i = 1, #(block.reminders or {}) do
    add("reminder", block.reminders[i])
  end
  for i = 1, #(block.staticLines or {}) do
    add("line", { text = block.staticLines[i] })
  end
  for i = 1, #(block.assignments or {}) do
    add("assign", block.assignments[i])
  end
  stampRev(bucket)
  return bossKey, seq
end

-- ---- Personal layer edits and server reconcile (Wave 6) ---------------------

--- Merge `fields` into the override for `reminderId`; use `ClearOverride` to drop one.
function PlanMerge.SetOverride(bossKey, reminderId, fields, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(bossKey) ~= "string" or bossKey == "" or reminderId == nil or type(fields) ~= "table" then
    return false
  end
  local bucket = getBucket(db, bossKey, true)
  if not bucket then
    return false
  end
  if type(bucket.overrides) ~= "table" then
    bucket.overrides = {}
  end
  local id = tostring(reminderId)
  local ov = type(bucket.overrides[id]) == "table" and bucket.overrides[id] or {}
  for k, v in pairs(fields) do
    ov[k] = v
  end
  bucket.overrides[id] = (next(ov) ~= nil) and ov or nil
  stampRev(bucket)
  return true
end

--- Drop the override for `reminderId`; an emptied bucket becomes a tombstone.
function PlanMerge.ClearOverride(bossKey, reminderId, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local bucket = getBucket(db, bossKey)
  if not bucket or type(bucket.overrides) ~= "table" or bucket.overrides[tostring(reminderId)] == nil then
    return false
  end
  bucket.overrides[tostring(reminderId)] = nil
  stampRev(bucket)
  return true
end

--- Clear everything personal for one boss (overrides and custom): a tombstone.
function PlanMerge.ClearBoss(bossKey, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(db) ~= "table" or type(bossKey) ~= "string" or bossKey == "" then
    return false
  end
  local bucket = getBucket(db, bossKey, true)
  bucket.overrides = {}
  bucket.custom = {}
  countClear(bossClears, bossKey)
  stampRev(bucket)
  return true
end

local function deepCopy(v)
  if type(v) ~= "table" then
    return v
  end
  local out = {}
  for k, x in pairs(v) do
    out[k] = deepCopy(x)
  end
  return out
end

local function copyIncomingBucket(src)
  local out = { rev = math.floor(src.rev), overrides = {}, custom = {} }
  if type(src.overrides) == "table" then
    for id, ov in pairs(src.overrides) do
      if type(ov) == "table" then
        out.overrides[id] = deepCopy(ov)
      end
    end
  end
  if type(src.custom) == "table" then
    for i = 1, #src.custom do
      if type(src.custom[i]) == "table" then
        out.custom[#out.custom + 1] = deepCopy(src.custom[i])
      end
    end
  end
  return out
end

--- Fold the server copy (`RoomForty_Data.personal`, read at login or /reload) into
--- SavedVariables, bucket by bucket, newest `rev` wins. The raider's own buckets
--- that are newer or server-less stay untouched. Returns `{ applied, skipped }`.
function PlanMerge.ReconcilePersonal(data, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local personal = type(data) == "table" and data.personal or nil
  if type(personal) ~= "table" or type(db) ~= "table" then
    return { applied = 0 }
  end
  local owner = personal.owner
  if type(owner) ~= "string" or owner == "" then
    return { applied = 0, skipped = "no owner" }
  end
  if type(db.personalRemindersOwner) == "string" and db.personalRemindersOwner ~= "" then
    if db.personalRemindersOwner ~= owner then
      return { applied = 0, skipped = "owner mismatch" }
    end
  else
    db.personalRemindersOwner = owner
  end
  local applied = 0
  if type(personal.buckets) == "table" then
    for serverKey, incoming in pairs(personal.buckets) do
      local key, rev = serverKey, type(incoming) == "table" and incoming.rev
      local flex = type(key) == "string" and string.match(key, "^(%d+)%-233$")
      if flex and type(rev) == "number" then
        -- Saved by an older version: it only fills a gap, a real Mythic bucket wins.
        key, rev = flex .. "-16", 1
        if personal.buckets[key] then rev = nil end
      end
      if type(key) == "string" and string.match(key, "^%d+%-%d+$") and type(rev) == "number" then
        local localBucket = type(db.personalReminders) == "table" and db.personalReminders[key] or nil
        if type(localBucket) ~= "table" or math.floor(rev) > PlanMerge.BucketRev(localBucket) then
          if type(db.personalReminders) ~= "table" then
            db.personalReminders = {}
          end
          db.personalReminders[key] = copyIncomingBucket(incoming)
          if flex then db.personalReminders[key].rev = 1 end
          applied = applied + 1
        end
      end
    end
  end
  return { applied = applied }
end

-- ---- Edits for the in-game timeline (Wave 6.1b) -----------------------------
--
-- Values are copied in and out: no caller ever holds a table from SavedVariables.

--- Set a field to this in `UpdateCustom` to remove it.
PlanMerge.REMOVE = {}

-- What the server keeps of an override (`guild-cloud-server/personal.mjs`).
local OVERRIDE_TYPES = {
  hidden = "boolean", muted = "boolean", offset = "number", countdown = "number",
  text = "string", soundName = "string", ttsText = "string",
  -- The rest of what a reminder has: a server that doesn't know these yet drops them.
  spellId = "number", itemId = "number", displayType = "string", colors = "table", duration = "number",
  ttsDisabled = "boolean", ttsTimer = "number", glowUnits = "table", tag = "string",
  glowOff = "boolean", -- nobody glows, whatever the plan says
}
local MAX_OVERRIDE_TEXT = 500
local MAX_CUSTOM_TEXT = 4000
local MAX_NESTED = 64 -- entries in a nested list or object

-- Length as the server counts it (JavaScript string length, UTF-16 units).
local function textLength(s)
  local n = 0
  for i = 1, #s do
    local b = string.byte(s, i)
    if b < 0x80 or b >= 0xC0 then
      n = n + (b >= 0xF0 and 2 or 1)
    end
  end
  return n
end

local function isValue(v, maxText)
  local kind = type(v)
  if kind == "string" then
    return textLength(v) <= maxText
  end
  if kind == "number" then
    return v == v and v ~= math.huge and v ~= -math.huge
  end
  return kind == "boolean"
end

--- A copy of `v` as a custom entry may store it (a value, or a table one level
--- deep, MAX_NESTED entries), or nil. The server refuses the whole upload over
--- anything else.
function PlanMerge.Storable(v)
  if type(v) ~= "table" then
    if isValue(v, MAX_CUSTOM_TEXT) then
      return v
    end
    return nil
  end
  local keys = {}
  for k, x in pairs(v) do
    if isValue(x, MAX_CUSTOM_TEXT) then
      keys[#keys + 1] = k
    end
  end
  if #keys > MAX_NESTED then
    -- Keep the start of a list.
    table.sort(keys, function(a, b)
      local x, y = type(a) == "number", type(b) == "number"
      if x ~= y then
        return x
      elseif x then
        return a < b
      end
      return tostring(a) < tostring(b)
    end)
  end
  local out = {}
  for i = 1, math.min(#keys, MAX_NESTED) do
    out[keys[i]] = v[keys[i]]
  end
  return out
end

--- `fields` cut down to the override fields the server keeps, or nil when empty.
function PlanMerge.CleanOverride(fields)
  local out = {}
  if type(fields) == "table" then
    for k, kind in pairs(OVERRIDE_TYPES) do
      local v = fields[k]
      if type(v) == "table" and kind == "table" then
        v = PlanMerge.Storable(v)
        out[k] = next(v) ~= nil and v or nil
      elseif type(v) == kind and isValue(v, MAX_OVERRIDE_TEXT) then
        out[k] = v
      end
    end
  end
  if next(out) == nil then
    return nil
  end
  return out
end

local function findCustom(bucket, id)
  local list = bucket and bucket.custom
  if type(list) == "table" then
    for i = 1, #list do
      if type(list[i]) == "table" and list[i].id == id then
        return i, list[i]
      end
    end
  end
  return nil
end

--- A copy of the override for `reminderId`, or nil.
function PlanMerge.GetOverride(bossKey, reminderId, dbOverride)
  local bucket = getBucket(dbOverride or (RF.Profile and RF.Profile.GetDB()), bossKey)
  local ov = bucket and type(bucket.overrides) == "table" and bucket.overrides[tostring(reminderId)]
  if type(ov) ~= "table" then
    return nil
  end
  return deepCopy(ov)
end

--- A copy of the raider's own entry `id` and its place in the list, or nil.
function PlanMerge.GetCustom(bossKey, id, dbOverride)
  local bucket = getBucket(dbOverride or (RF.Profile and RF.Profile.GetDB()), bossKey)
  local index, entry = findCustom(bucket, id)
  if not index then
    return nil
  end
  return deepCopy(entry), index
end

--- Replace the whole override for `reminderId` (`SetOverride` can only add or change
--- fields). Nil, or nothing the server keeps, removes it. False when nothing to do.
function PlanMerge.ReplaceOverride(bossKey, reminderId, fields, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(bossKey) ~= "string" or bossKey == "" or reminderId == nil then
    return false
  end
  local ov = PlanMerge.CleanOverride(fields)
  local id = tostring(reminderId)
  local bucket = getBucket(db, bossKey, ov ~= nil)
  if not bucket or (not ov and (type(bucket.overrides) ~= "table" or bucket.overrides[id] == nil)) then
    return false
  end
  if type(bucket.overrides) ~= "table" then
    bucket.overrides = {}
  end
  bucket.overrides[id] = ov
  stampRev(bucket)
  return true
end

--- Add a reminder of the raider's own. `fields` are the entry's timing and content;
--- `id`, `kind`, `source`, `at` and `baseRev` are set here. Returns the id.
function PlanMerge.AddCustom(bossKey, fields, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(bossKey) ~= "string" or bossKey == "" or type(fields) ~= "table" then
    return nil
  end
  local bucket = getBucket(db, bossKey, true)
  if not bucket then
    return nil
  end
  if type(bucket.custom) ~= "table" then
    bucket.custom = {}
  end
  local entry = {}
  for k, v in pairs(fields) do
    if type(k) == "string" and v ~= PlanMerge.REMOVE then
      entry[k] = PlanMerge.Storable(v)
    end
  end
  local at = math.floor(RF.ServerTime())
  -- The counter is saved, so a deleted line's id is never handed out again.
  local seq, id = tonumber(db.personalSeq) or 0, nil
  repeat
    seq = seq + 1
    id = string.format("own:%d:%d", at, seq)
  until not findCustom(bucket, id)
  db.personalSeq = seq
  local enc, diff = string.match(bossKey, "^(%d+)%-(%d+)$")
  local plan = enc and PlanMerge.SelectActivePlan(tonumber(enc), tonumber(diff), nil, db)
  entry.id, entry.kind, entry.source, entry.at = id, "reminder", "added", at
  entry.baseRev = plan and tonumber(plan.planRev) or 0
  bucket.custom[#bucket.custom + 1] = entry
  stampRev(bucket)
  return id
end

--- Merge `fields` into the raider's own entry `id` (added or pasted). `REMOVE` drops
--- a field. `id`, `kind`, `source` and `at` never change: an edited paste stays a paste, so
--- the next paste or `/tk paste clear` still replaces it (decided here only).
function PlanMerge.UpdateCustom(bossKey, id, fields, dbOverride)
  local bucket = getBucket(dbOverride or (RF.Profile and RF.Profile.GetDB()), bossKey)
  local index, entry = findCustom(bucket, id)
  if not index or type(fields) ~= "table" then
    return false
  end
  for k, v in pairs(fields) do
    if type(k) == "string" and k ~= "id" and k ~= "source" and k ~= "at" and k ~= "kind" then
      local value = PlanMerge.Storable(v)
      -- The server needs a numeric `baseRev` on every entry.
      local required = k == "baseRev"
      if v == PlanMerge.REMOVE then
        if not required then
          entry[k] = nil
        end
      elseif value ~= nil and (not required or type(value) == "number") then
        entry[k] = value
      end
    end
  end
  stampRev(bucket)
  return true
end

--- Delete the raider's own entry `id`. Returns it and the place it had.
function PlanMerge.RemoveCustom(bossKey, id, dbOverride)
  local bucket = getBucket(dbOverride or (RF.Profile and RF.Profile.GetDB()), bossKey)
  local index, entry = findCustom(bucket, id)
  if not index then
    return nil
  end
  table.remove(bucket.custom, index)
  stampRev(bucket)
  return entry, index
end

--- Put a removed entry back at `index`. False when its id is in use again.
function PlanMerge.RestoreCustom(bossKey, entry, index, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(bossKey) ~= "string" or bossKey == "" or type(entry) ~= "table" or type(entry.id) ~= "string" then
    return false
  end
  local bucket = getBucket(db, bossKey, true)
  if not bucket or findCustom(bucket, entry.id) then
    return false
  end
  if type(bucket.custom) ~= "table" then
    bucket.custom = {}
  end
  local last = #bucket.custom + 1
  table.insert(bucket.custom, math.max(1, math.min(tonumber(index) or last, last)), deepCopy(entry))
  stampRev(bucket)
  return true
end

--- One-time move of 0.1.0's `pastedNotes` plans into the personal layer.
function PlanMerge.MigratePastedNotes(dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(db) ~= "table" or type(db.pastedNotes) ~= "table" then
    return 0
  end
  local moved = 0
  for _, block in pairs(db.pastedNotes) do
    if type(block) == "table" and PlanMerge.ValidatePlanPayload(block) then
      PlanMerge.StorePaste(block, math.floor((tonumber(block.planRev) or 0) / 1000000), 0, db)
      moved = moved + 1
    end
  end
  db.pastedNotes = nil
  return moved
end

--- The untagged paste (no `EncounterID` header, C15) that applies to a boss on top
--- of its own bucket, or nil. It does when there is no guild plan and no paste for
--- that boss; only its pasted lines count.
function PlanMerge.UntaggedKeyFor(bossKey, plan, dbOverride)
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if not plan and bossKey ~= UNTAGGED_KEY and not PlanMerge.GetPasteInfo(bossKey, db) and PlanMerge.GetPasteInfo(UNTAGGED_KEY, db) then
    return UNTAGGED_KEY
  end
  return nil
end

--- `GetPasteInfo` for the pasted lines a boss shows, its own or the untagged ones.
function PlanMerge.GetActivePasteInfo(bossKey, plan, dbOverride)
  return PlanMerge.GetPasteInfo(PlanMerge.UntaggedKeyFor(bossKey, plan, dbOverride) or bossKey, dbOverride)
end

--- Find the best guild plan for `(encounterId, difficultyId)` across `Data.lua`
--- (current week first, highest planRev on ties) and `RoomFortyDB.livePush`.
--- Returns `plan, source, timeline`. A pasted note never wins over a plan: with no
--- plan at all the result is `nil, "paste"` when pasted entries apply.
function PlanMerge.SelectActivePlan(encounterId, difficultyId, dataOverride, dbOverride, nowEpochOverride)
  local data = dataOverride or RF.GetData()
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local bossKey = PlanMerge.BossKey(encounterId, difficultyId)

  local bestPlan = nil
  local bestSource = nil
  local bestRev = -1
  local liveWeek = PlanMerge.CurrentRaidWeek(nowEpochOverride)

  -- 1. Scan Data.lua plans matching encounterId + difficultyId.
  -- Prefer the current raid week so a next-week draft doesn't hijack tonight's
  -- raid, while advancing past a stale `data.week` if the real week rolled over.
  if type(data) == "table" and type(data.plans) == "table" then
    local currentWeek = type(data.week) == "string" and data.week or nil
    if currentWeek and liveWeek and liveWeek > currentWeek then
      currentWeek = liveWeek
    end
    local fallbackPlan, fallbackRev = nil, -1
    for i = 1, #data.plans do
      local p = data.plans[i]
      if type(p) == "table"
        and tonumber(p.encounterId) == tonumber(encounterId)
        and tonumber(p.difficultyId) == tonumber(difficultyId) then
        local rev = tonumber(p.planRev) or 0
        if currentWeek and p.week == currentWeek then
          if not bestPlan or rev > bestRev then
            bestPlan = p
            bestSource = "data"
            bestRev = rev
          end
        elseif not fallbackPlan or rev > fallbackRev then
          fallbackPlan = p
          fallbackRev = rev
        end
      end
    end
    if not bestPlan and fallbackPlan then
      bestPlan = fallbackPlan
      bestSource = "data"
    end
  end

  -- 2. Compare against RoomFortyDB.livePush[bossKey] (see `planBeats`).
  if type(db) == "table" and type(db.livePush) == "table" then
    local pushed = db.livePush[bossKey]
    if type(pushed) == "table" and not PlanMerge.IsOldPush(pushed, liveWeek)
      and (not bestPlan or planBeats(pushed, bestPlan, liveWeek)) then
      bestPlan = pushed
      bestSource = "livePush"
    end
  end

  if not bestPlan and PlanMerge.GetActivePasteInfo(bossKey, nil, db) then
    bestSource = "paste"
  end

  local timeline = nil
  if type(data) == "table" and type(data.bossTimelines) == "table" then
    timeline = data.bossTimelines[bossKey]
  end

  return bestPlan, bestSource, timeline
end

--- Accept an incoming officer live push ONLY when valid, within clock skew,
--- and it wins over the currently stored live push (`planBeats`).
function PlanMerge.AcceptLivePush(plan, dbOverride)
  local valid, err = PlanMerge.ValidatePlanPayload(plan)
  if not valid then
    return false, err
  end
  -- An officer whose addon has no plan for this week yet still sends last week's.
  if PlanMerge.IsOldPush(plan) then
    return false, "old_week"
  end
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(db) ~= "table" then
    return false, "no_db"
  end
  db.livePush = db.livePush or {}
  local bossKey = PlanMerge.BossKey(plan.encounterId, plan.difficultyId or 16)
  local existing = db.livePush[bossKey]
  if type(existing) == "table" and not planBeats(plan, existing, PlanMerge.CurrentRaidWeek()) then
    return false, "stale_rev"
  end
  db.livePush[bossKey] = plan
  return true, bossKey
end

-- Phase numbers. Plans and your own lines store `n`, the count of the saved
-- timeline's phases; notes (pasted or pushed) store Northern Sky's number, which is
-- also the encounter clock's: `stage` (see `EncounterBus.NumberPhases`). Everything
-- compiled carries both: `ph` = `n` to draw and edit by, `stage` to play by.

-- Past the last saved phase both go up by one a phase. Unchanged when there is
-- nothing to tell them apart.
local function convertPhase(order, value, from, to)
  value = tonumber(value)
  local last = order[#order]
  if not value or not last then
    return value
  end
  for i = 1, #order do
    if order[i][from] == value then
      return order[i][to]
    end
  end
  if value > last[from] then
    return math.floor(last[to]) + value - math.floor(last[from])
  end
  return value
end

--- The `n` for a note's phase number, and back.
function PlanMerge.PhaseOfNote(order, stage)
  return convertPhase(order, stage, "stage", "n")
end

function PlanMerge.StageOfPhase(order, n)
  return convertPhase(order, n, "n", "stage")
end

--- Compute `(timer, ph, pt, absT)` matching `src/renderer/plans/layout.ts:90` (C16).
local function resolveTiming(item, timeline)
  local phases = (type(timeline) == "table" and type(timeline.phases) == "table") and timeline.phases or nil
  local hasPhases = phases and #phases > 1
  local mode = item.timer
  if mode ~= "phase" and mode ~= "pull" then
    mode = (hasPhases or (type(item.ph) == "number" and item.ph > 1)) and "phase" or "pull"
  end
  if item.prePull == true or (tonumber(item.t) and tonumber(item.t) < 0) then
    local neg = tonumber(item.t) or tonumber(item.pt) or 0
    return "pull", 1, neg, neg
  end
  if mode == "pull" or (not hasPhases and (not item.ph or item.ph <= 1)) then
    local t = math.max(0, tonumber(item.t) or tonumber(item.pt) or 0)
    return "pull", 1, t, t
  end
  local ph = tonumber(item.ph)
  local pt = tonumber(item.pt)
  if ph and pt then
    local phaseStart = nil
    if phases then
      for i = 1, #phases do
        if phases[i].n == ph then
          phaseStart = tonumber(phases[i].t) or 0
          break
        end
      end
    end
    -- A phase this timeline doesn't have: draw it at its stored absolute time, as
    -- `placedAt` in `src/renderer/plans/layout.ts` does. It still fires on ph/pt.
    local absT = phaseStart and (phaseStart + pt) or tonumber(item.t) or pt
    return "phase", ph, math.max(0, pt), math.max(0, absT)
  end
  -- Derive phase & offset from absolute `t` against timeline phases.
  local absT = math.max(0, tonumber(item.t) or 0)
  local foundPh, foundStart = 1, 0
  if phases then
    for i = 1, #phases do
      local p = phases[i]
      if type(p.t) == "number" and p.t <= absT and p.t >= foundStart then
        foundPh = p.n or foundPh
        foundStart = p.t
      end
    end
  end
  return "phase", foundPh, math.max(0, absT - foundStart), absT
end

local function resolveSpellName(spellId)
  if not spellId then
    return nil
  end
  if type(C_Spell) == "table" and type(C_Spell.GetSpellName) == "function" then
    local ok, name = pcall(C_Spell.GetSpellName, spellId)
    if ok and name and not RF.IsSecret(name) then
      return name
    end
  end
  return "Spell #" .. tostring(spellId)
end
PlanMerge.SpellName = resolveSpellName -- what a line without a text of its own says

PlanMerge.awaitedItems = {} -- items asked for by `ItemName`, until they load

--- An item's name; "Item #id" until the client has loaded it (this asks for it),
--- nil with no id. The second value is false for that placeholder.
function PlanMerge.ItemName(itemId)
  itemId = tonumber(itemId)
  if not itemId then
    return nil
  end
  if type(C_Item) == "table" and type(C_Item.GetItemNameByID) == "function" then
    local ok, name = pcall(C_Item.GetItemNameByID, itemId)
    if ok and type(name) == "string" and not RF.IsSecret(name) and name ~= "" then
      return name, true
    end
    if type(C_Item.RequestLoadItemDataByID) == "function" and not PlanMerge.awaitedItems[itemId] then
      PlanMerge.awaitedItems[itemId] = true
      pcall(C_Item.RequestLoadItemDataByID, itemId)
    end
  end
  return "Item #" .. itemId, false
end

-- Plan times are 0.1 s steps: drop the float noise that adding an offset leaves.
local function roundTime(t)
  return math.floor(t * 10000 + 0.5) / 10000
end

-- A line from before the pull isn't clamped at 0: it may move up to the pull or past
-- it, and from 0 on it is an ordinary pull-timed line. Later lines still stop at 0.
local function shiftTime(rem, offset)
  local absT = rem.absT or 0
  if absT < 0 then
    absT = roundTime(absT + offset)
    rem.t, rem.pt, rem.absT, rem.prePull = absT, absT, absT, absT < 0
    return
  end
  local pt = rem.pt or 0
  local newPt = roundTime(math.max(0, pt + offset))
  rem.t = roundTime(math.max(0, (rem.t or 0) + offset))
  rem.pt = newPt
  -- `absT` moves as far as `pt` did: a phase line stops at its phase start.
  rem.absT = roundTime(math.max(0, absT + newPt - pt))
end

--- What a reminder looks and sounds like: an override may change any of these.
PlanMerge.CONTENT_FIELDS = {
  "text", "soundName", "ttsText", "countdown", "spellId", "itemId", "displayType", "colors", "duration",
  "ttsDisabled", "ttsTimer", "glowUnits",
}

-- Content that is taken as it is stored, when it has the right type.
local PLAIN_CONTENT = { displayType = "string", duration = "number", ttsTimer = "number", ttsDisabled = "boolean" }

--- Also keeps the values from before the override (`baseAbsT`, `base`) for the
--- timeline window. Compile time only, never per tick. `identity` and `roster` are
--- for an edit that plays on one spec only.
local function applyPersonalOverride(rem, override, identity, roster)
  rem.baseAbsT = rem.absT
  rem.base = { t = rem.t, pt = rem.pt }
  for i = 1, #PlanMerge.CONTENT_FIELDS do
    local field = PlanMerge.CONTENT_FIELDS[i]
    rem.base[field] = rem[field]
  end
  if type(override) ~= "table" then
    return rem
  end
  if override.muted == true then
    rem.muted = true
    rem.edited = true
  end
  if override.hidden == true then
    rem.hidden = true
    rem.edited = true
  end
  if type(override.offset) == "number" and override.offset ~= 0 then
    shiftTime(rem, override.offset)
    rem.edited = true
  end
  if type(override.text) == "string" and override.text ~= "" then
    rem.text = override.text
    rem.edited = true
  end
  -- "" is no sound at all, not the plan's. Left over after the plan lost its sound,
  -- it changes nothing; it stays stored for when the officer adds one again.
  if type(override.soundName) == "string" and (override.soundName ~= "" or rem.base.soundName) then
    rem.soundName = override.soundName ~= "" and override.soundName or nil
    rem.noSound = override.soundName == "" or nil -- the default warning sound neither
    rem.edited = true
  end
  if type(override.ttsText) == "string" and override.ttsText ~= "" then
    rem.ttsText = override.ttsText
    rem.edited = true
  end
  if type(override.countdown) == "number" then
    rem.countdown = override.countdown
    rem.edited = true
  end
  local changed = false
  -- A spell or an item, never both; a line named after its spell takes the new name.
  local spellId, itemId = tonumber(override.spellId), tonumber(override.itemId)
  if spellId or itemId then
    rem.spellId, rem.itemId = spellId, not spellId and itemId or nil
    if rem.autoText and not override.text then
      rem.text = resolveSpellName(spellId) or PlanMerge.ItemName(itemId)
    end
    changed = true
  end
  for field, kind in pairs(PLAIN_CONTENT) do
    if type(override[field]) == kind then
      rem[field] = override[field]
      changed = true
    end
  end
  if type(override.colors) == "table" then
    rem.colors = Reminders.NoteParser.ParseColors(override.colors) or rem.colors
    changed = true
  end
  if override.glowOff == true then
    if rem.base.glowUnits then -- a leftover, as with the sound
      rem.glowUnits = nil
      changed = true
    end
  elseif type(override.glowUnits) == "table" then
    rem.glowUnits = Reminders.NoteParser.ParseGlowUnits(override.glowUnits) or rem.glowUnits
    changed = true
  end
  if type(override.tag) == "string" and override.tag ~= "" then
    rem.onlyTag = override.tag
    rem.otherSpec = not Reminders.TagMatcher.MatchesTagString(override.tag, identity, roster) or nil
    changed = true
  end
  if changed then
    rem.edited, rem.restyled = true, true
  end
  return rem
end

local DISPLAY_TYPES = { icontext = true, text = true, icon = true, bar = true, circle = true }

local function inRange(v, lo, hi)
  return type(v) == "number" and v >= lo and v <= hi and v or nil
end

-- Characters a plan line's words may have: the server's limits, for a push that
-- never passed the server (tools/addon/plan-look-contract.json).
local MAX_TTS_TEXT, MAX_SOUND_NAME = 200, 100

local function filled(v, max)
  if type(v) ~= "string" or v == "" or string.find(v, "%c") then
    return nil
  end
  -- Four bytes a character at most, so an absurd text isn't even counted.
  return #v <= max * 4 and Reminders.NoteParser.CharCount(v) <= max and v or nil
end

local function wholeCountdown(v)
  v = inRange(v, 0, 10)
  return v and v == math.floor(v) and v or nil
end

local function wholeId(v)
  v = inRange(tonumber(v), 1, 9999999)
  return v and v == math.floor(v) and v or nil
end

-- How a plan line looks and sounds. A live push is another client's table, so
-- nothing is taken on trust; a nil field is the raider's own default.
local function planLook(item)
  local NoteParser = Reminders.NoteParser
  return {
    displayType = DISPLAY_TYPES[item.displayType] and item.displayType or nil,
    colors = NoteParser.ParseColors(item.colors),
    duration = inRange(item.duration, 1, 60) or inRange(item.dur, 1, 60),
    ttsDisabled = item.ttsDisabled == true, -- never nil: an override compares against it
    ttsText = filled(item.ttsText, MAX_TTS_TEXT),
    ttsTimer = inRange(item.ttsTimer, 0, 30),
    soundName = filled(item.soundName, MAX_SOUND_NAME),
    glowUnits = NoteParser.ParseGlowUnits(item.glowUnits),
    countdown = wholeCountdown(item.countdown),
  }
end

local function addFields(entry, fields)
  for k, v in pairs(fields) do
    entry[k] = v
  end
  return entry
end

-- A pasted reminder that repeats one already in the plan (the usual case: the
-- raid note pasted on top of the synced plan) must not cue twice.
local SAME_REMINDER_SECONDS = 1.5

local TAG_ALIASES = { all = "everyone", dps = "damager" }
for g = 1, 8 do
  TAG_ALIASES["g" .. g] = "group" .. g
end

-- A plan row or note `who` as the NSRT tag the Toolkit exports for it (`whoTag` in
-- `src/renderer/plans/export.ts`), so it can be compared with a pasted line's tag.
local function rowTag(row)
  return RF.AddonKey(row.name, row.realm)
end

local function whoTag(who, rows)
  if type(who) ~= "string" or who == "" then
    return "everyone"
  end
  local class = string.match(who, "^class:(.+)$")
  if class then
    return tostring(RF.CLASS_ID_BY_TOKEN[string.upper(class)] or who)
  end
  local row = rows[string.match(who, "^row:(.+)$") or ""]
  if type(row) == "table" then
    return rowTag(row)
  end
  return string.match(who, "^spec:(%d+)$") or who
end

local function tagTokens(tag)
  local out = {}
  for token in string.gmatch(tostring(tag or "everyone"), "%S+") do
    local low = string.lower(token)
    out[#out + 1] = TAG_ALIASES[low] or RF.AddonKey(low)
  end
  return out
end

-- Notes usually name raiders without a realm: compare realms only when both have one.
local function sameToken(a, b)
  if a == b then
    return true
  end
  local shortA, realmA = string.match(a, "^([^%-]+)%-?(.*)$")
  local shortB, realmB = string.match(b, "^([^%-]+)%-?(.*)$")
  return shortA ~= nil and shortA == shortB and (realmA == "" or realmB == "")
end

local function eachTokenIn(list, other)
  for i = 1, #list do
    local found = false
    for j = 1, #other do
      found = found or sameToken(list[i], other[j])
    end
    if not found then
      return false
    end
  end
  return true
end

local function sameAudience(tagA, tagB)
  local a, b = tagTokens(tagA), tagTokens(tagB)
  return eachTokenIn(a, b) and eachTokenIn(b, a)
end

-- Copy note turns `;`, `:` and `|` into spaces (`cleanText` in `export.ts`: NSRT
-- splits on them), so texts are compared that way.
local function plainText(s)
  return s and RF.Trim((string.gsub(string.gsub(s, "[;:|]", " "), "%s+", " ")))
end

local function samePress(planSpell, entry, planT, planText, t, text)
  return math.abs((planT or 0) - (t or 0)) <= SAME_REMINDER_SECONDS
    and ((entry.spellId ~= nil and tonumber(planSpell) == tonumber(entry.spellId))
      or plainText(planText) == plainText(text))
end

-- A pasted line repeats a plan line when they match before any override (`base`:
-- moving, renaming or hiding the plan line must not bring the copy back), or as a
-- shown plan line plays now (moved onto the copy, it must not cue twice).
local function planAlreadyHas(planLines, entry)
  for i = 1, #planLines do
    local p = planLines[i]
    -- `timer` is not compared: phase 1 counts from the pull, so "phase" and "pull"
    -- are the same clock there, and `resolveTiming` gives "pull" lines phase 1.
    if p.isMine == entry.isMine
      and p.ph == entry.ph
      -- `pressId`: what the raider presses, when the line shows an item or another spell.
      and (samePress(p.base.spellId, entry, p.base.t, p.base.text, entry.base.t, entry.base.text)
        or samePress(p.pressId, entry, p.base.t, p.base.text, entry.base.t, entry.base.text)
        or (not p.hidden and (samePress(p.spellId, entry, p.t, p.text, entry.t, entry.text)
          or samePress(p.pressId, entry, p.t, p.text, entry.t, entry.text))))
      -- Two teammates can press the same spell together: those are two lines.
      and (entry.isMine or sameAudience(p.audience, entry.audience)) then
      return true
    end
  end
  return false
end

--- Compile an active plan plus the raider's personal layer into sorted runtime
--- reminder entries for `identity`. `opts.bossKey` names the boss (needed when
--- `plan` is nil); with no plan the untagged paste may apply too (`UntaggedKeyFor`),
--- and each personal entry carries the `bucketKey` it is stored in.
--- Returns `reminders` (personal or shared per `opts.includeShared`), `allLines`
--- (for the Static Raid Note), `staticLines`, and `assignments` (this raider's
--- ready-check lines). `opts.includeHidden` keeps the lines the raider hid, flagged
--- `hidden`, so the timeline can bring them back.
function PlanMerge.CompilePlan(plan, timeline, identity, opts)
  opts = opts or {}
  local TagMatcher = Reminders.TagMatcher
  local roster = opts.roster or (RF.GetData() and RF.GetData().roster) or nil
  local includeShared = opts.includeShared == true
  local includeHidden = opts.includeHidden == true
  local db = opts.db or (RF.Profile and RF.Profile.GetDB())
  local bossKey = opts.bossKey or (plan and PlanMerge.BossKey(plan.encounterId, plan.difficultyId)) or UNTAGGED_KEY
  local personalBucket = (type(db) == "table" and type(db.personalReminders) == "table") and db.personalReminders[bossKey] or nil
  local overridesMap = (type(personalBucket) == "table" and type(personalBucket.overrides) == "table") and personalBucket.overrides or {}

  local phaseOrder = RF.EncounterBus.NumberPhases(type(timeline) == "table" and timeline.phases or nil)
  local function noteTiming(note)
    return resolveTiming({
      timer = note.timer, prePull = note.prePull, t = note.t, pt = note.pt,
      ph = PlanMerge.PhaseOfNote(phaseOrder, note.ph),
    }, timeline)
  end

  local reminders = {}
  local allLines = {}
  local planLines = {} -- every plan line, hidden or not
  local staticLines = {}
  local assignments = {}

  local function addAssignment(a)
    if type(a) == "table" and type(a.text) == "string" and TagMatcher.MatchesTagString(a.tag, identity, roster) then
      for i = 1, #assignments do
        if assignments[i] == a.text then
          return
        end
      end
      assignments[#assignments + 1] = a.text
    end
  end

  if type(plan) == "table" then
    if type(plan.assignments) == "table" then
      for i = 1, #plan.assignments do
        addAssignment(plan.assignments[i])
      end
    end
    -- Case A: Pasted NSRT plan block (`plan.reminders` array).
    if type(plan.reminders) == "table" then
      for i = 1, #plan.reminders do
        local r = plan.reminders[i]
        if type(r) == "table" then
          local isMine = TagMatcher.MatchesTagString(r.tag, identity, roster)
          local timer, ph, pt, absT = noteTiming(r)
          local label = (type(r.text) == "string" and r.text ~= "") and r.text or resolveSpellName(r.spellId) or "Reminder"
          local entry = applyPersonalOverride({
            id = r.id or ("paste-" .. tostring(i)),
            kind = r.spellId and "cd" or "note",
            isMine = isMine,
            ownerName = r.tag or "Everyone",
            audience = r.tag,
            ownerClass = nil,
            timer = timer,
            prePull = r.prePull == true or (absT < 0),
            ph = ph,
            pt = pt,
            t = (timer == "phase") and pt or absT,
            absT = absT,
            spellId = r.spellId,
            text = label,
            countdown = r.countdown,
            duration = r.duration,
            soundName = r.soundName,
            ttsDisabled = r.ttsDisabled == true,
            ttsText = r.ttsText,
            ttsTimer = r.ttsTimer,
            displayType = r.displayType,
            colors = Reminders.NoteParser.ParseColors(r.colors),
            glowUnits = Reminders.NoteParser.ParseGlowUnits(r.glowUnits),
          }, overridesMap[r.id], identity, roster)
          planLines[#planLines + 1] = entry
          if includeHidden or not entry.hidden then
            allLines[#allLines + 1] = entry
            if (isMine or includeShared) and (includeHidden or not entry.otherSpec) then
              reminders[#reminders + 1] = entry
            end
          end
        end
      end
      if type(plan.staticLines) == "table" then
        for i = 1, #plan.staticLines do
          if type(plan.staticLines[i]) == "string" then
            staticLines[#staticLines + 1] = plan.staticLines[i]
          end
        end
      end
    else
      -- Case B: Structured Data.lua / livePush plan (`rows`, `cds`, `notes`).
      local rows = type(plan.rows) == "table" and plan.rows or {}
      if type(plan.cds) == "table" then
        for cdId, cd in pairs(plan.cds) do
          local row = type(cd) == "table" and rows[cd.row] or nil
          if type(row) == "table" and row.inactive ~= true then
            local isMine = TagMatcher.MatchesRow(row, identity, roster)
            local timer, ph, pt, absT = resolveTiming(cd, timeline)
            local pressId = tonumber(cd.spellId)
            -- Shown: the officer's spell, else the item (its icon), else the cooldown itself.
            local shown = wholeId(cd.showSpellId)
            local itemId = not shown and wholeId(cd.itemId) or nil
            local spellId = shown
            if not spellId and not itemId then
              spellId = pressId
            end
            local noted = type(cd.note) == "string" and RF.Trim(cd.note) ~= ""
            local label = noted and RF.Trim(cd.note) or resolveSpellName(spellId)
            if not label then
              local name, known = PlanMerge.ItemName(itemId)
              label = known and name or resolveSpellName(pressId) or name or "Cooldown"
            end
            local entry = applyPersonalOverride(addFields({
              id = "cd:" .. tostring(cdId),
              kind = "cd",
              isMine = isMine,
              ownerName = row.name or "Raider",
              audience = rowTag(row),
              ownerClass = row.class,
              timer = timer,
              prePull = absT < 0,
              ph = ph,
              pt = pt,
              t = (timer == "phase") and pt or absT,
              absT = absT,
              spellId = spellId,
              itemId = itemId,
              pressId = pressId,
              text = label,
              autoText = not noted or nil, -- only its spell's or item's name
            }, planLook(cd)), overridesMap["cd:" .. tostring(cdId)], identity, roster)
            planLines[#planLines + 1] = entry
            if includeHidden or not entry.hidden then
              allLines[#allLines + 1] = entry
              if (isMine or includeShared) and (includeHidden or not entry.otherSpec) then
                reminders[#reminders + 1] = entry
              end
            end
          end
        end
      end

      if type(plan.notes) == "table" then
        for noteId, note in pairs(plan.notes) do
          if type(note) == "table" and type(note.text) == "string" and RF.Trim(note.text) ~= "" then
            local isMine = TagMatcher.MatchesWho(note.who, identity, rows, roster)
            local timer, ph, pt, absT = resolveTiming(note, timeline)
            local spellId = wholeId(note.spellId)
            local entry = applyPersonalOverride(addFields({
              id = "note:" .. tostring(noteId),
              kind = "note",
              isMine = isMine,
              ownerName = tostring(note.who or "all"),
              audience = whoTag(note.who, rows),
              ownerClass = nil,
              timer = timer,
              prePull = absT < 0,
              ph = ph,
              pt = pt,
              t = (timer == "phase") and pt or absT,
              absT = absT,
              spellId = spellId,
              itemId = not spellId and wholeId(note.itemId) or nil,
              text = RF.Trim(note.text),
            }, planLook(note)), overridesMap["note:" .. tostring(noteId)], identity, roster)
            planLines[#planLines + 1] = entry
            if includeHidden or not entry.hidden then
              allLines[#allLines + 1] = entry
              if (isMine or includeShared) and (includeHidden or not entry.otherSpec) then
                reminders[#reminders + 1] = entry
              end
            end
          end
        end
      end
    end
  end

  -- Append the raider's personal layer (RoomFortyDB.personalReminders[key].custom):
  -- their own extra reminders plus pasted notes, which may carry NSRT tags.
  local function addPersonal(key, pastedOnly)
    local bucket = type(db) == "table" and type(db.personalReminders) == "table" and db.personalReminders[key] or nil
    if type(bucket) ~= "table" or type(bucket.custom) ~= "table" then
      return
    end
    local overrides = type(bucket.overrides) == "table" and bucket.overrides or {}
    for i = 1, #bucket.custom do
      local c = bucket.custom[i]
      if pastedOnly and (type(c) ~= "table" or c.source ~= "paste") then
        c = nil
      end
      if type(c) == "table" and c.kind == "line" then
        if type(c.text) == "string" then
          staticLines[#staticLines + 1] = c.text
        end
      elseif type(c) == "table" and c.kind == "assign" then
        addAssignment(c)
      elseif type(c) == "table" then
        local pasted = c.source == "paste"
        local timer, ph, pt, absT
        if pasted then
          timer, ph, pt, absT = noteTiming(c)
        else
          timer, ph, pt, absT = resolveTiming(c, timeline)
        end
        local label = (type(c.text) == "string" and c.text ~= "") and c.text
          or resolveSpellName(c.spellId) or PlanMerge.ItemName(c.itemId) or "Personal"
        local id = c.id or ("personal-" .. tostring(i))
        local entry = applyPersonalOverride({
          id = id,
          kind = "personal",
          bucketKey = key,
          source = c.source,
          edited = c.edited == true or nil,
          isMine = TagMatcher.MatchesTagString(c.tag, identity, roster),
          ownerName = (pasted and c.tag) or (identity and identity.name) or "Me",
          audience = c.tag,
          ownerClass = (not pasted and identity) and identity.classToken or nil,
          timer = timer,
          prePull = c.prePull == true or (absT < 0),
          ph = ph,
          pt = pt,
          t = (timer == "phase") and pt or absT,
          absT = absT,
          -- Hide and mute of an own line live on the entry: override ids are plan lines.
          muted = c.muted == true or nil,
          hidden = c.hidden == true or nil,
          spellId = tonumber(c.spellId),
          itemId = not c.spellId and tonumber(c.itemId) or nil,
          text = label,
          countdown = tonumber(c.countdown),
          duration = tonumber(c.duration),
          soundName = c.soundName,
          ttsDisabled = c.ttsDisabled == true,
          ttsText = c.ttsText,
          ttsTimer = c.ttsTimer,
          displayType = c.displayType,
          colors = Reminders.NoteParser.ParseColors(c.colors),
          glowUnits = Reminders.NoteParser.ParseGlowUnits(c.glowUnits),
        }, overrides[id], identity, roster)
        -- A pasted line the raider has since edited is theirs, never a repeat.
        local repeated = pasted and c.edited ~= true and planAlreadyHas(planLines, entry)
        if (includeHidden or not entry.hidden) and not repeated then
          allLines[#allLines + 1] = entry
          if entry.isMine or includeShared then
            reminders[#reminders + 1] = entry
          end
        end
      end
    end
  end
  addPersonal(bossKey)
  local untagged = PlanMerge.UntaggedKeyFor(bossKey, plan, db)
  if untagged then
    addPersonal(untagged, true)
  end

  local function sortEntries(a, b)
    if a.absT ~= b.absT then
      return a.absT < b.absT
    end
    return tostring(a.id) < tostring(b.id)
  end

  for i = 1, #allLines do
    allLines[i].stage = PlanMerge.StageOfPhase(phaseOrder, allLines[i].ph)
  end
  table.sort(reminders, sortEntries)
  table.sort(allLines, sortEntries)

  return reminders, allLines, staticLines, assignments
end

return PlanMerge
