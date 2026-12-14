-- [RoomForty_Reminders] Monotonic planRev merger & runtime reminder compiler
-- (Wave 6.1a — Pure Lua 5.1).
--
-- Enforces Wave 6 Contract Invariant 2:
--   Every boss plan in `RoomForty_Data.plans` and every live officer broadcast
--   in `RoomFortyDB.livePush[bossKey]` carries a monotonic `planRev`.
--   `max(Data.lua.planRev, livePush.planRev)` ALWAYS wins so neither a stale
--   Data.lua nor an older raid push overwrites newer assignments.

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

--- Find the best plan for `(encounterId, difficultyId)` across `Data.lua`
--- (current week first, highest planRev on ties) and `RoomFortyDB.livePush`.
--- Returns `plan, source ("data" | "livePush" | "paste"), timeline`.
function PlanMerge.SelectActivePlan(encounterId, difficultyId, dataOverride, dbOverride, nowEpochOverride)
  local data = dataOverride or RF.GetData()
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  local bossKey = PlanMerge.BossKey(encounterId, difficultyId)

  local bestPlan = nil
  local bestSource = nil
  local bestRev = -1

  -- 1. Scan Data.lua plans matching encounterId + difficultyId.
  -- Prefer the current raid week so a next-week draft doesn't hijack tonight's
  -- raid, while advancing past a stale `data.week` if the real week rolled over.
  if type(data) == "table" and type(data.plans) == "table" then
    local currentWeek = type(data.week) == "string" and data.week or nil
    local liveWeek = PlanMerge.CurrentRaidWeek(nowEpochOverride)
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
      bestRev = fallbackRev
    end
  end

  -- 2. Compare against RoomFortyDB.livePush[bossKey] (monotonic planRev).
  if type(db) == "table" and type(db.livePush) == "table" then
    local pushed = db.livePush[bossKey]
    if type(pushed) == "table" then
      local pushedRev = tonumber(pushed.planRev) or 0
      if not bestPlan or pushedRev > bestRev then
        bestPlan = pushed
        bestSource = "livePush"
        bestRev = pushedRev
      end
    end
  end

  -- 3. Exact-boss pasted note competes by planRev; untagged `"0-16"` paste is
  -- ONLY used as a fallback when no Data.lua or livePush plan exists (C15).
  if type(db) == "table" and type(db.pastedNotes) == "table" then
    local exactPaste = db.pastedNotes[bossKey]
    if type(exactPaste) == "table" then
      local pastedRev = tonumber(exactPaste.planRev) or 0
      if not bestPlan or pastedRev > bestRev then
        bestPlan = exactPaste
        bestSource = "paste"
        bestRev = pastedRev
      end
    elseif not bestPlan and type(db.pastedNotes["0-16"]) == "table" then
      bestPlan = db.pastedNotes["0-16"]
      bestSource = "paste"
      bestRev = tonumber(bestPlan.planRev) or 0
    end
  end

  local timeline = nil
  if type(data) == "table" and type(data.bossTimelines) == "table" then
    timeline = data.bossTimelines[bossKey]
  end

  return bestPlan, bestSource, timeline
end

--- Accept an incoming officer live push ONLY when valid, within clock skew,
--- and its `planRev` is strictly higher than the currently stored live push.
function PlanMerge.AcceptLivePush(plan, dbOverride)
  local valid, err = PlanMerge.ValidatePlanPayload(plan)
  if not valid then
    return false, err
  end
  local db = dbOverride or (RF.Profile and RF.Profile.GetDB())
  if type(db) ~= "table" then
    return false, "no_db"
  end
  db.livePush = db.livePush or {}
  local bossKey = PlanMerge.BossKey(plan.encounterId, plan.difficultyId or 16)
  local incomingRev = tonumber(plan.planRev) or 0
  local existing = db.livePush[bossKey]
  local existingRev = existing and (tonumber(existing.planRev) or 0) or -1
  if existing and incomingRev <= existingRev then
    return false, "stale_rev"
  end
  db.livePush[bossKey] = plan
  return true, bossKey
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
    local phaseStart = 0
    if phases then
      for i = 1, #phases do
        if phases[i].n == ph then
          phaseStart = tonumber(phases[i].t) or 0
          break
        end
      end
    end
    return "phase", ph, math.max(0, pt), math.max(0, phaseStart + pt)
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

local function applyPersonalOverride(rem, override)
  if type(override) ~= "table" then
    return rem
  end
  if override.muted == true then
    rem.muted = true
  end
  if override.hidden == true then
    rem.hidden = true
  end
  if type(override.offset) == "number" and override.offset ~= 0 then
    rem.t = math.max(0, (rem.t or 0) + override.offset)
    rem.pt = math.max(0, (rem.pt or 0) + override.offset)
    rem.absT = math.max(0, (rem.absT or 0) + override.offset)
  end
  if type(override.text) == "string" and override.text ~= "" then
    rem.text = override.text
  end
  if type(override.soundName) == "string" and override.soundName ~= "" then
    rem.soundName = override.soundName
  end
  if type(override.ttsText) == "string" and override.ttsText ~= "" then
    rem.ttsText = override.ttsText
  end
  if type(override.countdown) == "number" then
    rem.countdown = override.countdown
  end
  return rem
end

--- Compile an active plan into sorted runtime reminder entries for `identity`.
--- Returns `reminders` (personal or shared per `opts.includeShared`), `allLines`
--- (for the Static Raid Note), and `staticLines`.
function PlanMerge.CompilePlan(plan, timeline, identity, opts)
  opts = opts or {}
  local TagMatcher = Reminders.TagMatcher
  local roster = opts.roster or (RF.GetData() and RF.GetData().roster) or nil
  local includeShared = opts.includeShared == true
  local db = opts.db or (RF.Profile and RF.Profile.GetDB())
  local bossKey = plan and PlanMerge.BossKey(plan.encounterId, plan.difficultyId) or "0-16"
  local personalBucket = (type(db) == "table" and type(db.personalReminders) == "table") and db.personalReminders[bossKey] or nil
  local overridesMap = (type(personalBucket) == "table" and type(personalBucket.overrides) == "table") and personalBucket.overrides or {}

  local reminders = {}
  local allLines = {}
  local staticLines = {}

  if type(plan) == "table" then
    -- Case A: Pasted NSRT plan block (`plan.reminders` array).
    if type(plan.reminders) == "table" then
      for i = 1, #plan.reminders do
        local r = plan.reminders[i]
        if type(r) == "table" then
          local isMine = TagMatcher.MatchesTagString(r.tag, identity, roster)
          local timer, ph, pt, absT = resolveTiming(r, timeline)
          local label = (type(r.text) == "string" and r.text ~= "") and r.text or resolveSpellName(r.spellId) or "Reminder"
          local entry = applyPersonalOverride({
            id = r.id or ("paste-" .. tostring(i)),
            kind = r.spellId and "cd" or "note",
            isMine = isMine,
            ownerName = r.tag or "Everyone",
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
          }, overridesMap[r.id])
          if not entry.hidden then
            allLines[#allLines + 1] = entry
            if isMine or includeShared then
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
            local spellId = tonumber(cd.spellId)
            local label = (type(cd.note) == "string" and RF.Trim(cd.note) ~= "")
              and RF.Trim(cd.note)
              or resolveSpellName(spellId)
              or "Cooldown"
            local entry = applyPersonalOverride({
              id = "cd:" .. tostring(cdId),
              kind = "cd",
              isMine = isMine,
              ownerName = row.name or "Raider",
              ownerClass = row.class,
              timer = timer,
              ph = ph,
              pt = pt,
              t = (timer == "phase") and pt or absT,
              absT = absT,
              spellId = spellId,
              text = label,
              countdown = tonumber(cd.countdown),
              duration = tonumber(cd.dur),
            }, overridesMap["cd:" .. tostring(cdId)])
            if not entry.hidden then
              allLines[#allLines + 1] = entry
              if isMine or includeShared then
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
            local entry = applyPersonalOverride({
              id = "note:" .. tostring(noteId),
              kind = "note",
              isMine = isMine,
              ownerName = tostring(note.who or "all"),
              ownerClass = nil,
              timer = timer,
              ph = ph,
              pt = pt,
              t = (timer == "phase") and pt or absT,
              absT = absT,
              spellId = tonumber(note.spellId),
              text = RF.Trim(note.text),
              countdown = tonumber(note.countdown),
              duration = tonumber(note.dur),
            }, overridesMap["note:" .. tostring(noteId)])
            if not entry.hidden then
              allLines[#allLines + 1] = entry
              if isMine or includeShared then
                reminders[#reminders + 1] = entry
              end
            end
          end
        end
      end
    end
  end

  -- Append personal extra reminders (from RoomFortyDB.personalReminders[bossKey].custom).
  if type(personalBucket) == "table" and type(personalBucket.custom) == "table" then
    for i = 1, #personalBucket.custom do
      local c = personalBucket.custom[i]
      if type(c) == "table" then
        local timer, ph, pt, absT = resolveTiming(c, timeline)
        local entry = {
          id = c.id or ("personal-" .. tostring(i)),
          kind = "personal",
          isMine = true,
          ownerName = identity and identity.name or "Me",
          ownerClass = identity and identity.classToken or nil,
          timer = timer,
          ph = ph,
          pt = pt,
          t = (timer == "phase") and pt or absT,
          absT = absT,
          spellId = tonumber(c.spellId),
          text = c.text or resolveSpellName(c.spellId) or "Personal",
          countdown = tonumber(c.countdown),
          duration = tonumber(c.duration),
          soundName = c.soundName,
          ttsText = c.ttsText,
        }
        allLines[#allLines + 1] = entry
        reminders[#reminders + 1] = entry
      end
    end
  end

  local function sortEntries(a, b)
    if a.absT ~= b.absT then
      return a.absT < b.absT
    end
    return tostring(a.id) < tostring(b.id)
  end

  table.sort(reminders, sortEntries)
  table.sort(allLines, sortEntries)

  return reminders, allLines, staticLines
end

return PlanMerge
