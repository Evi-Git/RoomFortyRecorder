-- [RoomForty_Reminders] Officer Live Push (zero /reload) & `/tk paste` Modal
-- (Wave 6.1a — Midnight 12.1.7).
--
-- Features (Wave 6 Contract Invariants 2 & 3):
--   * Officers push active boss plans over `RF40` (`PLAN_PUSH`) manually via
--     `/tk push` or automatically on Ready Check when their `planRev` is newer.
--     The raid leader's ready check also sends this week's other changed plans, and
--     tells everyone which boss the leader picked (`PLAN_BOSS`).
--     What was sent, and who had it, is kept for the week (`RoomFortyDB.sentPlans`).
--   * Strictly lockdown-gated through `RoomForty.Comms`.
--   * Receivers accept ONLY when `incoming.planRev > current.planRev` (within a
--     raid week; an earlier week's push never plays) and
--     immediately recompile active reminders & Static Raid Note without `/reload`.
--   * `/tk paste` escape hatch parses NSRT / Viserio / Toolkit notes locally
--     or broadcasts them to the raid with a live packet-budget preview.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local LivePush = {}
Reminders.LivePush = LivePush

local waiting = {} -- by boss: { rev, msg, more } last handed to the send queue
local lastMore -- the last PLAN_MORE: it can go on behind a PLAN_PUSH of the same boss
local toldOld = {} -- by boss: a ready check said its plan is from an earlier week
local toldBig = {} -- by boss: the leader heard its plan is too large to send
local others = {} -- other bosses still to send after a ready check, in order
local clears = {} -- by boss, and "" for all: how often `/tk push clear` took it back
local killed = nil -- the boss killed last: still loaded, but not the next one
local ownPick = nil -- the boss we picked ourselves, not by a pull or through another officer
local leaderSaid = nil -- when the leader last told us which boss is next
local LEADER_HOLDS = 60 -- for how long no officer's plan changes it
local EVENING = 8 * 3600 -- how long "who had it" counts
local pasteFrame = nil

--- Is this a guild plan from an earlier raid week? Those all name their week, a note
--- does not. Everyone would refuse it (`AcceptLivePush`).
local function isLastWeeks(plan)
  return plan.week ~= nil and Reminders.PlanMerge.IsOldPush(plan)
end

local function stampInGameRev()
  return (RF.ServerTime() * 1000) * 1000 + 1
end

local function without(source, keys)
  local out = {}
  for k, v in pairs(source) do
    if not keys[k] then
      out[k] = v
    end
  end
  return out
end

-- Only the Toolkit reads these, and a push has a packet budget.
local UNREAD_PLAN = { abilities = true, updatedAt = true, timelinePullId = true }
local UNREAD = { cds = { anchor = true }, rows = { order = true } }

--- A copy to send: the loaded plan is never changed.
local function pushCopy(plan)
  local out = without(plan, UNREAD_PLAN)
  for section, keys in pairs(UNREAD) do
    if type(plan[section]) == "table" then
      out[section] = {}
      for id, item in pairs(plan[section]) do
        out[section][id] = type(item) == "table" and without(item, keys) or item
      end
    end
  end
  return out
end

local function raidNames()
  local names = {}
  for i = 1, type(GetRaidRosterInfo) == "function" and type(GetNumGroupMembers) == "function" and GetNumGroupMembers() or 0 do
    local name, _, _, _, _, _, _, online = GetRaidRosterInfo(i)
    if online and name and not RF.IsSecret(name) then
      names[RF.AddonKey(name)] = true
    end
  end
  return names
end

--- By boss: `{ rev, who, at, more }`, what went out this raid week, who was online then
--- and when. `more`: some of them were only sent it as `PLAN_MORE`.
--- Saved, as new plans only arrive with a /reload.
local function sentPlans()
  local db = RF.Profile.GetDB()
  local data = RF.GetData()
  local week = Reminders.PlanMerge.CurrentRaidWeek() or (data and data.week)
  if type(db.sentPlans) ~= "table" or db.sentPlans.week ~= week then
    db.sentPlans = { week = week, bosses = {} }
  end
  return db.sentPlans.bosses
end

--- Who has it, as far as that still counts: someone who reloaded or dropped out
--- while it went out gets it the next raid night.
local function whoHad(sent)
  return RF.ServerTime() - (sent.at or 0) < EVENING and sent.who or nil
end

local function markSent(bossKey, rev, names, more)
  local bosses = sentPlans()
  local old, at = bosses[bossKey], RF.ServerTime()
  -- An older plan that was still waiting while a newer one overtook it.
  if old and old.rev > rev then return end
  -- Who only got `PLAN_MORE` may have missed this one, and needs it on 0.2.13 and older.
  local had = old and old.rev == rev and (more or not old.more) and whoHad(old)
  if had then
    at = old.at
    local new = false
    for name in pairs(names) do
      new = new or not had[name]
    end
    more = more and (old.more or new)
    for name in pairs(had) do
      names[name] = true
    end
  end
  bosses[bossKey] = { rev = rev, who = names, at = at, more = more or nil }
end

--- Is there a newer revision than what went out, or someone online who missed it?
local function isDue(bossKey, rev)
  local sent = sentPlans()[bossKey]
  if rev > (sent and sent.rev or 0) then
    return true
  end
  local had = sent and whoHad(sent) or {}
  for name in pairs(sent and raidNames() or {}) do
    if not had[name] then
      return true
    end
  end
  return false
end

local function isLeader()
  return type(UnitIsGroupLeader) == "function" and UnitIsGroupLeader("player")
end

--- Does `sender` lead the group? Also true when the game doesn't name who does.
local function isFromLeader(sender)
  local prefix, key = IsInRaid() and "raid" or "party", RF.AddonKey(sender)
  for i = 1, GetNumGroupMembers() do
    if UnitIsGroupLeader(prefix .. i) then
      local name, realm = UnitName(prefix .. i)
      if RF.IsSecret(name) or RF.IsSecret(realm) or not name then return true end
      -- Without a realm, a sender is from ours.
      local own = GetNormalizedRealmName()
      if not realm or realm == "" then realm = own end
      local leader = RF.AddonKey(name, realm)
      return key == leader or leader == RF.AddonKey(name, own) and key == RF.AddonKey(name)
    end
  end
  return not isLeader()
end

--- The loaded boss, `encounterId, difficultyId`, if this officer picked it: with
--- `/tk boss` or by pulling it. The week's first one loads by itself, and after a kill
--- the next one isn't picked yet.
local function pickedBoss()
  local rt = Reminders.Engine and Reminders.Engine.GetRuntime()
  local enc = rt and rt.bossExplicit and tonumber(rt.encounterId) or 0
  local diff = rt and tonumber(rt.difficultyId) or 16
  if enc > 0 and Reminders.PlanMerge.BossKey(enc, diff) ~= killed then
    return enc, diff
  end
end

--- We picked the loaded boss ourselves, maybe the one just killed for another run.
function LivePush.OnPicked()
  killed = nil
  local enc, diff = pickedBoss()
  ownPick = enc and Reminders.PlanMerge.BossKey(enc, diff)
end

--- Do we lead, with the boss loaded that we picked ourselves?
local function holdsPick()
  local enc, diff = pickedBoss()
  return isLeader() and enc ~= nil and Reminders.PlanMerge.BossKey(enc, diff) == ownPick
end

--- Tell the raid which boss the leader picked, if it is one of this difficulty (nil: any).
--- Most have its plan already, and it can't change their boss.
local function tellBoss(difficultyId)
  local enc, diff = pickedBoss()
  if enc and isLeader() and RF.Comms and diff == (difficultyId or diff) then
    RF.Comms.Send("PLAN_BOSS", { e = enc, d = diff })
    leaderSaid = RF.Now() -- holds here as long as it does for the raid
  end
end

local sendNext

-- Not from inside the queue's own flush, so messages of other modules get in first.
local function sendNextSoon()
  if type(C_Timer) == "table" and type(C_Timer.After) == "function" then
    C_Timer.After(0, sendNext)
  else
    sendNext()
  end
end

--- Broadcast the active boss plan over `RF40` (`PLAN_PUSH`). `extra` marks a plan that
--- doesn't change the receiver's boss. 0.2.13 and older don't read the mark: there every
--- `PLAN_PUSH` does. So the plan of another boss (`more`) goes out as `PLAN_MORE`, which
--- they ignore, and waits behind every other message.
function LivePush.PushPlan(plan, silent, extra, more)
  if type(plan) ~= "table" or not plan.encounterId or tonumber(plan.encounterId) <= 0 then
    if not silent then
      RF.PrintError("No active boss plan loaded to push.")
    end
    return false
  end
  if not RF.IsOfficer() then
    if not silent then
      RF.PrintError("Only Raid Leader or Raid Assistants can push live plans to the raid.")
    end
    return false
  end
  if not RF.Comms then
    return false
  end
  local bossKey = Reminders.PlanMerge.BossKey(plan.encounterId, plan.difficultyId or 16)
  if isLastWeeks(plan) then
    if not silent then
      RF.PrintError(string.format(
        "Plan %s is from an earlier raid week, so it wasn't sent. Sync with the Toolkit and /reload to get this week's.",
        bossKey
      ))
    end
    return false, 0, 0, "old_week"
  end
  local rev = tonumber(plan.planRev) or 0
  local copy = pushCopy(plan)
  copy.extra = extra or nil
  local names = raidNames()
  local function cleared()
    return (clears[bossKey] or 0) + (clears[""] or 0)
  end
  local before = cleared()
  local chunks, sent, bytes, err, msg = RF.Comms.Send(more and "PLAN_MORE" or "PLAN_PUSH", copy, nil, nil, function()
    if cleared() == before then
      markSent(bossKey, rev, names, more)
    end
    sendNextSoon()
  end, more)
  if err == "payload_too_large" then
    if not silent then
      RF.PrintError(string.format(
        "Plan %s is too large to broadcast (%d bytes; exceeds %d-packet limit). Sync via Toolkit instead.",
        bossKey,
        bytes or 0,
        RF.Comms.MAX_INBOUND_CHUNKS
      ))
    end
    return false, 0, bytes, err
  end
  waiting[bossKey] = { rev = rev, msg = msg, more = more }
  lastMore = more and msg or lastMore
  if not silent then
    RF.Print(string.format(
      "Pushed plan %s (rev %s) — %d packet(s), %d bytes%s.",
      bossKey,
      tostring(plan.planRev or 0),
      chunks,
      bytes,
      sent >= chunks and "" or RF.Comms.IsLockedDown() and " (queued until combat ends)"
        or " (the rest follows at about one a second)"
    ))
  end
  return true, chunks, bytes
end

function LivePush.PushActive(silent)
  local plan = Reminders.Engine and Reminders.Engine.GetActivePlan()
  if not plan then
    local data = RF.GetData()
    if type(data) == "table" and type(data.plans) == "table" and #data.plans > 0 then
      plan = data.plans[1]
    end
  end
  tellBoss()
  return LivePush.PushPlan(plan, silent)
end

--- Clear live-push overrides AND pasted notes for one bossKey or all bosses
--- (`/tk push clear [bossKey]`; C5, Q2): afterwards only synced guild plans and the
--- raider's own custom reminders are left.
function LivePush.ClearLivePush(bossKey)
  local cleared = Reminders.PlanMerge.ClearLivePush(bossKey)
  local pastes = Reminders.PlanMerge.ClearPaste(bossKey)
  local one = type(bossKey) == "string" and bossKey ~= "" and bossKey or ""
  clears[one] = (clears[one] or 0) + 1
  if one ~= "" then
    sentPlans()[bossKey], waiting[bossKey], toldBig[bossKey] = nil, nil, nil
    RF.Print(string.format("Cleared %d live-push override(s) and %d pasted note(s) for %s.", cleared, pastes, bossKey))
  else
    RF.Profile.GetDB().sentPlans = nil
    waiting, toldBig, others = {}, {}, {}
    RF.Print(string.format(
      "Cleared %d live-push override(s) and %d pasted note(s). Back to synced guild plans.",
      cleared,
      pastes
    ))
  end
  if Reminders.Engine then
    Reminders.Engine.Reload()
  end
  return cleared, pastes
end

--- Clear only pasted notes (`/tk paste clear`, Settings button).
function LivePush.ClearPastedNotes()
  local cleared = Reminders.PlanMerge.ClearPaste(nil)
  RF.Print(string.format("Cleared %d pasted note%s.", cleared, cleared == 1 and "" or "s"))
  if Reminders.Engine then
    Reminders.Engine.Reload()
  end
  return cleared
end

--- Send a parsed note to the raid as a live push. On any failure the previous
--- live push is put back, so the officer never keeps a plan the raid didn't get.
local function pushBlock(blk, rev, db)
  if (tonumber(blk.encounterId) or 0) <= 0 then
    return false
  end
  blk.planRev = rev
  local bossKey = Reminders.PlanMerge.BossKey(blk.encounterId, blk.difficultyId)
  local previous = db.livePush and db.livePush[bossKey]
  if not Reminders.PlanMerge.AcceptLivePush(blk, db) then
    return false
  end
  if LivePush.PushPlan(blk, true) then
    return true
  end
  db.livePush[bossKey] = previous
  return false
end

--- Apply a pasted NSRT note string locally (and optionally push to raid).
function LivePush.ApplyPastedNote(text, pushToRaid)
  local blocks = Reminders.NoteParser.Parse(text)
  if #blocks == 0 then
    RF.PrintError("Could not parse any reminders or note lines from pasted text.")
    return 0
  end
  local db = RF.Profile.GetDB()
  local at = RF.ServerTime()
  local rev = stampInGameRev()
  local totalReminders = 0
  local canPush = (pushToRaid == true) and RF.IsOfficer()
  local pushedCount = 0
  for i = 1, #blocks do
    local blk = blocks[i]
    totalReminders = totalReminders + #blk.reminders
    if canPush and pushBlock(blk, rev + i, db) then
      -- The raid (this client included) now has it as a live push: an older local
      -- paste for the same boss would only add stale lines on top.
      Reminders.PlanMerge.ClearPaste(Reminders.PlanMerge.BossKey(blk.encounterId, blk.difficultyId), db)
      pushedCount = pushedCount + 1
    else
      local base = Reminders.PlanMerge.SelectActivePlan(blk.encounterId, blk.difficultyId, nil, db)
      Reminders.PlanMerge.StorePaste(blk, at, base and tonumber(base.planRev) or 0, db)
    end
    RF.FireCallback("PLAN_UPDATED", blk.encounterId, blk.difficultyId)
  end
  if pushedCount > 0 then
    LivePush.OnPicked()
    tellBoss() -- the note's boss is the loaded one now
  end
  local suffix
  if pushedCount > 0 then
    suffix = string.format(" and pushed %d block(s) to raid", pushedCount)
  elseif pushToRaid and not RF.IsOfficer() then
    suffix = " locally (Raid Leader/Assist required to push to raid)"
  elseif pushToRaid then
    suffix = " locally only: it could not be sent to the raid (no EncounterID header, or too large)"
  else
    suffix = " locally"
  end
  RF.Print(string.format(
    "Applied %d boss block(s) (%d reminder(s))%s.",
    #blocks,
    totalReminders,
    suffix
  ))
  return #blocks
end

--- Plain-English summary for the Settings "Live Push & Paste" Actions Card (Q12).
function LivePush.GetStatusSummary()
  local db = RF.Profile and RF.Profile.GetDB() or {}
  local lpCount = 0
  if type(db.livePush) == "table" then
    for _ in pairs(db.livePush) do lpCount = lpCount + 1 end
  end
  local pasteCount = #Reminders.PlanMerge.ListPastedKeys(db)
  local rt = Reminders.Engine and Reminders.Engine.GetRuntime and Reminders.Engine.GetRuntime()
  local src = rt and rt.planSource or nil
  local srcText = (Reminders.Display and Reminders.Display.GetSourceLabel and Reminders.Display.GetSourceLabel(src)) or "Not synced"
  local bossText = (rt and rt.bossName and rt.bossName ~= "") and rt.bossName or "No boss selected"
  return string.format(
    "Active: %s (%s)  ·  Live overrides: %d  ·  Pasted notes: %d",
    bossText,
    srcText,
    lpCount,
    pasteCount
  )
end

local function openPasteModal()
  if not RF.IsWoW then
    return
  end
  if not pasteFrame then
    -- GQ-10 §2: 560x356 Atmospheric Glass modal on independent Escape stack
    local f = RF.Widgets.CreateWindowShell({
      name = "RoomFortyPasteModal",
      width = 560,
      height = 356,
      headerHeight = 40,
      title = "Paste Raid Note",
      subtitle = "NSRT / Raid Note format",
      titleSize = 14,
    })
    pasteFrame = f

    local well = CreateFrame("Frame", nil, f.body, "BackdropTemplate")
    well:SetPoint("TOPLEFT", f.body, "TOPLEFT", 12, -10)
    well:SetPoint("BOTTOMRIGHT", f.body, "BOTTOMRIGHT", -12, 48)
    RF.Theme.ApplyBackdrop(well, "bgControl", "borderHairline")

    local scrollWrap = RF.Widgets.CreateScrollContainer(well, {
      top = 6,
      bottom = 6,
      left = 6,
      right = 6,
      childWidth = 508,
    })

    local edit = CreateFrame("EditBox", nil, scrollWrap.child)
    edit:SetMultiLine(true)
    edit:SetAutoFocus(false)
    edit:SetWidth(504)
    edit:SetHeight(230)
    edit:SetPoint("TOPLEFT", scrollWrap.child, "TOPLEFT", 2, -2)
    RF.Theme.StyleFontString(edit, 11.5, "textPrimary", "window")
    edit:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
    f.edit = edit
    f.scrollWrap = scrollWrap

    -- Clicking anywhere in the empty well focuses the multiline EditBox
    well:EnableMouse(true)
    well:SetScript("OnMouseDown", function()
      edit:SetFocus()
    end)

    local budgetText = f.body:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
    budgetText:SetPoint("BOTTOMLEFT", f.body, "BOTTOMLEFT", 14, 17)
    RF.Theme.StyleFontString(budgetText, 10.5, "textSecondary", "window")
    budgetText:SetText("Paste a raid note with boss header and timed lines...")
    f.budgetText = budgetText

    edit:SetScript("OnTextChanged", function(self)
      local txt = self:GetText() or ""
      local h = math.max(230, (self:GetHeight() or 230))
      scrollWrap.child:SetHeight(h + 16)
      scrollWrap.UpdateScrollRange()
      if RF.Comms and #txt > 0 then
        local chunks, bytes = RF.Comms.EstimateBudget("PLAN_PUSH", { raw = txt })
        local over = chunks > RF.Comms.MAX_INBOUND_CHUNKS
        local limitNote = over and "  |cfff87171(Too large for in-game broadcast)|r" or ""
        budgetText:SetText(string.format("Est. broadcast: %d packet%s · %d bytes%s", chunks, chunks == 1 and "" or "s", bytes, limitNote))
      else
        budgetText:SetText("Paste a raid note with boss header and timed lines...")
      end
    end)

    local btnPush = RF.Widgets.CreateButton(f.body, {
      label = "Apply & Push",
      width = 116,
      height = 26,
      variant = "accent",
      tooltipTitle = "Apply & Push to Raid",
      tooltip = "Applies locally and broadcasts this note to your raid (Raid Leader or Assistant required).",
      onClick = function()
        LivePush.ApplyPastedNote(f.edit:GetText() or "", true)
        f:Hide()
      end,
    })
    btnPush:SetPoint("BOTTOMRIGHT", f.body, "BOTTOMRIGHT", -12, 11)
    f.btnPush = btnPush

    local btnLocal = RF.Widgets.CreateButton(f.body, {
      label = "Apply Local",
      width = 104,
      height = 26,
      variant = "secondary",
      tooltipTitle = "Apply Locally Only",
      tooltip = "Adds this note to your own reminders, on top of the guild plan. Remove it with /tk paste clear.",
      onClick = function()
        LivePush.ApplyPastedNote(f.edit:GetText() or "", false)
        f:Hide()
      end,
    })
    btnLocal:SetPoint("RIGHT", btnPush, "LEFT", -8, 0)
  end

  if pasteFrame.btnPush then
    pasteFrame.btnPush:SetEnabledState(RF.IsOfficer())
  end
  pasteFrame:GoHome()
  pasteFrame:Show()
  pasteFrame:Raise() -- over `/tk` when opened from there
  pasteFrame.edit:SetFocus()
end

--- Handle an inbound `PLAN_PUSH` or `PLAN_MORE` message (exposed for unit tests).
function LivePush.HandleInboundPlanPush(payload, sender)
  if type(payload) ~= "table" or not payload.encounterId then
    return false, "invalid_plan"
  end
  if RF.Comms and not RF.Comms.IsAuthorizedOfficerSender(sender) then
    return false, "unauthorized_sender"
  end
  -- What the leader picked stays: another officer's plan is only kept for later.
  -- Only what they picked: a boss they just pulled, an officer may change.
  local held = leaderSaid and RF.Now() - leaderSaid < LEADER_HOLDS and not isFromLeader(sender)
  local extra = holdsPick() or held or payload.extra == true
  payload.extra = nil
  local accepted, bossKeyOrErr = Reminders.PlanMerge.AcceptLivePush(payload)
  if accepted then
    local rt = Reminders.Engine and Reminders.Engine.GetRuntime()
    -- Several other bosses can come at once: only the one on screen is worth a line.
    if not extra or (rt and rt.encounterId
      and Reminders.PlanMerge.BossKey(rt.encounterId, rt.difficultyId) == bossKeyOrErr) then
      RF.Print(string.format(
        "Live plan update for %s from %s (rev %s — zero /reload).",
        tostring(bossKeyOrErr),
        tostring(sender or "officer"),
        tostring(payload.planRev or 0)
      ))
    end
    RF.FireCallback("PLAN_UPDATED", payload.encounterId, payload.difficultyId or 16, extra)
    return true, bossKeyOrErr
  end
  return false, bossKeyOrErr
end

--- The leader's boss (`PLAN_BOSS`): load it here too, with or without a plan. The note,
--- the `assign:` lines and the callouts of the pull timer are then for the next pull.
--- During a fight the Engine keeps the boss being fought.
function LivePush.HandleBoss(data, sender)
  local enc = type(data) == "table" and tonumber(data.e) or 0
  local diff = enc > 0 and tonumber(data.d)
  -- Our own word comes back to us, maybe after we picked another boss.
  if not diff or not RF.Comms.IsAuthorizedOfficerSender(sender) or RF.AddonKey(sender) == RF.GetPlayerKey() then
    return false
  end
  if isFromLeader(sender) then
    leaderSaid = RF.Now()
  end
  local rt = Reminders.Engine.GetRuntime()
  if rt.encounterId ~= enc or rt.difficultyId ~= diff then
    RF.FireCallback("PLAN_UPDATED", enc, diff)
  end
  return true
end

local function autoPushAllowed()
  if not RF.IsModuleEnabled("Reminders") or not RF.IsOfficer() then
    return false
  end
  if RF.Profile and not RF.Profile.Get("reminders.autoPushOnReadyCheck") then
    return false
  end
  if type(IsInInstance) == "function" then
    local inInst, instType = IsInInstance()
    if not inInst or instType ~= "raid" then
      return false
    end
  end
  return true
end

local function instanceDifficulty()
  if type(GetInstanceInfo) == "function" then
    local ok, _, _, diff = pcall(GetInstanceInfo)
    diff = ok and RF.RaidDifficulty(diff)
    if type(diff) == "number" and diff >= 14 and diff <= 17 then
      return diff
    end
  end
end

local function hasLines(plan)
  for _, key in ipairs({ "cds", "notes", "reminders", "staticLines", "assignments" }) do
    if type(plan[key]) == "table" and next(plan[key]) ~= nil then
      return true
    end
  end
  return false
end

local function onItsWay(bossKey, rev)
  local last = waiting[bossKey]
  return last and rev <= last.rev and RF.Comms and RF.Comms.IsWaiting(last.msg)
end

--- A plan no message can hold: the leader hears of it once.
local function tooLarge(boss, plan)
  local copy = pushCopy(plan)
  copy.extra = true
  if RF.Comms.EstimateBudget("PLAN_PUSH", copy) <= RF.Comms.MAX_INBOUND_CHUNKS then
    return false
  end
  if not toldBig[boss.key] then
    toldBig[boss.key] = true
    local window = Reminders.TimelineWindow
    RF.PrintError(string.format("The plan for %s is too large to send in game. Sync via Toolkit instead.",
      window and window.BossName(boss.encounterId) or boss.key))
  end
  return true
end

--- The plan of another boss that the raid should get now, or nil.
local function otherPlanToSend(boss)
  local plan = Reminders.PlanMerge.SelectActivePlan(boss.encounterId, boss.difficultyId)
  -- An emptied plan goes out only to take back what the raid was sent.
  if not plan or not (hasLines(plan) or sentPlans()[boss.key]) then
    return nil
  end
  -- Not last week's, and not next week's draft. A plan may not name its week.
  if plan.week then
    local data = RF.GetData()
    if plan.week ~= (Reminders.PlanMerge.CurrentRaidWeek() or (data and data.week)) then
      return nil
    end
  elseif Reminders.PlanMerge.IsOldPush(plan) then
    return nil
  end
  local rev = tonumber(plan.planRev) or 0
  if not isDue(boss.key, rev) or onItsWay(boss.key, rev) or tooLarge(boss, plan) then
    return nil
  end
  return plan
end

--- Send the next other boss's plan, once no plan of ours is still going out. One at
--- a time, so that each is judged as it is now.
function sendNext()
  if not RF.Comms then
    return
  end
  if RF.Comms.IsWaiting(lastMore) then
    return
  end
  for _, last in pairs(waiting) do
    if RF.Comms.IsWaiting(last.msg) then
      return
    end
  end
  if #others > 0 and not (autoPushAllowed() and isLeader()) then
    others = {}
  end
  while #others > 0 do
    local plan = otherPlanToSend(table.remove(others, 1))
    if plan and LivePush.PushPlan(plan, true, true, true) then
      return
    end
  end
end

--- Line up the other bosses of this week. Only the leader does, so two officers
--- never send them twice. Returns how many weren't lined up already.
local function queueOthers(difficultyId, loadedKey)
  local queued = {}
  for _, boss in ipairs(others) do
    queued[boss.key] = true
  end
  others = {}
  if not difficultyId or not isLeader() then
    return 0
  end
  local data = RF.GetData()
  local seen, added = {}, 0
  if loadedKey then
    seen[loadedKey] = true
  end
  for _, p in ipairs(data and data.plans or {}) do
    local enc = tonumber(p.encounterId)
    if enc and enc > 0 and tonumber(p.difficultyId) == difficultyId then
      local boss = { key = Reminders.PlanMerge.BossKey(enc, difficultyId), encounterId = enc, difficultyId = difficultyId }
      if not seen[boss.key] and otherPlanToSend(boss) then
        others[#others + 1] = boss
        added = added + (queued[boss.key] and 0 or 1)
      end
      seen[boss.key] = true
    end
  end
  return added
end

--- The loaded boss's plan: when it is new, or again for someone who missed it. 0.2.13 and
--- older missed what only went out as `PLAN_MORE`, and need it once the boss is picked.
local function pushLoaded(plan, bossKey)
  local rev, picked = tonumber(plan.planRev) or 0, pickedBoss() ~= nil
  -- From the leader it is `PLAN_BOSS` that changes everyone's boss.
  local extra = isLeader() or not picked
  if onItsWay(bossKey, rev) and not (picked and waiting[bossKey].more) then
    return false
  end
  local sent = sentPlans()[bossKey]
  if rev > (sent and sent.rev or 0) then
    local again = isLastWeeks(plan) and toldOld[bossKey] == rev
    toldOld[bossKey] = rev
    return (LivePush.PushPlan(plan, again, extra))
  end
  return (isDue(bossKey, rev) or picked and sent and sent.more) and (LivePush.PushPlan(plan, true, extra)) or false
end

--- Ready Check auto-push (C17): which boss the leader picked, the loaded boss's plan,
--- then the others.
function LivePush.OnReadyCheck()
  if not autoPushAllowed() then
    return false
  end
  local plan = Reminders.Engine and Reminders.Engine.GetActivePlan()
  if type(plan) ~= "table" or not plan.encounterId or tonumber(plan.encounterId) <= 0 then
    plan = nil
  end
  local instDiff = instanceDifficulty()
  local difficultyId = instDiff or (plan and (tonumber(plan.difficultyId) or 16))
  local bossKey = plan and Reminders.PlanMerge.BossKey(plan.encounterId, plan.difficultyId or 16)
  local sent = false
  tellBoss(instDiff)
  if plan and (tonumber(plan.difficultyId) or 16) == difficultyId then
    sent = pushLoaded(plan, bossKey)
  end
  local added = queueOthers(difficultyId, bossKey)
  if added > 0 then
    RF.Print(string.format("Sending the plans of %d more boss%s to the raid.", added, added == 1 and "" or "es"))
  end
  sendNext()
  return sent or added > 0
end

--- A ready check ends a test or simulation. End it before asking, so the push sees
--- the loaded boss and not the stand-in plan, and asks once whoever is called first.
function LivePush.OnReadyCheckStarted()
  if Reminders.Engine and Reminders.Engine.CancelTest then
    Reminders.Engine.CancelTest()
  end
  return LivePush.OnReadyCheck()
end

if RF.IsWoW then
  RF.RegisterCallback("CORE_READY", LivePush, function()
    Reminders.PlanMerge.MigratePastedNotes()
    Reminders.PlanMerge.DropOldPushes()
    -- Server copy of the personal layer (Data.lua) vs SavedVariables, newest bucket
    -- wins. Engine's own CORE_READY already loaded a boss (registered earlier), so
    -- reload it when a newer server bucket landed (not while the module is off).
    local ok, summary = pcall(Reminders.PlanMerge.ReconcilePersonal, RF.GetData())
    if ok and type(summary) == "table" and (summary.applied or 0) > 0
      and RF.IsModuleEnabled("Reminders") and Reminders.Engine and Reminders.Engine.Reload then
      Reminders.Engine.Reload()
    end
    if RF.Comms then
      for _, kind in ipairs({ "PLAN_PUSH", "PLAN_MORE" }) do
        RF.Comms.RegisterHandler(kind, LivePush, function(_, payload, sender)
          LivePush.HandleInboundPlanPush(payload, sender)
        end)
      end
      RF.Comms.RegisterHandler("PLAN_BOSS", LivePush, function(_, data, sender)
        LivePush.HandleBoss(data, sender)
      end)
    end
  end)

  RF.RegisterCallback("ENCOUNTER_ENDED", LivePush, function(_, info)
    killed = info.success and Reminders.PlanMerge.BossKey(info.encounterId, info.difficultyId) or nil
  end)

  RF.RegisterCallback("READY_CHECK_STARTED", LivePush, function()
    LivePush.OnReadyCheckStarted()
  end)

  RF.RegisterCallback("PUSH_LIVE_PLAN", LivePush, function()
    LivePush.PushActive(false)
  end)

  RF.RegisterCallback("CLEAR_LIVE_PUSH", LivePush, function(_, bossKey)
    LivePush.ClearLivePush(bossKey)
  end)

  RF.RegisterCallback("CLEAR_PASTED_NOTES", LivePush, function()
    LivePush.ClearPastedNotes()
  end)

  RF.RegisterCallback("OPEN_PASTE_DIALOG", LivePush, function()
    openPasteModal()
  end)
end

return LivePush
