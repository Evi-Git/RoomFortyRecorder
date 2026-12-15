-- [RoomForty_Reminders] Officer Live Push (zero /reload) & `/rf paste` Modal
-- (Wave 6.1a — Midnight 12.1.7).
--
-- Features (Wave 6 Contract Invariants 2 & 3):
--   * Officers push active boss plans over `RF40` (`PLAN_PUSH`) manually via
--     `/rf push` or automatically on Ready Check when their `planRev` is newer.
--   * Strictly lockdown-gated through `RoomForty.Comms`.
--   * Receivers accept ONLY when `incoming.planRev > current.planRev` and
--     immediately recompile active reminders & Static Raid Note without `/reload`.
--   * `/rf paste` escape hatch parses NSRT / Viserio / Toolkit notes locally
--     or broadcasts them to the raid with a live packet-budget preview.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local LivePush = {}
Reminders.LivePush = LivePush

local lastPushedRev = {}
local pasteFrame = nil

local function stampInGameRev()
  return (RF.ServerTime() * 1000) * 1000 + 1
end

--- Broadcast the active boss plan over `RF40` (`PLAN_PUSH`).
function LivePush.PushPlan(plan, silent)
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
  local chunks, sent, bytes, err = RF.Comms.Send("PLAN_PUSH", plan)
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
  lastPushedRev[bossKey] = tonumber(plan.planRev) or 0
  if not silent then
    RF.Print(string.format(
      "Pushed plan %s (rev %s) — %d packet(s), %d bytes%s.",
      bossKey,
      tostring(plan.planRev or 0),
      chunks,
      bytes,
      sent < chunks and " (queued until combat ends)" or ""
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
  return LivePush.PushPlan(plan, silent)
end

--- Clear live-push cache for one bossKey or all bosses (`/rf push clear [bossKey]`; C5).
function LivePush.ClearLivePush(bossKey)
  local cleared = Reminders.PlanMerge.ClearLivePush(bossKey)
  if type(bossKey) == "string" and bossKey ~= "" then
    lastPushedRev[bossKey] = nil
    RF.Print(string.format("Cleared %d live-push override(s) for %s.", cleared, bossKey))
  else
    lastPushedRev = {}
    RF.Print(string.format("Cleared %d live-push override(s). Restored synced guild plans.", cleared))
  end
  if Reminders.Engine then
    local rt = Reminders.Engine.GetRuntime()
    if rt and rt.encounterId then
      Reminders.Engine.LoadBoss(rt.encounterId, rt.difficultyId)
    else
      Reminders.Engine.LoadDefaultPreview()
    end
  end
  return cleared
end

--- Apply a pasted NSRT note string locally (and optionally push to raid).
function LivePush.ApplyPastedNote(text, pushToRaid)
  local blocks = Reminders.NoteParser.Parse(text)
  if #blocks == 0 then
    RF.PrintError("Could not parse any reminders or note lines from pasted text.")
    return 0
  end
  local db = RF.Profile.GetDB()
  db.pastedNotes = db.pastedNotes or {}
  local rev = stampInGameRev()
  local totalReminders = 0
  local canPush = (pushToRaid == true) and RF.IsOfficer()
  local pushedCount = 0
  for i = 1, #blocks do
    local blk = blocks[i]
    blk.planRev = rev + i
    local bossKey = Reminders.PlanMerge.BossKey(blk.encounterId, blk.difficultyId)
    db.pastedNotes[bossKey] = blk
    totalReminders = totalReminders + #blk.reminders
    if canPush and (tonumber(blk.encounterId) or 0) > 0 then
      if Reminders.PlanMerge.AcceptLivePush(blk, db) then
        if LivePush.PushPlan(blk, true) then
          pushedCount = pushedCount + 1
        end
      end
    end
    RF.FireCallback("PLAN_UPDATED", blk.encounterId, blk.difficultyId)
  end
  local suffix
  if pushedCount > 0 then
    suffix = string.format(" and pushed %d block(s) to raid", pushedCount)
  elseif pushToRaid and not RF.IsOfficer() then
    suffix = " locally (Raid Leader/Assist required to push to raid)"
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
  local pasteCount = 0
  if type(db.pastedNotes) == "table" then
    for _ in pairs(db.pastedNotes) do pasteCount = pasteCount + 1 end
  end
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

    local budgetText = f.body:CreateFontString(nil, "OVERLAY")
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
      tooltip = "Applies this note only on your client without broadcasting to the raid.",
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
  pasteFrame:Show()
  pasteFrame.edit:SetFocus()
end

--- Handle an inbound `PLAN_PUSH` message (exposed for unit tests).
function LivePush.HandleInboundPlanPush(payload, sender)
  if type(payload) ~= "table" or not payload.encounterId then
    return false, "invalid_plan"
  end
  if RF.Comms and not RF.Comms.IsAuthorizedOfficerSender(sender) then
    return false, "unauthorized_sender"
  end
  local accepted, bossKeyOrErr = Reminders.PlanMerge.AcceptLivePush(payload)
  if accepted then
    RF.Print(string.format(
      "Live plan update for %s from %s (rev %s — zero /reload).",
      tostring(bossKeyOrErr),
      tostring(sender or "officer"),
      tostring(payload.planRev or 0)
    ))
    RF.FireCallback("PLAN_UPDATED", payload.encounterId, payload.difficultyId or 16)
    return true, bossKeyOrErr
  end
  return false, bossKeyOrErr
end

--- Check whether Ready Check auto-push should fire for the active boss plan (C17).
function LivePush.OnReadyCheck()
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
  local plan = Reminders.Engine and Reminders.Engine.GetActivePlan()
  if type(plan) ~= "table" or not plan.encounterId or tonumber(plan.encounterId) <= 0 then
    return false
  end
  if type(GetInstanceInfo) == "function" then
    local ok, _, _, instDiff = pcall(GetInstanceInfo)
    if ok and type(instDiff) == "number" and instDiff >= 14 and instDiff <= 17 then
      if (tonumber(plan.difficultyId) or 16) ~= instDiff then
        return false
      end
    end
  end
  local bossKey = Reminders.PlanMerge.BossKey(plan.encounterId, plan.difficultyId or 16)
  local rev = tonumber(plan.planRev) or 0
  if rev > (lastPushedRev[bossKey] or 0) then
    return LivePush.PushPlan(plan, false)
  end
  return false
end

if RF.IsWoW then
  RF.RegisterCallback("CORE_READY", LivePush, function()
    if RF.Comms then
      RF.Comms.RegisterHandler("PLAN_PUSH", LivePush, function(_, payload, sender)
        LivePush.HandleInboundPlanPush(payload, sender)
      end)
    end
  end)

  RF.RegisterCallback("READY_CHECK_STARTED", LivePush, function()
    LivePush.OnReadyCheck()
  end)

  RF.RegisterCallback("PUSH_LIVE_PLAN", LivePush, function()
    LivePush.PushActive(false)
  end)

  RF.RegisterCallback("CLEAR_LIVE_PUSH", LivePush, function(_, bossKey)
    LivePush.ClearLivePush(bossKey)
  end)

  RF.RegisterCallback("OPEN_PASTE_DIALOG", LivePush, function()
    openPasteModal()
  end)
end

return LivePush
