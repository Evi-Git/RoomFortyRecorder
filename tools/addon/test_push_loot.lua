-- A ready check's plans and everything else sharing the one queue (A6-F7): the
-- real loot outbox, a QoL drop and receivers that forget half messages.
local t = ...
local assertEqual, assertTrue, test = t.assertEqual, t.assertTrue, t.test
local W = assert(loadfile("tools/addon/loot_world.lua"))()

local FILES = {
  "RoomForty/EncounterBus.lua", "RoomForty_Reminders/TagMatcher.lua", "RoomForty_Reminders/NoteParser.lua",
  "RoomForty_Reminders/PlanMerge.lua", "RoomForty_Reminders/TimelineModel.lua", "RoomForty_Reminders/Engine.lua",
  "RoomForty_Reminders/Display.lua", "RoomForty_Reminders/LivePush.lua",
}

--- A raid with eight plans at its leader, the game's throttle on the leader's sends,
--- and what the raider heard: `{ kind, at, data }`.
local function raid()
  local w, lead, _, raider = W.raid(function(env)
    env.IsInInstance = function() return true, "raid" end
    env.GetInstanceInfo = function() return "Raid", "raid", 16 end
    env.GetRaidRosterInfo = function(i) return env.UnitName("raid" .. i), 0, 1, 80, "Mage", "MAGE", nil, true end
  end, FILES)
  local Rem = lead.RF.GetModule("Reminders")
  local plans = {}
  for i = 1, 8 do
    local cds = {}
    for k = 1, 40 do cds["c" .. k] = { row = "r1", spellId = 1000 + k, t = k * 5, timer = "pull", note = "Line " .. k } end
    plans[i] = {
      encounterId = 3428 + i, difficultyId = 16, week = Rem.PlanMerge.CurrentRaidWeek(w.time),
      planRev = (w.time - 1000) * 1000000 + i, cds = cds, notes = {},
      rows = { r1 = { name = "Raider", realm = W.REALM, key = "raider-testrealm", class = "PALADIN" } },
    }
  end
  lead.env.RoomForty_Data.plans = plans
  local left, last, send = 10, w.clock, lead.env.C_ChatInfo.SendAddonMessage
  lead.env.C_ChatInfo.SendAddonMessage = function(prefix, wire)
    left, last = math.min(10, left + w.clock - last), w.clock
    if left < 1 then return 3 end
    left = left - 1
    return send(prefix, wire)
  end
  local heard = {}
  for _, kind in ipairs({ "PLAN_PUSH", "PLAN_MORE", "L_OPEN", "L_ROLL", "QOL_DROP", "L_STATE" }) do
    raider.RF.Comms.RegisterHandler(kind, "test", function(_, data)
      heard[#heard + 1] = { kind = kind, at = w.clock, data = data }
    end)
  end
  local function run(seconds)
    for _ = 1, seconds * 10 do
      w.clock = w.clock + 0.1
      for _, c in ipairs(w.clients) do
        local due, later = {}, {}
        for _, timer in ipairs(c.timers) do
          if timer.at <= w.clock + 1e-6 then due[#due + 1] = timer else later[#later + 1] = timer end
        end
        c.timers = later
        for _, timer in ipairs(due) do timer.fn() end
      end
      W.deliver(w)
    end
  end
  local function plansHeard()
    local ids = {}
    for _, h in ipairs(heard) do
      if h.kind == "PLAN_PUSH" or h.kind == "PLAN_MORE" then ids[#ids + 1] = h.data.encounterId end
    end
    return table.concat(ids, " ")
  end
  local function after(kind, from)
    for _, h in ipairs(heard) do
      if h.kind == kind and h.at >= from then return h.at - from end
    end
    return math.huge
  end
  Rem.Engine.LoadBoss(3429, 16)
  return w, lead, Rem, run, plansHeard, after
end

local EIGHT = "3429 3430 3431 3432 3433 3434 3435 3436"

test("A6-F7: eight plans in the queue hold up neither loot nor a drop notice", function()
  local w, lead, Rem, run, plansHeard, after = raid()
  Rem.LivePush.OnReadyCheck()
  run(15)
  lead.RF.Comms.SetInEncounter(true)
  run(180)
  lead.RF.Comms.SetInEncounter(false)
  local kill = w.clock
  run(3)
  lead.Loot.PostRoll(W.RING, 1)
  lead.Loot.Open({ b = 3429, d = 16, items = { { l = W.RING }, { l = W.TOKEN } } })
  run(10)
  assertTrue(after("L_ROLL", kill) < 10, "roll after " .. after("L_ROLL", kill))
  assertTrue(after("L_OPEN", kill) < 10, "loot window after " .. after("L_OPEN", kill))
  local drop = w.clock
  lead.RF.Comms.Send("QOL_DROP", { k = "feast", s = 1 })
  run(3)
  assertTrue(after("QOL_DROP", drop) <= 2, "drop notice after " .. after("QOL_DROP", drop))
  run(200)
  assertEqual(plansHeard(), EIGHT)
  assertEqual(lead.RF.Comms.GetQueueLength(), 0)
end)

test("plans still to send leave loot the messages the game takes at once", function()
  local _, lead, Rem, run, plansHeard = raid()
  local Comms = lead.RF.Comms
  Rem.LivePush.OnReadyCheck()
  run(30)
  Comms.SetInEncounter(true)
  run(60)
  Comms.SetInEncounter(false)
  run(5) -- the plans go on
  for i = 1, 8 do Comms.Send("L_STATE", { n = i }) end
  assertEqual(Comms.GetQueueLength(), 0, "all eight are out")
  run(300)
  assertEqual(plansHeard(), EIGHT)
end)

test("A6-F7: a plan held up past the receivers' memory starts over", function()
  local _, lead, Rem, run, plansHeard = raid()
  Rem.LivePush.OnReadyCheck()
  run(17) -- the second boss is half out
  -- Forty seconds of other messages, one a second.
  for i = 1, 40 do lead.RF.Comms.Send("L_STATE", { n = i }) end
  run(300)
  assertEqual(plansHeard(), EIGHT)
end)

test("A6-F7: a full queue never drops or is filled by a waiting plan", function()
  local _, lead, _, run = raid()
  local Comms = lead.RF.Comms
  local sent = false
  local packets = Comms.Send("PLAN_PUSH", { blob = string.rep("x", 6000) }, nil, nil, function() sent = true end, true)
  assertTrue(packets > 20)
  for i = 1, Comms.MAX_OUTBOUND_QUEUE + 20 do Comms.Send("L_STATE", { n = i }) end -- some go out at once
  assertEqual(Comms.GetQueueLength(), Comms.MAX_OUTBOUND_QUEUE)
  run(200)
  assertTrue(sent, "every packet of the plan went out")
end)

test("A6-F7: an older plan that ends after a newer one says nothing about who has the newer", function()
  local _, lead, Rem, run = raid()
  Rem.LivePush.OnReadyCheck()
  run(17) -- the second boss is half out
  local there = lead.env.GetRaidRosterInfo
  lead.env.GetRaidRosterInfo = function(i)
    if i > 1 then return lead.env.UnitName("raid" .. i), 0, 1, 80, "Mage", "MAGE", nil, false end
    return there(i)
  end
  local plan = lead.env.RoomForty_Data.plans[2]
  plan.planRev = plan.planRev + 1000
  assertTrue(Rem.LivePush.PushPlan(plan, true))
  run(120)
  local sent = lead.RF.Profile.GetDB().sentPlans.bosses["3430-16"]
  assertEqual(sent.rev, plan.planRev)
  local names = 0
  for _ in pairs(sent.who) do names = names + 1 end
  assertEqual(names, 1)
end)

test("a pull that cuts a plan and the message over it starts both again", function()
  local _, lead, _, run = raid()
  local Comms = lead.RF.Comms
  local heard = {}
  Comms.Send("PLAN_PUSH", { blob = string.rep("x", 6000) }, nil, nil, nil, true)
  run(12)
  Comms.Send("L_STATE", { blob = string.rep("y", 6000) })
  run(5)
  local wire = lead.env.C_ChatInfo.SendAddonMessage
  Comms.SetInEncounter(true)
  run(2)
  lead.env.C_ChatInfo.SendAddonMessage = function(prefix, msg)
    local id, index = string.match(msg, "^RF1|([^|]+)|(%d+)/")
    if id and not heard[id] then heard[id] = tonumber(index) end
    return wire(prefix, msg)
  end
  Comms.SetInEncounter(false)
  run(120)
  local n = 0
  for _, first in pairs(heard) do n = n + 1; assertEqual(first, 1) end
  assertEqual(n, 2)
end)

test("Combat N7: messages that wait out a pull set no timers until it is over", function()
  local w, lead, _, run, _, after = raid()
  local Comms, timers, locked = lead.RF.Comms, 0, true
  local real = lead.env.C_Timer.After
  lead.env.C_Timer.After = function(...) timers = timers + 1; return real(...) end
  lead.env.C_ChatInfo.InChatMessagingLockdown = function() return locked end
  run(2)
  Comms.SetInEncounter(true)
  Comms.Send("L_STATE", { n = 1 })
  run(2)
  timers = 0
  run(60)
  assertEqual(timers, 0)
  assertTrue(Comms.GetQueueLength() > 0)
  -- The pull is over, but the game says no for a moment longer.
  local over = w.clock
  Comms.SetInEncounter(false)
  run(3)
  assertTrue(Comms.GetQueueLength() > 0)
  locked = false
  run(2)
  assertEqual(Comms.GetQueueLength(), 0)
  assertTrue(after("L_STATE", over) < 6, "sent after " .. after("L_STATE", over))
end)

test("a message refused halfway on trash starts over before the others forget it (#356 A1)", function()
  local w, lead, _, run, _, after = raid()
  local other = w.clients[2]
  local Comms, refused = lead.RF.Comms, false
  lead.env.C_ChatInfo.InChatMessagingLockdown = function() return false end
  local send = lead.env.C_ChatInfo.SendAddonMessage
  lead.env.C_ChatInfo.SendAddonMessage = function(...) return refused and 11 or send(...) end
  Comms.OnRestrictionChanged(0, 1) -- combat
  Comms.Send("L_STATE", { blob = string.rep("x", 6000) })
  run(3)
  refused = true
  run(35)
  other.RF.Comms.Send("VER_REQ", { n = 1 }) -- whoever hears this clears out old halves
  run(1)
  refused = false
  local free = w.clock
  run(60)
  assertEqual(Comms.GetQueueLength(), 0)
  assertTrue(after("L_STATE", free) < math.huge, "heard whole")
end)
