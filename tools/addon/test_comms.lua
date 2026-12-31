-- Comms: chunking, decoding, sender checks and lockdown.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, Reminders = t.RF, t.Reminders

-- ---- 3. Comms chunking, precision, C4 decode guards, C5 auth & C14 limits --

test("Comms splits large payloads <=255 bytes, preserves %.17g planRev precision, and reassembles out-of-order", function()
  RF.Comms.ResetForTests()
  local bigTable = { encounterId = 3420, difficultyId = 16, planRev = 1765680000123, notes = {} }
  for i = 1, 25 do
    bigTable.notes["n" .. i] = { t = i * 10, who = "all", text = "Mechanic callout #" .. i .. " stack on star" }
  end
  local encoded = RF.Comms.EncodePayload(bigTable)
  local chunks = RF.Comms.SplitChunks("PLAN_PUSH", encoded, "42")
  assertTrue(#chunks > 2, "expected multi-chunk split, got " .. tostring(#chunks))
  for i = 1, #chunks do
    assertTrue(#chunks[i] <= 255, "chunk exceeds 255 bytes: " .. tostring(#chunks[i]))
  end

  local receivedPayload = nil
  local receivedSender = nil
  RF.Comms.RegisterHandler("PLAN_PUSH", "testOwner", function(_, payload, sender)
    receivedPayload = payload
    receivedSender = sender
  end)

  for i = #chunks, 1, -1 do
    RF.Comms.ReceiveRaw("RF40", chunks[i], "RAID", "Officer-Area52")
  end
  assertTrue(receivedPayload ~= nil, "reassembled payload should arrive")
  assertEqual(receivedPayload.encounterId, 3420)
  assertEqual(receivedPayload.planRev, 1765680000123)
  assertEqual(receivedPayload.notes["n25"].text, "Mechanic callout #25 stack on star")
  assertEqual(receivedSender, "Officer-Area52")
end)

test("C4: Malformed inbound payloads never throw Lua errors and never invoke handlers", function()
  RF.Comms.ResetForTests()
  local called = 0
  RF.Comms.RegisterHandler("PLAN_PUSH", "testC4", function()
    called = called + 1
  end)
  local badInputs = { "P:S", "P:T{S", "P:SX", "P:D", "P:B9", "P:S99:short", "C:notbase64", "X:garbage" }
  for i = 1, #badInputs do
    local wire = "RF1|m" .. i .. "|1/1|PLAN_PUSH|" .. badInputs[i]
    local ok, res = pcall(RF.Comms.ReceiveRaw, "RF40", wire, "RAID", "BadActor-Area52")
    assertTrue(ok, "ReceiveRaw threw on " .. badInputs[i])
    assertFalse(res, "malformed payload must return false: " .. badInputs[i])
  end
  assertEqual(called, 0)
end)

test("C14: Comms.Send refuses >64 chunks and SplitChunks respects 255-byte wire cap at >=100 chunks", function()
  RF.Comms.ResetForTests()
  local huge = string.rep("A", 26000)
  local chunks = RF.Comms.SplitChunks("PLAN_PUSH", "P:S26000:" .. huge, "99")
  assertTrue(#chunks >= 100, "expected >=100 chunks")
  for i = 1, #chunks do
    assertTrue(#chunks[i] <= 255, "chunk " .. i .. " exceeded 255 bytes: " .. tostring(#chunks[i]))
  end
  local count, sent, _, err = RF.Comms.Send("PLAN_PUSH", { blob = huge }, "RAID")
  assertEqual(count, 0)
  assertEqual(sent, 0)
  assertEqual(err, "payload_too_large")
end)

test("C5: Sender authorization, planRev ceiling, payload validation, and /tk push clear", function()
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  RF.Comms.ResetForTests()

  _G.IsInGroup = function() return true end
  _G.IsInRaid = function() return true end
  _G.GetNumGroupMembers = function() return 2 end
  _G.GetNormalizedRealmName = function() return "Area52" end
  _G.UnitName = function(u)
    if u == "player" or u == "raid1" then return "Raider", "Area52" end
    if u == "raid2" then return "Officer", "Area52" end
    return nil
  end
  _G.UnitIsGroupLeader = function(u) return u == "raid2" end
  _G.UnitIsGroupAssistant = function() return false end

  assertFalse(RF.Comms.IsAuthorizedOfficerSender("Raider-Area52"))
  assertTrue(RF.Comms.IsAuthorizedOfficerSender("Officer-Area52"))

  local nowRev = RF.ServerTime() * 1000000
  -- Unauthorized non-officer push rejected
  local okUnauth, errUnauth = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = nowRev, reminders = {} },
    "Raider-Area52"
  )
  assertFalse(okUnauth)
  assertEqual(errUnauth, "unauthorized_sender")

  -- Spoofed far-future planRev (9e15) rejected even from officer
  local okFuture, errFuture = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = 9e15, reminders = {} },
    "Officer-Area52"
  )
  assertFalse(okFuture)
  assertEqual(errFuture, "rev_too_far_ahead")

  -- Malformed reminders={5} rejected before saving
  local okBad, errBad = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = nowRev, reminders = { 5 } },
    "Officer-Area52"
  )
  assertFalse(okBad)
  assertEqual(errBad, "invalid_reminder_entry")

  -- Valid officer push accepted, then cleared by ClearLivePush (/tk push clear)
  local okGood, bossKey = Reminders.LivePush.HandleInboundPlanPush(
    { encounterId = 3420, difficultyId = 16, planRev = nowRev, reminders = {} },
    "Officer-Area52"
  )
  assertTrue(okGood)
  assertEqual(bossKey, "3420-16")
  assertEqual(Reminders.LivePush.ClearLivePush("3420-16"), 1)
  assertEqual(_G.RoomFortyDB.livePush["3420-16"], nil)

  _G.IsInGroup = nil
  _G.IsInRaid = nil
  _G.GetNumGroupMembers = nil
  _G.GetNormalizedRealmName = nil
  _G.UnitName = nil
  _G.UnitIsGroupLeader = nil
  _G.UnitIsGroupAssistant = nil
end)

test("Comms queues during combat/encounter lockdown (types 0/1/5) and ignores type 4 (Instance)", function()
  RF.Comms.ResetForTests()
  local sentWires = {}
  local locked = false
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return locked end,
    SendAddonMessage = function(prefix, msg)
      sentWires[#sentWires + 1] = msg
      return 0
    end,
  }

  RF.Comms.OnRestrictionChanged(4, 1)
  assertFalse(RF.Comms.IsLockedDown(), "type 4 Instance must never lock outbound comms")
  RF.Comms.Send("VER_REQ", { ver = "0.1.0" }, "RAID")
  assertEqual(#sentWires, 1)

  RF.Comms.OnRestrictionChanged(1, 1)
  assertTrue(RF.Comms.IsLockedDown(), "type 1 Encounter must lock comms")
  RF.Comms.Send("PLAN_PUSH", { encounterId = 3420, planRev = 999 }, "RAID")
  assertEqual(#sentWires, 1, "should remain queued during encounter")
  assertTrue(RF.Comms.GetQueueLength() >= 1)

  RF.Comms.OnRestrictionChanged(1, 0)
  assertFalse(RF.Comms.IsLockedDown())
  assertEqual(RF.Comms.GetQueueLength(), 0)
  assertTrue(#sentWires >= 2, "queued messages must flush once encounter clears")

  _G.C_ChatInfo = nil
end)

test("Comms: combat alone (trash) doesn't hold messages back, unless the game refuses or doesn't say", function()
  local realTimer = _G.C_Timer
  local timers = {}
  _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
  local function run()
    local due = timers
    timers = {}
    for _, fn in ipairs(due) do fn() end
  end
  RF.Comms.ResetForTests()
  local sent, result = 0, 0
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function() sent = sent + 1; return result end,
  }
  local ok, err = pcall(function()
    RF.Comms.OnRestrictionChanged(0, 1)
    assertFalse(RF.Comms.IsLockedDown())
    RF.Comms.Send("L_ANS", { a = 1 }, "RAID")
    assertEqual(sent, 1)
    RF.Comms.OnRestrictionChanged(5, 1)
    assertTrue(RF.Comms.IsLockedDown(), "a pull does, whatever else is said")
    RF.Comms.OnRestrictionChanged(5, 0)

    -- Refused all the same: kept however long the fight takes, not dropped after five tries.
    result = 11
    RF.Comms.Send("L_ANS", { a = 2 }, "RAID")
    for _ = 1, 12 do run() end
    assertEqual(RF.Comms.GetQueueLength(), 1)
    result = 0
    run()
    assertEqual(RF.Comms.GetQueueLength(), 0)

    -- A game that doesn't say: better late than lost.
    _G.C_ChatInfo.InChatMessagingLockdown = function() error("changed") end
    assertTrue(RF.Comms.IsLockedDown())
    _G.C_ChatInfo.InChatMessagingLockdown = nil
    assertTrue(RF.Comms.IsLockedDown())
    RF.Comms.OnRestrictionChanged(0, 0)
    assertFalse(RF.Comms.IsLockedDown())
  end)
  _G.C_ChatInfo, _G.C_Timer = nil, realTimer
  RF.Comms.ResetForTests()
  if not ok then error(err, 0) end
end)

test("Comms retries on SendAddonMessageResult AddonMessageThrottle (3) and Lockdown (11)", function()
  RF.Comms.ResetForTests()
  local attempts = 0
  _G.C_ChatInfo = {
    InChatMessagingLockdown = function() return false end,
    SendAddonMessage = function()
      attempts = attempts + 1
      if attempts == 1 then return 3 end
      return 0
    end,
  }
  RF.Comms.Send("PING", { ok = true }, "RAID")
  assertEqual(RF.Comms.GetQueueLength(), 1, "throttled frame must stay queued")
  local flushed = RF.Comms.FlushQueue()
  assertEqual(flushed, 1)
  assertEqual(RF.Comms.GetQueueLength(), 0)
  _G.C_ChatInfo = nil
end)
