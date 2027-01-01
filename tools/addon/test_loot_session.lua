-- Loot sessions (RoomForty_Loot).
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local lootWorld = t.world

-- ---- 6.2a: loot sessions (RoomForty_Loot) ----------------------------------
-- Each simulated raider is its own copy of the addon in its own global table,
-- joined by a fake raid channel, so the real Comms framing and checks run.

;(function()
  local W = lootWorld
  local key, guildData, newWorld, member, client = W.key, W.guildData, W.newWorld, W.member, W.client
  local hear, deliver, advance, dump = W.hear, W.deliver, W.advance, W.dump
  local raid, openBoss, sendRaw = W.raid, W.openBoss, W.sendRaw
  local RING, TOKEN = W.RING, W.TOKEN

  test("6.2a loot: on by default since 0.2.12, and nobody's own On stays behind as a change", function()
    local w = newWorld()
    local fresh = client(w, "Raider", {}, true)
    assertTrue(fresh.Loot.IsEnabled())
    -- Turned on by hand while it was off by default.
    local function saved(on, guild)
      return { profiles = { Default = { overrides = { ["modules.Loot.enabled"] = on }, guildSnapshot = { ["modules.Loot.enabled"] = guild } } }, activeProfile = "Default" }
    end
    local early = client(w, "Officer", saved(true, false), true)
    assertTrue(early.Loot.IsEnabled())
    assertEqual(early.RF.Profile.GetProvenance("modules.Loot.enabled"), "guild")
    -- Turned off since: that stays, also after the next login.
    early.RF.SetModuleEnabled("Loot", false)
    local again = client(w, "Officer", early.env.RoomFortyDB, true)
    assertFalse(again.Loot.IsEnabled())
    assertEqual(again.RF.Profile.GetProvenance("modules.Loot.enabled"), "override")
    -- Only once: with the guild's default off, an On of your own stays (#375 A4).
    again.env.RoomForty_Data.guildDefaults = { ["modules.Loot.enabled"] = false }
    again.RF.SetModuleEnabled("Loot", true)
    again.RF.Profile.Init()
    assertTrue(again.Loot.IsEnabled())
    assertEqual(again.RF.Profile.GetProvenance("modules.Loot.enabled"), "override")
  end)

  test("6.2a loot: only a raid of ours is asked for, or told, what was missed (#375 A2)", function()
    local w, old, _, raider = raid()
    openBoss(w, old)
    advance(w, 60)
    local function count(kind)
      local n = 0
      for _, m in ipairs(w.log) do
        if string.find(m.wire, "|" .. kind .. "|", 1, true) then n = n + 1 end
      end
      return n
    end
    local function rejoin()
      w.log = {}
      local group = w.group
      w.group = { "Oldlead", "Newlead", "Officer" }
      raider.Loot.OnRosterUpdate()
      w.group = group
      raider.Loot.OnRosterUpdate()
      advance(w, 20)
    end
    rejoin()
    assertEqual(count("L_SYNC"), 1)
    assertTrue(count("L_STATE") > 0)
    -- A dungeon group, then LFR: quiet, and a party that becomes a raid asks after all.
    local isRaid = raider.env.IsInRaid
    raider.env.IsInRaid = function() return false end
    rejoin()
    assertEqual(count("L_SYNC"), 0)
    raider.env.IsInRaid = isRaid
    raider.Loot.OnRosterUpdate()
    advance(w, 1)
    assertEqual(count("L_SYNC"), 1)
    raider.env.LE_PARTY_CATEGORY_INSTANCE = 2
    rejoin()
    assertEqual(count("L_SYNC"), 0)
    raider.env.LE_PARTY_CATEGORY_INSTANCE = nil
    -- A raid that isn't ours yet: somebody may ask, the council doesn't answer. Once
    -- it is, they ask again (#375 C4).
    advance(w, 60)
    w.strangers = { Newlead = true, Raider = true, Officer = true }
    rejoin()
    assertEqual(count("L_SYNC"), 1)
    assertEqual(count("L_STATE"), 0)
    raider.Loot.OnRosterUpdate()
    advance(w, 5)
    assertEqual(count("L_SYNC"), 1, "still not ours: not asked again")
    w.strangers = {}
    raider.Loot.OnRosterUpdate()
    raider.Loot.OnRosterUpdate()
    advance(w, 20)
    assertEqual(count("L_SYNC"), 2)
    assertTrue(count("L_STATE") > 0)
    -- A council member never answers in a party or LFR, however much guild is in it.
    advance(w, 60)
    w.log = {}
    for _, c in ipairs(w.clients) do c.env.LE_PARTY_CATEGORY_INSTANCE = 2 end
    raider.RF.Comms.Send("L_SYNC", {})
    advance(w, 20)
    assertEqual(count("L_STATE"), 0)
  end)

  test("6.2a loot: while off, no handlers and nothing sent until switched on", function()
    local w = newWorld()
    local lead = client(w, "Oldlead")
    local off = client(w, "Officer", nil, true)
    assertFalse(off.RF.IsModuleEnabled("Loot"), "Loot is off")
    local sid = openBoss(w, lead)
    assertEqual(off.Loot.Get(sid), nil, "a switched-off client stores nothing")
    off.Loot.OnRosterUpdate()
    assertEqual(off.Loot.Open({ b = 1, d = 15, items = { { l = RING } } }), nil)
    assertFalse(off.Loot.Answer(sid, 1, "pass"))
    assertEqual(#w.bus, 0, "a switched-off client sends nothing, not even L_SYNC")

    off.Loot.Command("on")
    assertTrue(off.RF.IsModuleEnabled("Loot"))
    deliver(w)
    advance(w, 15)
    assertTrue(off.Loot.Get(sid) ~= nil, "switching on catches up")
    off.Loot.Command("off")
    local second = openBoss(w, lead)
    assertEqual(off.Loot.Get(second), nil, "handlers are gone again")
  end)

  test("6.2a loot: buttons by item, and a built-in copy with a reason for an old server", function()
    local c = client(newWorld(), "Raider")
    local Setup = c.Loot.Setup
    local function ids(list)
      local out = {}
      for i, a in ipairs(list) do out[i] = a.id end
      return table.concat(out, " ")
    end
    local gear, token = "absolute-bis major-upgrade minor-upgrade os-m tmog pass", "1p 2p 4p catalyze os-m tmog pass"
    assertEqual(ids(Setup.Answers(Setup.IsToken(900001))), gear)
    assertEqual(ids(Setup.Answers(Setup.IsToken(900002))), token)
    assertEqual(Setup.Reason(), nil)
    assertTrue(Setup.IsCouncil(key("Officer")))
    assertFalse(Setup.AmCouncil())
    local served = dump(Setup.All())
    c.env.RoomForty_Data.loot.setup = nil
    assertEqual(Setup.Reason(), "The guild server needs an update")
    assertEqual(dump(Setup.All()), served, "the built-in buttons are the contract's")
    assertFalse(Setup.IsCouncil(key("Officer")))
    assertEqual(c.Loot.LootLeader(), nil)
  end)

  test("6.2a loot: every client picks the same leader: group leader, else lowest key with assist", function()
    local w, a, b, r, o = raid()
    local function all(want, why)
      for _, c in ipairs({ a, b, r, o }) do
        local got, reason = c.Loot.LootLeader()
        assertEqual(got, want, c.name)
        assertEqual(reason, why)
      end
    end
    all(key("Oldlead"), "group leader")
    w.leader = "Raider" -- not on the council
    w.assist = { Newlead = true, Officer = true }
    all(key("Newlead"), "first council member with assist")
    w.offline.Newlead = true
    all(key("Officer"), "first council member with assist")
    w.assist = {}
    local got, reason = r.Loot.LootLeader()
    assertEqual(got, nil)
    assertEqual(reason, "Nobody on the loot council has lead or assist")
  end)

  test("6.2a loot: a hand-over wins until handed back, demoted or gone; only the leader may send it", function()
    local w, a, b, r, o = raid()
    assertFalse(b.Loot.HandOver(key("Officer")), "not the leader")
    assertFalse(a.Loot.HandOver(key("Raider")), "not on the council")
    sendRaw(w, b, "L_LEAD", { c = key("Officer"), q = w.time * 1000 }, r)
    assertEqual(r.Loot.LootLeader(), key("Oldlead"), "an assist who isn't the loot leader is not heeded")

    local function handTo(from, to)
      assertTrue(from.Loot.HandOver(to and key(to) or nil))
      deliver(w)
    end
    handTo(a, "Officer")
    for _, c in ipairs({ a, b, r, o }) do assertEqual(c.Loot.LootLeader(), key("Officer"), c.name) end
    handTo(o, nil)
    assertEqual(r.Loot.LootLeader(), key("Oldlead"), "handed back")

    for _, lose in ipairs({ "demoted", "left" }) do
      handTo(a, "Officer")
      if lose == "demoted" then w.assist.Officer = nil else w.group = { "Oldlead", "Newlead", "Raider" } end
      for _, c in ipairs({ a, b, r }) do c.Loot.OnRosterUpdate() end
      assertEqual(r.Loot.LootLeader(), key("Oldlead"), lose)
      w.assist.Officer, w.group = true, { "Oldlead", "Newlead", "Raider", "Officer" }
      assertEqual(r.Loot.LootLeader(), key("Oldlead"), "it does not come back after they were " .. lose)
    end
  end)

  test("6.2a loot: two hand-overs arriving in the wrong order end at the last one", function()
    local w, a, b, r, o = raid()
    a.Loot.HandOver(key("Newlead"))
    local first = table.remove(w.bus)
    hear(b, first)
    b.Loot.HandOver(key("Officer"))
    local second = table.remove(w.bus)
    hear(r, second)
    assertEqual(r.Loot.LootLeader(), key("Oldlead"), "not yet: we haven't heard how Newlead got it")
    hear(r, first)
    assertEqual(r.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: group lead changes mid-vote and nothing is lost or asked again", function()
    local w, old, new, raider, officer = raid()
    local fired = 0
    raider.RF.RegisterCallback("LOOT_CHANGED", w, function() fired = fired + 1 end)
    local sid = openBoss(w, old)
    assertTrue(fired > 0, "LOOT_CHANGED fires")
    assertEqual(raider.Loot.Get(sid).items[1].c, 2, "two identical drops are one item")
    assertEqual(raider.Loot.Get(sid).items[2].l, TOKEN)
    assertTrue(raider.Loot.Answer(sid, 1, "absolute-bis", "bis ring", { 600, 610 }))
    assertFalse(raider.Loot.Answer(sid, 1, "absolute-bis", "bis ring", { 600, 610 }), "unchanged is not re-sent")
    assertTrue(officer.Loot.Vote(sid, 1, key("Raider"), true))
    assertTrue(officer.Loot.Vote(sid, 1, key("Officer"), true), "one voter may back several")
    assertFalse(raider.Loot.Vote(sid, 1, key("Raider"), true), "not on the council")
    deliver(w)

    w.leader, w.assist = "Newlead", { Oldlead = true, Officer = true }
    for _, c in ipairs({ old, new, raider, officer }) do c.Loot.OnRosterUpdate() end
    deliver(w)
    for _, c in ipairs({ old, new, raider, officer }) do
      assertEqual(c.Loot.LootLeader(), key("Newlead"), c.name)
      local S = c.Loot.Session
      local s = c.Loot.Get(sid)
      assertEqual(S.Answer(s, 1, key("Raider")).a, "absolute-bis")
      assertEqual(S.Answer(s, 1, key("Raider")).w[2], 610)
      assertEqual(S.Votes(s, 1, key("Raider")), 1)
      assertFalse(s.closed ~= nil)
    end
    -- The new leader awards in the session somebody else opened.
    assertTrue(new.Loot.Award(sid, 1, 1, key("Raider"), "absolute-bis"))
    assertTrue(new.Loot.Award(sid, 1, 2, key("Officer"), "major-upgrade"))
    assertFalse(new.Loot.Award(sid, 1, 3, key("Raider"), "pass"), "there are only two copies")
    deliver(w)
    local id = raider.Loot.Get(sid).items[1].awards[1].r
    assertTrue(string.match(id, "^[%w_%-]+$") ~= nil and #id >= 8 and #id <= 61, id)
    assertTrue(old.Loot.Undo(sid, 1, 2), "the old leader still has assist")
    deliver(w)
    for _, c in ipairs({ old, new, raider, officer }) do
      local s = c.Loot.Get(sid)
      assertEqual(c.Loot.Session.Winner(s, 1, 1), key("Raider"))
      assertEqual(c.Loot.Session.Winner(s, 1, 2), nil, "one copy undone on its own")
      assertEqual(s.items[1].awards[1].r, id)
    end
    assertTrue(new.Loot.Award(sid, 1, 2, key("Raider"), "tmog"))
    deliver(w)
    assertTrue(old.Loot.Get(sid).items[1].awards[2].r ~= raider.Loot.Get(sid).items[1].awards[1].r, "each copy its own ledger id")
    assertEqual(#(raider.RF.Profile.GetDB().lootAwards), 0)
  end)

  test("6.2a loot: ask again clears answers, and a later state does not bring them back", function()
    local w, old, _, raider, officer = raid()
    local sid = openBoss(w, old)
    raider.Loot.Answer(sid, 1, "tmog")
    deliver(w)
    assertTrue(old.Loot.SetItemState(sid, 1, "again"))
    assertTrue(old.Loot.SetItemState(sid, 1, "done"))
    assertFalse(raider.Loot.SetItemState(sid, 1, "skip"))
    deliver(w)
    local S, s = officer.Loot.Session, officer.Loot.Get(sid)
    assertEqual(S.State(s, 1), "done")
    assertEqual(S.Answer(s, 1, key("Raider")), nil)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"), "the same answer counts as a new one now")
    deliver(w)
    assertEqual(S.Answer(s, 1, key("Raider")).a, "tmog")
    assertTrue(old.Loot.Close(sid))
    deliver(w)
    assertTrue(s.closed ~= nil)
  end)

  test("6.2a loot: repeated, shuffled and early messages all end in the same state", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    local function step(fn) fn(); deliver(w) end
    step(function() raider.Loot.Answer(sid, 1, "tmog") end)
    step(function() raider.Loot.Answer(sid, 1, "minor-upgrade", "changed my mind") end)
    step(function() officer.Loot.Vote(sid, 1, key("Raider"), true) end)
    step(function() officer.Loot.Vote(sid, 1, key("Raider"), false) end)
    step(function() old.Loot.SetItemState(sid, 2, "again") end)
    step(function() raider.Loot.Answer(sid, 2, "4p") end)
    step(function() old.Loot.Award(sid, 1, 1, key("Raider"), "minor-upgrade") end)
    step(function() old.Loot.Undo(sid, 1, 1) end)
    step(function() new.Loot.Award(sid, 1, 1, key("Officer"), "tmog") end)
    step(function() old.Loot.SetItemState(sid, 2, "done") end)
    step(function() old.Loot.Close(sid) end)
    local want = dump(raider.Loot.Get(sid))
    assertEqual(dump(officer.Loot.Get(sid)), want)

    local log = w.log
    math.randomseed(62)
    for round = 1, 30 do
      local order = {}
      for _, m in ipairs(log) do
        order[#order + 1] = m
        order[#order + 1] = m
      end
      for i = #order, 2, -1 do
        local j = math.random(i)
        order[i], order[j] = order[j], order[i]
      end
      if round == 1 then -- the open and the items last
        order = {}
        for i = #log, 1, -1 do order[#order + 1] = log[i] end
      end
      local late = client(w, "Officer")
      for _, m in ipairs(order) do hear(late, m) end
      assertEqual(dump(late.Loot.Get(sid)), want, "round " .. round)
      w.clients[#w.clients] = nil
    end
  end)

  test("6.2a loot: two leads awarding one copy at once settle on the same winner", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
    assertTrue(new.Loot.Award(sid, 1, 1, key("Officer"), "pass"))
    -- Each hears its own echo and the other's in a different order.
    local x, y = w.bus[1], w.bus[2]
    w.bus = {}
    hear(old, x); hear(old, y); hear(new, y); hear(new, x)
    hear(raider, y); hear(raider, x); hear(officer, x); hear(officer, y)
    local want = old.Loot.Session.Winner(old.Loot.Get(sid), 1, 1)
    for _, c in ipairs({ new, raider, officer }) do
      assertEqual(c.Loot.Session.Winner(c.Loot.Get(sid), 1, 1), want, c.name)
    end
    assertEqual(old.Loot.Get(sid).items[1].awards[1].r, new.Loot.Get(sid).items[1].awards[1].r)
  end)

  test("6.2a loot: every sender is checked, and junk is ignored", function()
    local w, old, _, raider, officer = raid()
    local sid = openBoss(w, old)
    local q = w.time * 1000 + 500
    local function count()
      local n = 0
      for _ in pairs(officer.Loot.Sessions()) do n = n + 1 end
      return n
    end
    local before = dump(officer.Loot.Get(sid))
    local function ignored(from, kind, data, why)
      sendRaw(w, from, kind, data, officer)
      assertEqual(dump(officer.Loot.Get(sid)), before, why)
      assertEqual(count(), 1, why)
    end
    local open = { s = "other-1", b = 1, d = 15, t = w.time, n = 1, q = q }
    ignored(raider, "L_OPEN", open, "a raider can't open")
    ignored(raider, "L_ITEM", { s = sid, i = 1, l = TOKEN, c = 1, q = q }, "a raider can't change items")
    ignored(raider, "L_AWARD", { s = sid, i = 1, k = 1, c = key("Raider"), r = "rf-made-up-id", q = q }, "a raider can't award")
    ignored(raider, "L_VOTE", { s = sid, i = 1, c = key("Raider"), v = 1, q = q }, "a raider can't vote")
    ignored(raider, "L_ITEMSTATE", { s = sid, i = 1, o = "skip", q = q }, "a raider can't skip")
    ignored(raider, "L_CLOSE", { s = sid, q = q }, "a raider can't close")
    ignored(raider, "L_STATE", { s = sid, to = key("Officer"), i = 1, st = { o = "skip", q = q, by = key("Oldlead") } }, "a raider can't send state")
    local newlead = w.clients[2]
    w.assist = { Officer = true }
    ignored(newlead, "L_OPEN", open, "on the council, but no lead or assist")
    ignored(newlead, "L_AWARD", { s = sid, i = 1, k = 1, c = key("Raider"), r = "rf-made-up-id", q = q }, "no assist, no award")
    assertFalse(newlead.Loot.Award(sid, 1, 1, key("Raider"), "pass"))
    w.assist = { Newlead = true, Officer = true }
    open.x = 1
    ignored(old, "L_OPEN", open, "a test session from the wire")
    ignored(old, "L_AWARD", { s = sid, i = 1, k = 1, c = key("Raider"), r = "short", q = q }, "bad award id")
    ignored(old, "L_AWARD", { s = sid, i = 99, k = 1, c = key("Raider"), r = "rf-made-up-id", q = q }, "bad index")
    ignored(old, "L_ITEM", { s = sid, i = 4, l = "|cffff0000junk", c = 1, q = q }, "bad item string")
    ignored(old, "L_ITEM", { s = sid, i = 4, l = RING, c = 5000, q = q }, "absurd copies")
    ignored(old, "L_ITEMSTATE", { s = sid, i = 1, o = "exploded", q = q }, "unknown state")
    ignored(old, "L_CLOSE", { s = sid, q = q * 10 }, "a number from the future")
    ignored(raider, "L_ANS", { s = sid, i = 1, a = "give-me-it", q = q }, "unknown answer")
    ignored(raider, "L_ANS", { s = sid, i = 1.5, a = "pass", q = q }, "fractional index")

    w.group = { "Oldlead", "Newlead", "Officer" }
    ignored(raider, "L_ANS", { s = sid, i = 1, a = "pass", q = q }, "not in the group")
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }

    local secret = "secret-sender"
    officer.env.issecretvalue = function(v) return v == secret end
    officer.RF.Comms.ReceiveRaw("RF40", "RF1|a|1/1|L_CLOSE|" .. officer.RF.Comms.EncodePayload({ s = sid, q = q }), "RAID", secret)
    officer.env.issecretvalue = nil
    assertEqual(dump(officer.Loot.Get(sid)), before)

    -- An answer is the sender's, and the note is cleaned and capped.
    local long = "|cffff0000red|r |Hitem:1|h[Ring]|h " .. string.rep("\195\169", 100)
    sendRaw(w, raider, "L_ANS", { s = sid, i = 1, a = "pass", k = key("Officer"), n = long, w = { 99999 }, q = q }, officer)
    local S, s = officer.Loot.Session, officer.Loot.Get(sid)
    assertEqual(S.Answer(s, 1, key("Officer")), nil)
    local got = S.Answer(s, 1, key("Raider"))
    assertEqual(got.n, "red [Ring] " .. string.rep("\195\169", 49))
    assertEqual(got.w, nil, "absurd item level dropped")
    assertEqual(officer.Loot.CleanNote("a|b\nc"), "abc")
  end)

  test("6.2a loot: messages heard before the session are kept a short while only", function()
    local w, old, _, raider, officer = raid()
    local sid = old.Loot.Open({ b = 1, d = 15, items = { { l = RING } } })
    local openMsg = table.remove(w.bus, 1)
    w.bus = {}
    raider.Loot.Get(sid) -- the raider never heard it either
    hear(raider, openMsg)
    raider.Loot.Answer(sid, 1, "pass") -- no item yet
    local ans = { s = sid, i = 1, a = "pass", q = w.time * 1000 + 5 }
    sendRaw(w, raider, "L_ANS", ans, officer)
    w.clock = w.clock + 61
    hear(officer, openMsg)
    assertEqual(officer.Loot.Session.Answer(officer.Loot.Get(sid), 1, key("Raider")), nil, "too old")
  end)

  test("6.2a loot: /reload keeps the session, and a newcomer is caught up by one member only", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    raider.Loot.Answer(sid, 1, "tmog", "hello")
    officer.Loot.Vote(sid, 1, key("Raider"), true)
    old.Loot.Award(sid, 1, 2, key("Raider"), "tmog")
    old.Loot.SetItemState(sid, 2, "again")
    old.Loot.SetItemState(sid, 2, "skip")
    old.Loot.HandOver(key("Officer"))
    deliver(w)

    local reloaded = client(w, "Raider", raider.env.RoomFortyDB, true)
    reloaded.Loot:OnEnable()
    assertEqual(dump(reloaded.Loot.Get(sid)), dump(raider.Loot.Get(sid)), "saved whole")
    w.clients[#w.clients] = nil

    w.group[#w.group + 1] = "Spare"
    w.log = {}
    local spare = client(w, "Spare") -- on the council, saved nothing
    advance(w, 20)
    assertEqual(dump(spare.Loot.Get(sid)), dump(old.Loot.Get(sid)))
    assertEqual(spare.Loot.LootLeader(), key("Officer"), "the hand-over came along")
    local senders, asks = {}, 0
    for _, m in ipairs(w.log) do
      if string.find(m.wire, "|L_STATE|", 1, true) then senders[m.from] = true end
      if string.find(m.wire, "|L_SYNC|", 1, true) then asks = asks + 1 end
    end
    assertEqual(asks, 1)
    assertTrue(senders.Newlead, "the lowest key answers")
    assertFalse(senders.Officer or senders.Oldlead, "the others stay quiet")
    spare.Loot.OnRosterUpdate()
    assertEqual(#w.bus, 0, "asks once")
  end)

  test("6.2a loot: a full boss through combat and throttling never overflows Comms", function()
    local w, old, _, raider, officer = raid()
    local drops = {}
    for i = 1, 8 do drops[i] = { l = "item:" .. (910000 + i) .. "::::::::80" } end
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(true) end
    local sid = old.Loot.Open({ b = 1, d = 15, items = drops })
    assertEqual(#w.bus, 0, "nothing goes out in combat")
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(false) end
    advance(w, 5)
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(true) end
    for round = 1, 30 do
      for i = 1, 8 do raider.Loot.Answer(sid, i, "tmog", "round " .. round) end
    end
    assertTrue(raider.RF.Comms.GetQueueLength() == 0, "waits outside Comms, one per item")
    w.log = {}
    for _, c in ipairs(w.clients) do c.RF.Comms.SetInEncounter(false) end
    advance(w, 5)
    local sent = 0
    for _, m in ipairs(w.log) do
      if m.from == "Raider" then sent = sent + 1 end
    end
    assertTrue(sent <= 16, "one answer per item, not thirty: " .. sent)
    assertEqual(officer.Loot.Session.Answer(officer.Loot.Get(sid), 8, key("Raider")).n, "round 30")

    -- A newcomer asks for a big session while the game throttles us.
    local s = old.Loot.Get(sid)
    for _, c in ipairs({ old, officer }) do
      local d = c.Loot.Get(sid)
      for i = 1, 8 do
        for n = 1, 30 do c.Loot.Session.ApplyAnswer(d, i, "p" .. n .. "-testrealm", "pass", string.rep("x", 60), { 600 }, s.open.q + n) end
      end
    end
    local newlead = w.clients[2]
    for i = 1, 8 do
      for n = 1, 30 do newlead.Loot.Session.ApplyAnswer(newlead.Loot.Get(sid), i, "p" .. n .. "-testrealm", "pass", string.rep("x", 60), { 600 }, s.open.q + n) end
    end
    w.group[#w.group + 1] = "Spare"
    local spare = client(w, "Spare")
    for _, c in ipairs(w.clients) do c.budget = 10 end
    advance(w, 200)
    assertEqual(dump(spare.Loot.Get(sid)), dump(newlead.Loot.Get(sid)), "every packet arrived")
    for _, c in ipairs(w.clients) do
      assertTrue(c.maxQueue <= c.RF.Comms.MAX_OUTBOUND_QUEUE, c.name .. " queue " .. c.maxQueue)
    end
  end)

  test("6.2a loot: old sessions are pruned, but never one with a trade still owed", function()
    local S = client(newWorld(), "Raider").Loot.Session
    local now, store = 1800000000, {}
    local function add(id, age, closed)
      store[id] = S.New(id, now - age)
      if closed then S.ApplyClose(store[id], 1, "a") end
    end
    add("stale", 8 * 86400, true)
    add("owed", 3 * 86400, true)
    store.owed.open = { q = 1, by = "holder" }
    S.ApplyAward(store.owed, 1, 1, "x", "pass", "rf-owed-1-1", 1, "a")
    add("oldopen", 3600)
    for i = 1, 45 do add("c" .. i, 1000 - i, true) end
    S.Prune(store, now)
    assertEqual(store.stale, nil)
    assertTrue(store.owed ~= nil)
    assertTrue(store.oldopen ~= nil, "closed ones go first")
    local n = 0
    for _ in pairs(store) do n = n + 1 end
    assertEqual(n, S.MAX_SESSIONS)
    assertEqual(store.c1, nil)
    assertTrue(store.c45 ~= nil)
  end)

  test("6.2a loot: a new winner gets a new ledger id, a changed answer keeps it", function()
    local w, old, new, raider = raid()
    local sid = openBoss(w, old)
    local function id(c) return c.Loot.Get(sid).items[1].awards[1].r end
    local function give(who, answer)
      assertTrue(old.Loot.Award(sid, 1, 1, key(who), answer))
      deliver(w)
      return id(raider)
    end
    local first = give("Raider", "tmog")
    assertEqual(give("Raider", "pass"), first, "same winner")
    assertTrue(old.Loot.Undo(sid, 1, 1))
    deliver(w)
    assertEqual(id(raider), first, "the undo names what it takes back")
    local second = give("Officer", "tmog")
    assertTrue(second ~= first)
    local third = give("Raider", "tmog")
    assertTrue(third ~= first and third ~= second)
    assertTrue(string.match(third, "^[%w_%-]+$") ~= nil and #third >= 8 and #third <= 61, third)

    -- Two leads at once: one winner and one id, whichever is heard first.
    assertTrue(old.Loot.Award(sid, 1, 2, key("Raider"), "tmog"))
    assertTrue(new.Loot.Award(sid, 1, 2, key("Officer"), "tmog"))
    local x, y = w.bus[1], w.bus[2]
    w.bus = {}
    hear(old, y); hear(new, x); hear(raider, y); hear(raider, x)
    local want = dump(raider.Loot.Get(sid).items[1].awards[2])
    assertEqual(dump(old.Loot.Get(sid).items[1].awards[2]), want)
    assertEqual(dump(new.Loot.Get(sid).items[1].awards[2]), want)
  end)

  local function without(w, c)
    for i, other in ipairs(w.clients) do
      if other == c then return table.remove(w.clients, i) end
    end
  end

  local function saved(c)
    local n = 0
    for _ in pairs(c.RF.Profile.GetDB().lootOutbox) do n = n + 1 end
    return n
  end

  --- A raider answers in combat, then /reloads before it can be sent.
  local function answeredInCombat()
    local w, old, _, raider = raid()
    local sid = openBoss(w, old)
    raider.RF.Comms.SetInEncounter(true)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    assertEqual(saved(raider), 1)
    without(w, raider)
    return w, old, raider.env.RoomFortyDB, sid
  end

  local function heard(c, sid)
    return c.Loot.Session.Answer(c.Loot.Get(sid), 1, key("Raider"))
  end

  test("6.2a loot: an answer not yet sent survives /reload", function()
    local w, old, db, sid = answeredInCombat()
    local again = client(w, "Raider", db)
    advance(w, 3)
    assertEqual(heard(old, sid).a, "tmog")
    assertEqual(saved(again), 0, "gone once it has left")

    -- Still saved while it only sits in Comms' queue, which a /reload forgets.
    again.budget = 0
    again.Loot.Answer(sid, 1, "pass")
    assertEqual(again.RF.Comms.GetQueueLength(), 1)
    assertEqual(saved(again), 1)
    without(w, again)
    local third = client(w, "Raider", db)
    advance(w, 3)
    assertEqual(heard(old, sid).a, "pass")
    assertEqual(saved(third), 0)
  end)

  test("6.2a loot: the saved outbox waits for a group and drops what is stale", function()
    local w, old, db, sid = answeredInCombat()
    w.log = {}
    local function relog(change)
      local copy = {}
      for k, v in pairs(db) do copy[k] = v end
      copy.lootOutbox = {}
      for k, v in pairs(db.lootOutbox) do copy.lootOutbox[k] = v end
      copy.lootSessions = {}
      for k, v in pairs(db.lootSessions) do copy.lootSessions[k] = v end
      if change then change(copy) end
      return client(w, "Raider", copy)
    end
    local function answers()
      local n = 0
      for _, m in ipairs(w.log) do
        if string.find(m.wire, "|L_ANS|", 1, true) then n = n + 1 end
      end
      return n
    end

    local c = relog(function(d) d.lootSessions = {} end)
    advance(w, 3)
    assertEqual(answers(), 0, "its session is gone")
    assertEqual(saved(c), 0)
    without(w, c)

    local inRaid = w.group
    w.group = { "Oldlead", "Newlead", "Officer" }
    w.time = w.time + 25 * 3600
    c = relog()
    assertEqual(saved(c), 0, "over a day old at login")
    without(w, c)
    w.time = w.time - 25 * 3600

    c = relog() -- still fresh, but a day passes before the group does
    w.time = w.time + 25 * 3600
    w.group = inRaid
    c.Loot.OnRosterUpdate()
    advance(w, 3)
    assertEqual(answers(), 0, "over a day old when it could go")
    assertEqual(saved(c), 0)
    without(w, c)
    w.time = w.time - 25 * 3600

    local function join(client_)
      w.group = { "Oldlead", "Newlead", "Officer", "Raider" }
      client_.Loot.OnRosterUpdate()
      advance(w, 3)
    end
    w.group = { "Oldlead", "Newlead", "Officer" }
    c = relog()
    advance(w, 3)
    assertEqual(answers(), 0, "not in a group yet")
    c.Loot.Command("off")
    assertEqual(saved(c), 0, "switching off empties it")
    c.Loot.Command("on")
    join(c)
    assertEqual(answers(), 0, "and it does not fire later")
    without(w, c)

    w.group = { "Oldlead", "Newlead", "Officer" }
    c = relog()
    assertEqual(answers(), 0)
    join(c)
    assertEqual(answers(), 1)
    assertEqual(heard(old, sid).a, "tmog")
  end)

  test("6.2a loot: an alt on the same account does not send another character's answer", function()
    local w, old, db, sid = answeredInCombat()
    w.group[#w.group + 1] = "Spare"
    local alt = client(w, "Spare", db)
    advance(w, 10)
    assertEqual(old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Spare")), nil)
    assertEqual(heard(old, sid), nil)
    assertEqual(saved(alt), 1, "kept for its owner")
  end)

  test("6.2a loot: the saved outbox is bounded, and a test session never enters it", function()
    local w, _, _, raider, officer = raid()
    raider.Loot.Command("test")
    assertEqual(saved(raider), 0)
    local sid = openBoss(w, w.clients[1])
    officer.RF.Comms.SetInEncounter(true)
    for n = 1, 320 do officer.Loot.Session.ApplyVote(officer.Loot.Get(sid), 1, "v" .. n, "x", 0, 1) end
    for n = 1, 320 do assertTrue(officer.Loot.Vote(sid, 1, "c" .. n, true) or n > officer.Loot.Session.MAX_VOTES) end
    for n = 1, 8 do
      local other = openBoss(w, w.clients[1])
      for c = 1, 40 do officer.Loot.Vote(other, 1, "c" .. c, true) end
    end
    assertEqual(saved(officer), 300)
  end)

  test("6.2a loot: a raider who missed the open gets the session and can answer", function()
    local w, old, new, raider, officer = raid()
    w.group = { "Oldlead", "Newlead", "Officer" } -- disconnected
    without(w, raider)
    local sid = openBoss(w, old)
    officer.Loot.Vote(sid, 1, key("Officer"), true)
    deliver(w)
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    w.log = {}
    local back = client(w, "Raider")
    advance(w, 15)
    assertTrue(back.Loot.Get(sid) ~= nil, "caught up")
    local headers = 0
    for _, m in ipairs(w.log) do
      if m.from ~= "Newlead" and string.find(m.wire, "|L_STATE|", 1, true) then headers = headers + 1 end
    end
    assertEqual(headers, 0, "one council member answers")
    assertTrue(back.Loot.Answer(sid, 1, "tmog"))
    advance(w, 2)
    for _, c in ipairs({ old, new, officer, back }) do
      assertEqual(heard(c, sid).a, "tmog", c.name)
    end
    w.log = {}
    back.Loot.OnRosterUpdate()
    assertEqual(#w.bus, 0, "asks once per join")

    -- Asking over and over gets one answer per 20 s.
    local function replies(wait)
      w.log = {}
      sendRaw(w, back, "L_SYNC", {}, new)
      advance(w, wait)
      local n = 0
      for _, m in ipairs(w.log) do
        if m.from == "Newlead" and string.find(m.wire, "|L_STATE|", 1, true) then n = n + 1 end
      end
      return n
    end
    w.clock = w.clock + 30
    assertTrue(replies(5) > 0)
    assertEqual(replies(5), 0)
    w.clock = w.clock + 20
    assertTrue(replies(5) > 0)
  end)

  test("6.2a loot: a hand-over ends on leaving, at a solo login or after 12 hours, not on /reload", function()
    local w, old, new, raider, officer = raid()
    local function handTo()
      assertTrue(old.Loot.HandOver(key("Officer")))
      deliver(w)
    end
    handTo()
    without(w, raider)
    raider = client(w, "Raider", raider.env.RoomFortyDB)
    assertEqual(raider.Loot.LootLeader(), key("Officer"), "/reload keeps it")

    w.time = w.time + 12 * 3600 + 5
    for _, c in ipairs({ old, new, raider, officer }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), "12 hours on: " .. c.name)
    end
    local ld = { c = key("Officer"), q = (w.time - 13 * 3600) * 1000, by = key("Oldlead") }
    raider.RF.Profile.GetDB().lootLead = nil
    sendRaw(w, new, "L_STATE", { to = key("Raider"), ld = ld }, raider)
    assertEqual(raider.RF.Profile.GetDB().lootLead, nil, "an old one is not taken back in")

    -- Leaving the group, and coming back to a raid where it still stands.
    handTo()
    w.group = { "Oldlead", "Newlead", "Officer" }
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.RF.Profile.GetDB().lootLead, nil)
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    raider.Loot.OnRosterUpdate()
    advance(w, 15)
    assertEqual(raider.Loot.LootLeader(), key("Officer"), "learned again")

    -- Logging in outside a group.
    without(w, raider)
    local db = raider.env.RoomFortyDB
    w.group = { "Oldlead", "Newlead", "Officer" }
    client(w, "Raider", db)
    assertEqual(db.lootLead, nil)
  end)

  test("6.2a loot: a test session is not sent even in a raid", function()
    local w, old = raid()
    old.Loot.Command("test")
    old.Loot.Command("test award 1 1 testmage")
    old.Loot.Command("test again 2")
    old.Loot.Command("test end")
    local sid = next(old.Loot.Sessions())
    assertEqual(old.Loot.Session.Winner(old.Loot.Get(sid), 1, 1), "testmage-nowhere")
    assertTrue(old.Loot.Get(sid).closed ~= nil)
    assertEqual(#w.log, 0)
  end)

  test("6.2a loot: /tk loot test runs alone, survives /reload, and never leaves the machine", function()
    local w = newWorld()
    w.group = { "Raider" }
    local c = client(w, "Raider", nil, true)
    local function said(text)
      for _, line in ipairs(c.chat) do
        if string.find(line, text, 1, true) then return true end
      end
      return false
    end
    c.Loot.Command("")
    assertTrue(said("Loot council is OFF"))
    assertTrue(said("You are not on the loot council."))
    c.RF.FireCallback("LOOT_CMD", "test")
    assertTrue(said("Test Band (ring) x2"))
    assertTrue(said("Test Token (tier) x1"))
    assertTrue(said("Testpriest: Major Upgrade (replaces a weak ring)"))
    c.Loot.Command("test award 1 1 testmage")
    c.Loot.Command("test award 1 2 Testpriest")
    assertTrue(said("copy 1: Testmage"))
    assertTrue(said("copy 2: Testpriest"))

    c = client(w, "Raider", c.env.RoomFortyDB, true)
    c.Loot.Command("test show")
    assertTrue(said("copy 2: Testpriest"), "still there after /reload")
    c.chat = {}
    c.Loot.Command("test undo 1 2")
    assertTrue(said("copy 2: not awarded"))

    -- "Ask again" in the council window wakes a test from before a /reload (#357 A3).
    c = client(w, "Raider", c.env.RoomFortyDB, true)
    local sid, old = next(c.Loot.Sessions())
    assertFalse(c.Loot.MayPopUp(old))
    assertTrue(c.Loot.SetItemState(sid, 1, "again"))
    assertTrue(c.Loot.MayPopUp(old))
    assertTrue(c.Loot.SetItemState(sid, 1, "open"))
    c.chat = {}
    c.Loot.Command("test again 2")
    assertTrue(said("Test Token (tier) x1, again"))
    c.Loot.Command("test skip 1")
    assertTrue(said("x2, skip"))
    c.Loot.Command("test award 1 1 nobody")
    assertTrue(said("Nothing changed."))
    c.Loot.Command("test end")
    assertTrue(said("(ended)"))
    assertEqual(#w.log, 0, "never sent")
    assertEqual(#c.RF.Profile.GetDB().lootAwards, 0, "never in the ledger")
    c.Loot.Command("test")
    local n = 0
    for _ in pairs(c.Loot.Sessions()) do n = n + 1 end
    assertEqual(n, 1, "one test session at a time")
  end)

  --- How many messages of `kind` `from` has sent since the log was emptied.
  local function sentBy(w, from, kind)
    local n = 0
    for _, m in ipairs(w.log) do
      if m.from == from and string.find(m.wire, "|" .. kind .. "|", 1, true) then n = n + 1 end
    end
    return n
  end

  test("6.2a loot: a reset to the guild default switches it off and on, once", function()
    local w, old, _, _, officer = raid()
    local registered = 0
    local register = officer.RF.Comms.RegisterHandler
    officer.RF.Comms.RegisterHandler = function(...)
      registered = registered + 1
      register(...)
    end
    officer.RF.Comms.SetInEncounter(true)
    local first = openBoss(w, old)
    officer.Loot.Vote(first, 1, key("Officer"), true)
    officer.RF.Profile.DEFAULTS["modules.Loot.enabled"] = false
    officer.RF.Profile.ResetToGuildDefault("modules.Loot.enabled")
    assertFalse(officer.Loot.IsEnabled())
    assertEqual(saved(officer), 0, "nothing left to fire later")
    officer.RF.Comms.SetInEncounter(false)
    w.log = {}
    local sid = openBoss(w, old)
    officer.Loot.OnRosterUpdate()
    advance(w, 5)
    assertEqual(officer.Loot.Get(sid), nil, "handlers are gone")
    assertEqual(sentBy(w, "Officer", "L_SYNC") + sentBy(w, "Officer", "L_VOTE"), 0)

    -- The setting alone switches it on, and later callbacks change nothing.
    officer.RF.Profile.SetOverride("modules.Loot.enabled", true)
    officer.RF.SetModuleEnabled("Loot", true)
    officer.RF.FireCallback("PROFILE_CHANGED", "Default")
    advance(w, 5)
    assertEqual(registered, 13, "each kind registered once")
    assertEqual(sentBy(w, "Officer", "L_SYNC"), 1)
  end)

  --- A raid with one boss open, and the raider's L_SYNC heard by `who` only.
  local function asked(who)
    local w, old, new, raider, officer = raid()
    openBoss(w, old)
    local c = who == "Oldlead" and old or new
    local function ask() sendRaw(w, raider, "L_SYNC", {}, c) end
    w.log = {}
    return w, c, ask, raider, officer
  end

  local function move(w, c, group)
    w.group = group
    c.Loot.OnRosterUpdate()
  end
  local EVERYONE = { "Oldlead", "Newlead", "Raider", "Officer" }

  test("6.2a loot: two awards from the same thousandth by two writers are not the same session", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    local q = old.Loot.Get(sid).open.q + 1
    local function hold(c, by) c.Loot.Session.ApplyAward(c.Loot.Get(sid), 1, 1, key("Raider"), "tmog", "rf-" .. by, q, key(by)) end
    hold(new, "Newlead")
    hold(officer, "Officer")
    hold(old, "Officer")
    w.group = { "Newlead", "Raider", "Officer" }
    w.leader = "Newlead"
    sendRaw(w, raider, "L_SYNC", {}, new)
    sendRaw(w, raider, "L_SYNC", {}, officer)
    w.log = {}
    advance(w, 15)
    assertTrue(sentBy(w, "Newlead", "L_STATE") > 0)
    assertTrue(sentBy(w, "Officer", "L_STATE") > 0, "they hold another award, so they answer too")
  end)

  test("6.2a loot: catch-up still waiting when we leave never reaches the next group", function()
    local w, new, ask = asked("Newlead")
    new.RF.Comms.SetInEncounter(true)
    ask()
    advance(w, 3) -- the reply is in our outbox, held by the lockdown
    move(w, new, { "Oldlead", "Raider", "Officer" })
    move(w, new, { "Newlead", "Spare" })
    new.RF.Comms.SetInEncounter(false)
    advance(w, 10)
    assertEqual(sentBy(w, "Newlead", "L_STATE"), 0)
  end)

  test("6.2a loot: a catch-up packet in flight when we leave is not sent again", function()
    local w, new, ask = asked("Newlead")
    local send = new.env.C_ChatInfo.SendAddonMessage
    new.env.C_ChatInfo.SendAddonMessage = function() return 3 end -- throttled
    ask()
    advance(w, 1)
    assertEqual(new.RF.Comms.GetQueueLength(), 1, "one handed to Comms")
    move(w, new, { "Oldlead", "Raider", "Officer" })
    new.env.C_ChatInfo.SendAddonMessage = function() return 5 end -- not in a group
    advance(w, 3)
    assertEqual(new.RF.Comms.GetQueueLength(), 0, "Comms gave up on it")
    new.env.C_ChatInfo.SendAddonMessage = send
    move(w, new, EVERYONE)
    advance(w, 10)
    assertEqual(sentBy(w, "Newlead", "L_STATE"), 0)
  end)

  test("6.2a loot: nothing is sent to an asker who has left", function()
    local w, _, ask = asked("Newlead")
    ask()
    w.group = { "Oldlead", "Newlead", "Officer" }
    advance(w, 10)
    assertEqual(sentBy(w, "Newlead", "L_STATE"), 0)
  end)

  test("6.2a loot: a reply timer from the last group does not hurry a new request", function()
    local w, old, ask = asked("Oldlead")
    ask() -- third in line: waits 7 s
    advance(w, 4)
    move(w, old, { "Newlead", "Raider", "Officer" })
    move(w, old, EVERYONE)
    ask()
    advance(w, 4)
    assertEqual(sentBy(w, "Oldlead", "L_STATE"), 0, "the old timer is void")
    advance(w, 5)
    assertTrue(sentBy(w, "Oldlead", "L_STATE") > 0, "and the new request is answered")
  end)

  test("6.2a loot: a hand-over in L_STATE waits for names to load", function()
    local w, _, new, raider = raid()
    local unitName = raider.env.UnitName
    raider.env.UnitName = function(unit)
      local name = unitName(unit)
      if name == "Officer" then return nil end
      return name
    end
    -- Passed on by someone who is not the loot leader now.
    local ld = { c = key("Officer"), q = w.time * 1000, by = key("Newlead") }
    sendRaw(w, new, "L_STATE", { to = key("Raider"), ld = ld }, raider)
    raider.env.UnitName = unitName
    assertEqual(raider.Loot.LootLeader(), key("Oldlead"))
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: at one stamp an ended hand-over beats an active one, in either order", function()
    local w, _, new, raider, officer = raid()
    local q, by = w.time * 1000, key("Oldlead")
    local function hearLd(c, target)
      sendRaw(w, new, "L_STATE", { to = key(c.name), ld = { c = target, q = q, by = by } }, c)
    end
    hearLd(raider, key("Officer"))
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
    hearLd(raider, nil)
    assertEqual(raider.Loot.LootLeader(), key("Oldlead"), "ended after active")
    hearLd(officer, nil)
    hearLd(officer, key("Officer"))
    assertEqual(officer.Loot.LootLeader(), key("Oldlead"), "active after ended")
  end)

  test("6.2a loot: a member who missed the end of a hand-over does not spread it", function()
    local w, old, new, raider, officer = raid()
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    w.assist.Officer = nil
    for _, c in ipairs({ old, officer }) do c.Loot.OnRosterUpdate() end
    w.assist.Officer = true
    assertEqual(new.Loot.LootLeader(), key("Officer"), "Newlead never saw the demotion")
    without(w, raider)
    local back = client(w, "Raider")
    advance(w, 20)
    for _, c in ipairs({ old, new, officer, back }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), c.name)
    end
  end)

  test("6.2a loot: a hand-over that ended before it was sent stays unsent", function()
    local w, old, new, _, officer = raid()
    old.RF.Comms.IsLockedDown = function() return true end
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    w.assist.Officer = nil
    old.Loot.OnRosterUpdate()
    w.assist.Officer = true
    old.RF.Comms.IsLockedDown = function() return false end
    advance(w, 20)
    for _, c in ipairs({ old, new, officer }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), c.name)
    end
  end)

  test("6.2a loot: an older hand-over never silences a member who knows a newer one", function()
    local w, old, new, raider, officer = raid()
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    -- Officer hands on to Newlead in combat; Newlead loses assist before it is sent.
    officer.RF.Comms.SetInEncounter(true)
    assertTrue(officer.Loot.HandOver(key("Newlead")))
    w.assist.Newlead = nil
    for _, c in ipairs({ old, new, raider, officer }) do c.Loot.OnRosterUpdate() end
    officer.RF.Comms.SetInEncounter(false)
    advance(w, 5)
    w.group[#w.group + 1] = "Spare"
    local spare = client(w, "Spare")
    for _, c in ipairs({ old, new, raider, officer }) do c.Loot.OnRosterUpdate() end
    advance(w, 30)
    for _, c in ipairs({ old, new, officer, spare }) do
      assertEqual(c.Loot.LootLeader(), key("Oldlead"), c.name)
    end
  end)

  test("6.2a loot: a hand-over kept for names to load ends if its target lost assist meanwhile", function()
    local w, _, new, raider = raid()
    local unitName = raider.env.UnitName
    raider.env.UnitName = function(unit)
      local name = unitName(unit)
      if name == "Officer" then return nil end
      return name
    end
    sendRaw(w, new, "L_STATE", { to = key("Raider"), ld = { c = key("Officer"), q = w.time * 1000, by = key("Oldlead") } }, raider)
    raider.env.UnitName = unitName
    w.assist.Officer = nil
    raider.Loot.OnRosterUpdate()
    w.assist.Officer = true
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Oldlead"), "it ended while we couldn't see them")
  end)

  test("6.2a loot: a member with an older council list doesn't end a hand-over for the others", function()
    local w, old, new, raider, officer = raid()
    w.group[5], w.assist.Spare = "Spare", true
    local spare = client(w, "Spare")
    advance(w, 30)
    new.env.RoomForty_Data.loot.setup.council = { key("Newlead"), key("Officer"), key("Oldlead") }
    assertTrue(old.Loot.HandOver(key("Spare")))
    advance(w, 70) -- Newlead gives up on it
    local function regroup(...)
      w.group = { ... }
      for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
      advance(w, 30)
    end
    for _ = 1, 2 do -- the first newcomer tells Newlead, the second asks Newlead
      without(w, raider)
      regroup("Oldlead", "Newlead", "Officer", "Spare")
      w.group[5] = "Raider"
      raider = client(w, "Raider")
      regroup("Oldlead", "Newlead", "Officer", "Spare", "Raider")
    end
    for _, c in ipairs({ old, officer, spare, raider }) do
      assertEqual(c.Loot.LootLeader(), key("Spare"), c.name)
    end
  end)

  test("6.2a loot: a hand-over that arrives before its target's promotion waits for it", function()
    local w, old, new, raider = raid()
    w.assist.Officer = nil
    raider.Loot.OnRosterUpdate()
    sendRaw(w, old, "L_LEAD", { c = key("Officer"), q = w.time * 1000 }, raider)
    w.assist.Officer = true
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: someone who drops out and is back at once is still caught up", function()
    local w, old = raid()
    local sid = openBoss(w, old)
    w.group[#w.group + 1] = "Spare"
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    local spare = client(w, "Spare")
    deliver(w) -- asked
    table.remove(w.group)
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    advance(w, 12) -- every reply finds them gone
    w.group[#w.group + 1] = "Spare"
    for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
    advance(w, 12)
    assertTrue(spare.Loot.Get(sid) ~= nil)
  end)

  test("6.2a loot: an answer in flight when we leave arrives after we are back", function()
    local w, old, _, raider = raid()
    local sid = openBoss(w, old)
    local send = raider.env.C_ChatInfo.SendAddonMessage
    raider.env.C_ChatInfo.SendAddonMessage = function() return 3 end -- throttled
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    advance(w, 1)
    w.group = { "Oldlead", "Newlead", "Officer" }
    raider.Loot.OnRosterUpdate()
    advance(w, 10)
    raider.env.C_ChatInfo.SendAddonMessage = send
    w.group = { "Oldlead", "Newlead", "Raider", "Officer" }
    raider.Loot.OnRosterUpdate()
    advance(w, 10)
    local a = old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Raider"))
    assertTrue(a ~= nil and a.a == "tmog")
  end)

  --- `who` leaves our raid, maybe in a pull, and is in another group for a while: `kind`
  --- is "party", "pug" or "lfr". `back`: called just before they are in our raid again.
  local function elsewhere(w, who, kind, seconds, back)
    local ours, inRaid = w.group, who.env.IsInRaid
    w.clients, w.away = { who }, w.clients
    w.group = {}
    who.Loot.OnRosterUpdate() -- left
    who.RF.Comms.SetInEncounter(false)
    w.group = { who.name, "Stranger", "Other" }
    w.strangers = { Stranger = true, Other = true }
    who.env.IsInRaid = function() return kind ~= "party" end
    if kind == "lfr" then
      who.env.LE_PARTY_CATEGORY_INSTANCE = 2
    end
    w.log = {}
    who.Loot.OnRosterUpdate()
    advance(w, seconds or 10)
    local heardThere = 0 -- asking a raid what we missed is fine
    for _, msg in ipairs(w.log) do
      if not string.find(msg.wire, "|L_SYNC|", 1, true) then heardThere = heardThere + 1 end
    end
    w.group = {}
    who.Loot.OnRosterUpdate()
    who.env.IsInRaid, who.env.LE_PARTY_CATEGORY_INSTANCE = inRaid, nil
    w.group, w.clients = ours, w.away
    if back then back() end
    who.Loot.OnRosterUpdate()
    return heardThere
  end

  test("6.2a loot: an answer held back in the raid waits for it, not for the next party (#375 C6)", function()
    for _, kind in ipairs({ "party", "pug", "lfr" }) do
      local w, old, _, raider = raid()
      local sid = openBoss(w, old)
      raider.RF.Comms.SetInEncounter(true)
      assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
      assertEqual(saved(raider), 1)
      assertEqual(elsewhere(w, raider, kind), 0, kind .. ": nobody there knows the session")
      advance(w, 10)
      assertEqual((heard(old, sid) or {}).a, "tmog", kind)
      assertEqual(saved(raider), 0, kind)
    end
  end)

  test("6.2a loot: an award held back in the raid isn't spent on a party we lead (#375 C6)", function()
    local w, old, new = raid()
    local sid = openBoss(w, old)
    old.RF.Comms.SetInEncounter(true)
    assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
    assertEqual(elsewhere(w, old, "party"), 0)
    advance(w, 10)
    assertEqual(new.Loot.Session.Winner(new.Loot.Get(sid), 1, 1), key("Raider"))
    assertEqual(saved(old), 0)
  end)

  test("6.2a loot: what waits out a pull sets no timers, and goes out when it is over (#407 C7)", function()
    local w, old, _, raider = raid()
    local sid = openBoss(w, old)
    advance(w, 3)
    raider.RF.Comms.SetInEncounter(true)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    advance(w, 2)
    local timers, real = 0, raider.env.C_Timer.After
    raider.env.C_Timer.After = function(...)
      timers = timers + 1
      return real(...)
    end
    advance(w, 60)
    assertEqual(timers, 0)
    assertEqual(saved(raider), 1)
    raider.RF.Comms.SetInEncounter(false)
    advance(w, 3)
    assertEqual((heard(old, sid) or {}).a, "tmog")
    assertEqual(saved(raider), 0)
  end)

  --- Everyone in `clients` is in the party `names`, led by `leader`, after their raid.
  local function party(w, clients, names, leader)
    w.group = {}
    for _, c in ipairs(clients) do c.Loot.OnRosterUpdate() end
    w.group, w.leader, w.assist = names, leader, {}
    for _, c in ipairs(clients) do
      local others = {}
      for _, name in ipairs(names) do
        if name ~= c.name then others[#others + 1] = name end
      end
      local function name(unit)
        return unit == "player" and c.name or others[tonumber(string.match(unit, "^party(%d)$"))]
      end
      c.env.IsInRaid, c.env.UnitName = function() return false end, name
      c.env.UnitIsGroupLeader = function(unit) return name(unit) == w.leader end
      c.env.UnitIsConnected = function() return true end
      c.Loot.OnRosterUpdate()
    end
  end

  test("6.2a loot: awards and trades made in a party after the raid are heard there (#407 C1)", function()
    local w, old, new, raider = raid()
    local sid = openBoss(w, old)
    advance(w, 3)
    party(w, { old, new, raider }, { "Oldlead", "Newlead", "Raider" }, "Oldlead")
    assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
    advance(w, 3)
    local S = new.Loot.Session
    assertEqual(S.Winner(new.Loot.Get(sid), 1, 1), key("Raider"))
    assertTrue(S.OwesTrade(raider.Loot.Get(sid), 1, 1))
    assertTrue(old.Loot.Given(sid, 1, 1))
    advance(w, 3)
    assertFalse(raider.Loot.Session.OwesTrade(raider.Loot.Get(sid), 1, 1), "their addon waits for no trade")
    assertEqual(saved(old), 0)
    -- Somebody else's party later: it was sent, so it stands.
    party(w, { old }, { "Stranger", "Oldlead" }, "Stranger")
    advance(w, 3)
    assertEqual(S.Winner(old.Loot.Get(sid), 1, 1), key("Raider"))
  end)

  test("6.2a loot: an award that waits for our raid isn't taken back for lack of assist elsewhere (#407 C1)", function()
    for _, kind in ipairs({ "party", "pug", "lfr" }) do
      local w, old, new = raid()
      local sid = openBoss(w, old)
      old.RF.Comms.SetInEncounter(true)
      assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
      w.leader = "Stranger"
      local back = 0
      old.RF.RegisterCallback("LOOT_AWARD_TAKEN_BACK", {}, function() back = back + 1 end)
      local whileAway
      assertEqual(elsewhere(w, old, kind, 10, function() whileAway = back end), 0, kind)
      assertEqual(whileAway, 0, kind)
      -- Back with us, but without assist: now it is taken back, and said.
      assertEqual(back, 1, kind)
      assertEqual(old.Loot.Session.Winner(old.Loot.Get(sid), 1, 1), nil, kind)

      -- And with it: everyone hears of it.
      w, old, new = raid()
      sid = openBoss(w, old)
      old.RF.Comms.SetInEncounter(true)
      assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
      local leader = w.leader
      w.leader = "Stranger"
      elsewhere(w, old, kind, 10, function() w.leader = leader end)
      advance(w, 10)
      assertEqual(new.Loot.Session.Winner(new.Loot.Get(sid), 1, 1), key("Raider"), kind)
    end
  end)

  test("6.2a loot: an answer from before a relog goes out by itself (#407 C5)", function()
    -- The game knows the group a moment after the login, and who is in our guild later
    -- still, without an event. With mostly guests it never is a guild raid.
    for _, guests in ipairs({ false, true }) do
      local w, old, new, raider, officer = raid()
      local sid = openBoss(w, old)
      advance(w, 3)
      if guests then w.strangers = { Newlead = true, Raider = true, Officer = true } end
      raider.RF.Comms.SetInEncounter(true)
      assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
      w.clients = { old, new, officer }
      local group = w.group
      w.group = { "Oldlead", "Newlead", "Officer" }
      local back = client(w, "Raider", raider.env.RoomFortyDB)
      local ours, login = back.env.UnitIsInMyGuild, w.clock
      back.env.UnitIsInMyGuild = function(unit) return w.clock > login + 20 and ours(unit) end
      w.group = group
      back.Loot.OnRosterUpdate()
      advance(w, 30)
      local a = old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Raider"))
      assertEqual(a and a.a, "tmog", guests and "guests" or "guild")
      assertEqual(saved(back), 0)
    end
  end)

  test("6.2a loot: out of the raid while offline, then quickly into a party: the answer waits (#407 A6)", function()
    local w, old, new, raider, officer = raid()
    local sid = openBoss(w, old)
    advance(w, 3)
    raider.RF.Comms.SetInEncounter(true)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    w.clients = { old, new, officer }
    local group, party = w.group, true
    w.group = { "Oldlead", "Newlead", "Officer" }
    local back = client(w, "Raider", raider.env.RoomFortyDB)
    local inRaid = back.env.IsInRaid
    back.env.IsInRaid = function() return not party and inRaid() end
    advance(w, 2)
    w.group = group
    back.Loot.OnRosterUpdate()
    advance(w, 30)
    assertEqual(saved(back), 1, "not told to the party")
    party = false
    back.Loot.OnRosterUpdate()
    advance(w, 30)
    assertEqual(saved(back), 0)
    assertEqual(old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Raider")).a, "tmog")
  end)

  test("6.2a loot: what waits for our raid goes out once the guild has loaded, without an event (#407 C5)", function()
    local w, old, _, raider = raid()
    local sid = openBoss(w, old)
    advance(w, 3)
    raider.RF.Comms.SetInEncounter(true)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    local group = w.group
    w.group = {}
    raider.Loot.OnRosterUpdate()
    raider.RF.Comms.SetInEncounter(false)
    local ours, since = raider.env.UnitIsInMyGuild, w.clock
    raider.env.UnitIsInMyGuild = function(unit) return w.clock > since + 20 and ours(unit) end
    w.group = group
    raider.Loot.OnRosterUpdate()
    advance(w, 19)
    assertEqual(saved(raider), 1, "it may be a raid of strangers")
    advance(w, 11)
    assertEqual(old.Loot.Session.Answer(old.Loot.Get(sid), 1, key("Raider")).a, "tmog")
    assertEqual(saved(raider), 0)
  end)

  test("6.2a loot: back in a raid that is mostly guests, what we do there still goes out (#375 C6)", function()
    local w, old = raid()
    w.strangers = { Newlead = true, Raider = true, Officer = true }
    local sid = openBoss(w, old)
    local ours = w.group
    w.group = {}
    old.Loot.OnRosterUpdate() -- out for a moment
    w.group = ours
    old.Loot.OnRosterUpdate()
    assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
    advance(w, 3)
    local new = w.clients[2]
    assertEqual(new.Loot.Session.Winner(new.Loot.Get(sid), 1, 1), key("Raider"))
  end)

  test("6.2a loot: loot in a party inside an old raid still goes out at once (#375 C6)", function()
    local w, old, _, raider = raid()
    for _, c in ipairs(w.clients) do
      local others = {}
      for _, name in ipairs(w.group) do
        if name ~= c.name then others[#others + 1] = name end
      end
      local function name(unit)
        return unit == "player" and c.name or others[tonumber(string.match(unit, "^party(%d)$"))]
      end
      c.env.IsInRaid, c.env.UnitName = function() return false end, name
      c.env.UnitIsGroupLeader = function(unit) return name(unit) == w.leader end
      c.env.UnitIsConnected = function() return true end
    end
    local sid = openBoss(w, old)
    assertTrue(raider.Loot.Answer(sid, 1, "tmog"))
    advance(w, 2)
    assertEqual(heard(old, sid).a, "tmog")
    assertEqual(saved(raider), 0)
  end)

  test("6.2a loot: an empty roster behind a loading screen ends no hand-over", function()
    local w, old, _, raider = raid()
    assertTrue(old.Loot.HandOver(key("Officer")))
    deliver(w)
    local count, inGroup = raider.env.GetNumGroupMembers, raider.env.IsInGroup
    raider.env.GetNumGroupMembers = function() return 0 end
    raider.env.IsInGroup = function() return true end
    raider.Loot.OnRosterUpdate()
    raider.env.GetNumGroupMembers, raider.env.IsInGroup = count, inGroup
    raider.Loot.OnRosterUpdate()
    assertEqual(raider.Loot.LootLeader(), key("Officer"))
  end)

  test("6.2a loot: the test session is announced once it is fully seeded", function()
    local w = newWorld()
    w.group = { "Raider" }
    local c = client(w, "Raider", nil, true)
    local seeded = 0
    c.RF.RegisterCallback("LOOT_CHANGED", {}, function(_, sid)
      local s = c.Loot.Get(sid)
      local S = c.Loot.Session
      if s.items[2] and s.items[2].token and #S.Answered(s, 1) == 3 and #S.Answered(s, 2) == 3 then
        seeded = seeded + 1
      end
    end)
    c.Loot.Command("test")
    assertEqual(seeded, 1)
  end)
end)()
