-- QoL displays, Preview groups and repair, on mocked frames.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local events = t.events

return function(env)
  local MRF, MRem = env.RF, env.Rem

  local function iconRow(id)
    return { entry = { id = id, text = id, displayType = "icon" }, remaining = 6, progress = 0.5, urgent = false }
  end

  test("6.4b Q9: a name under a reminder icon stays in its own slot, live and in Preview", function()
    MRF.Profile.ResetActiveProfileOverrides()
    local cases = {
      { grow = "RIGHT", size = 48, gap = 8, width = 54 },
      { grow = "LEFT", size = 48, gap = 8, width = 54 },
      { grow = "RIGHT", size = 64, gap = 24, width = 86 },
      { grow = "LEFT", size = 28, gap = 0, width = 26 },
      { grow = "DOWN", size = 48, gap = 8, width = 96 },
      { grow = "UP", size = 76, gap = 8, width = 116 },
    }
    for _, c in ipairs(cases) do
      local name = c.grow .. " " .. c.size .. "+" .. c.gap
      MRF.Profile.SetOverride("reminders.iconGrowth", c.grow)
      MRF.Profile.SetOverride("reminders.iconSize", c.size)
      MRF.Profile.SetOverride("reminders.iconSpacing", c.gap)
      MRem.Display.ClearReminders()
      MRem.Display.RenderReminders({ iconRow("Aura Mastery"), iconRow("Spirit Link Totem") })
      local pool = MRem.Display.GetItemPool()
      assertEqual(pool[1].label:GetWidth(), c.width, name .. " live")
      assertEqual(pool[2].label:GetWidth(), c.width, name .. " live, second")
      if c.grow == "RIGHT" or c.grow == "LEFT" then
        local apart = math.abs(pool[2]:GetLeft() - pool[1]:GetLeft())
        assertTrue(apart >= c.width + 2, name .. ": neighbouring names must not touch")
      end
      MRF.Preview.Enter()
      local af = MRF.Preview.GetAnchorFrame("icons")
      assertEqual(af.samples[1].label:GetWidth(), c.width, name .. " Preview")
      assertEqual(af.samples[2].label:GetWidth(), c.width, name .. " Preview, second")
      MRF.Preview.Exit()
    end
    -- One line only, on both sides.
    local function watch(label)
      label.SetWordWrap = function(self, v) self.wrap = v end
      label.SetNonSpaceWrap = function(self, v) self.nonSpaceWrap = v end
      label.SetMaxLines = function(self, v) self.maxLines = v end
    end
    local live = MRem.Display.GetItemPool()[1].label
    watch(live)
    MRF.Profile.SetOverride("reminders.iconSize", 50)
    MRem.Display.RenderReminders({ iconRow("Aura Mastery") })
    MRF.Preview.Enter()
    local sample = MRF.Preview.GetAnchorFrame("icons").samples[1].label
    watch(sample)
    MRF.Profile.SetOverride("reminders.iconSize", 52)
    MRF.FireCallback("PROFILE_CHANGED")
    MRF.Preview.Exit()
    for _, label in ipairs({ live, sample }) do
      assertEqual(label.wrap, false)
      assertEqual(label.nonSpaceWrap, false)
      assertEqual(label.maxLines, 1)
      label.SetWordWrap, label.SetNonSpaceWrap, label.SetMaxLines = function() end, function() end, function() end
    end
    MRem.Display.ClearReminders()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("6.4b: Preview.RegisterGroup adds a group like a built-in one, and the five stay as they were", function()
    local ids = {}
    for i, def in ipairs(MRF.Preview.GetAnchorConfigs()) do ids[i] = def.id end
    assertEqual(table.concat(ids, ",", 1, 5), "icons,text,bars,circles,note")

    local calls = { build = 0, layout = 0, update = 0 }
    local def = {
      id = "probe", label = "Probe", anchorKey = "probeAnchor", width = 100, height = 20,
      savePoint = "TOPLEFT", default = { point = "TOPLEFT", relPoint = "CENTER", x = 10, y = -300 },
      rows = { { kind = "toggle", key = "qol.tooltipIds", label = "Probe Row" } },
      build = function(stage, samples) calls.build = calls.build + 1; samples[1] = env.frame("Frame", nil, stage) end,
      layout = function(stage) calls.layout = calls.layout + 1; stage:SetSize(300, 20); return -10, 40, 320, 60 end,
      update = function(_, t) calls.update = calls.update + 1; calls.t = t end,
    }
    assertTrue(MRF.Preview.RegisterGroup(def))
    assertFalse(MRF.Preview.RegisterGroup(def), "an id registers once")
    assertFalse(MRF.Preview.RegisterGroup({ id = "nolayout", build = function() end }))
    assertFalse(MRF.Preview.RegisterGroup(nil))
    MRF.Preview.Enter()
    local af = MRF.Preview.GetAnchorFrame("probe")
    assertTrue(af:IsShown())
    assertEqual(calls.build, 1)
    assertTrue(calls.layout >= 1 and calls.update >= 1)
    assertEqual(af.box:GetWidth(), 328, "the box stands 4 around what layout says the samples cover")
    assertEqual(af.box:GetTop(), af:GetTop() + 44)
    assertEqual(af.box:GetLeft(), af:GetLeft() - 14)
    af.UpdateSamples(4.5)
    assertEqual(calls.t, 4.5)
    MRF.Preview.Select("probe")
    _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick")
    assertEqual(MRF.Preview.GetOpenSizesId(), "probe")
    assertEqual(_G.RoomFortyMoveSizes.rows[1].lbl:GetText(), "Probe Row")
    assertFalse(_G.RoomFortyMoveSizes.rows[2] ~= nil and _G.RoomFortyMoveSizes.rows[2]:IsShown())
    MRF.Preview.Exit()
    assertFalse(af:IsShown())
    local list = MRF.Preview.GetAnchorConfigs()
    list[#list] = nil -- keep the probe out of the later tests
  end)

  test("6.4b Q10: group notices can be moved and sized", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Preview.Enter()
    local af = MRF.Preview.GetAnchorFrame("notice")
    assertTrue(af ~= nil and af:IsShown())
    local width = af.samples[1]:GetWidth()
    assertEqual(af:GetWidth(), width, "the stage is as wide as the notice")
    MRF.Preview.Select("notice")
    _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick")
    local pop = _G.RoomFortyMoveSizes
    assertEqual(pop.rows[1].lbl:GetText(), "Text size")
    local _, before = af.samples[1].text:GetFont()
    local box = pop.rows[1].slider.editBox
    box:SetFocus()
    box:SetText("30")
    box:ClearFocus()
    local _, after = af.samples[1].text:GetFont()
    assertEqual(before, 22)
    assertEqual(after, 30, "the sample follows at once")
    af:ClearAllPoints()
    af._dragL, af._dragT = 900, 800
    af.box:Fire("OnDragStop")
    local saved = MRF.Profile.GetAnchor("qolNotice")
    assertEqual(saved.point, "TOP")
    assertEqual(saved.y, 800 - 540)
    assertEqual(saved.x, math.floor(900 + af:GetWidth() / 2 - 960 + 0.5))
    MRF.Preview.Exit()
    MRF.Profile.ResetAnchor("qolNotice")
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  -- A vendor, your money and the guild bank; timers run only when the test says.
  local function repairWorld(o)
    o = o or {}
    local w = { money = o.money or 1000000, cost = o.cost or 50000, calls = {}, lines = {}, timers = {}, now = 0,
      bank = o.bank or 10000000 }
    local realTimer, realPrint = _G.C_Timer.After, MRF.Print
    _G.C_Timer.After = function(s, fn) w.timers[#w.timers + 1] = { at = w.now + s, fn = fn } end
    MRF.Print = function(msg) w.lines[#w.lines + 1] = msg end
    _G.IsShiftKeyDown = function() return w.shift == true end
    _G.CanMerchantRepair = function() return o.canRepair ~= false end
    _G.GetRepairAllCost = function() return w.cost, w.cost > 0 end
    _G.RepairAllItems = function(useGuild) w.calls[#w.calls + 1] = useGuild end
    _G.GetMoney = function() return w.money end
    _G.CanGuildBankRepair = function() return o.allowed ~= false end
    _G.GetGuildBankMoney = function() return w.bank end
    _G.GetGuildBankWithdrawMoney = function() return o.limit or -1 end
    function w.send(event) MRF.QoL.Repair.OnEvent(event) end
    function w.advance(seconds)
      w.now = w.now + seconds
      local due = true
      while due do
        due = false
        for i, timer in ipairs(w.timers) do
          if timer.at <= w.now + 1e-9 then
            table.remove(w.timers, i)
            timer.fn()
            due = true
            break
          end
        end
      end
    end
    -- The server accepted the repair; `own` is what came out of your pocket.
    function w.repaired(own)
      w.money, w.cost = w.money - (own or 0), 0
      w.send("UPDATE_INVENTORY_DURABILITY")
      w.advance(0.5)
    end
    function w.close()
      w.send("MERCHANT_CLOSED")
      _G.C_Timer.After, MRF.Print = realTimer, realPrint
    end
    return w
  end

  local function repairSettings(guild)
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Profile.SetOverride("qol.autoRepair", true)
    MRF.Profile.SetOverride("qol.repairGuildBank", guild == true)
  end

  test("6.4b Repair: off by default, and listens for nothing until it is on", function()
    local Repair = MRF.QoL.Repair
    MRF.Profile.ResetActiveProfileOverrides()
    assertFalse(Repair.IsOn())
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0)
    assertEqual(events(Repair.listening), "")
    MRF.Profile.SetOverride("qol.autoRepair", true)
    assertEqual(events(Repair.listening), "MERCHANT_SHOW")
    MRF.Profile.SetOverride("modules.QoL.enabled", false)
    assertEqual(events(Repair.listening), "")
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0)
    MRF.Profile.SetOverride("modules.QoL.enabled", true)
    assertEqual(events(Repair.listening), "MERCHANT_SHOW")
    w.close()
  end)

  test("6.4b Repair: nothing to do at a vendor who can't repair, or with nothing damaged", function()
    for _, o in ipairs({ { canRepair = false }, { cost = 0 } }) do
      repairSettings(true)
      local w = repairWorld(o)
      w.send("MERCHANT_SHOW")
      w.advance(5)
      assertEqual(#w.calls, 0)
      assertEqual(#w.lines, 0)
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
      w.close()
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_SHOW")
    end
  end)

  test("6.4b Repair: Shift skips the whole visit, and each visit gets one attempt", function()
    repairSettings(false)
    local w = repairWorld()
    w.shift = true
    w.send("MERCHANT_SHOW")
    w.shift = false
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0, "a second MERCHANT_SHOW in a skipped visit stays skipped")
    w.send("MERCHANT_CLOSED")
    w.send("MERCHANT_SHOW")
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 1, "one attempt per visit")
    w.repaired(50000)
    w.cost = 900
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 1, "still the same visit")
    w.close()
  end)

  test("6.4b Repair: your own money, with one line only once it is known", function()
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 1)
    assertEqual(w.calls[1], false, "guild money only with the setting on")
    assertEqual(#w.lines, 0, "no claim before the outcome is known")
    w.send("UPDATE_INVENTORY_DURABILITY") -- not repaired yet: not an answer
    w.advance(1)
    assertEqual(#w.lines, 0)
    w.repaired(50000)
    assertEqual(#w.lines, 1)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money.")
    w.advance(10)
    assertEqual(#w.lines, 1)
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
    w.close()
    -- The game's own money text is used when there is one.
    _G.GetMoneyString = function(c) return "<" .. c .. ">" end
    w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.repaired(50000)
    assertEqual(w.lines[1], "Repaired for <50000>, paid with your own money.")
    w.close()
    _G.GetMoneyString = nil
  end)

  test("6.4b Repair: the guild bank pays only when allowed and able to cover it", function()
    local cost = 50000
    local cases = {
      { name = "unlimited", o = {}, guild = true },
      { name = "unlimited, bank short", o = { bank = cost - 1 }, guild = false },
      { name = "limit covers", o = { limit = cost }, guild = true },
      { name = "limit short", o = { limit = cost - 1 }, guild = false },
      { name = "limit covers, bank short", o = { limit = cost * 2, bank = cost - 1 }, guild = false },
      { name = "no allowance left", o = { limit = 0 }, guild = false },
      { name = "rank not allowed", o = { allowed = false }, guild = false },
    }
    for _, c in ipairs(cases) do
      repairSettings(true)
      local w = repairWorld(c.o)
      w.send("MERCHANT_SHOW")
      w.advance(1.1) -- a short balance gets a moment to arrive
      assertEqual(w.calls[1], c.guild, c.name)
      w.repaired(c.guild and 0 or cost)
      assertEqual(w.lines[1], c.guild and "Repaired for 5g 0s 0c, paid by the guild bank."
        or "Repaired for 5g 0s 0c, paid with your own money (the guild bank couldn't be used).", c.name)
      assertEqual(#w.lines, 1, c.name)
      w.close()
    end
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    assertEqual(w.calls[1], false, "setting off")
    w.close()
  end)

  test("6.4b Repair: a short guild balance topped up by the game is reported as both", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.repaired(20000)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c: the guild bank paid 3g 0s 0c, you paid 2g 0s 0c.")
    w.close()
  end)

  test("6.4b Repair: a guild repair that visibly fails falls back to your own money once", function()
    for _, withError in ipairs({ true, false }) do
      repairSettings(true)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      if withError then
        w.send("UI_ERROR_MESSAGE")
        w.send("UI_ERROR_MESSAGE")
        w.advance(0.9)
        assertEqual(#w.calls, 1, "an error alone decides nothing")
        w.advance(0.2)
      else
        w.advance(2.4)
        assertEqual(#w.calls, 1)
        w.advance(0.2)
      end
      assertEqual(#w.calls, 2)
      assertEqual(w.calls[2], false)
      assertEqual(#w.lines, 0)
      w.repaired(50000)
      w.advance(10)
      assertEqual(#w.calls, 2, "no third attempt")
      assertEqual(#w.lines, 1)
      assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money (the guild bank repair didn't go through).")
      w.close()
    end
  end)

  test("6.4b Repair: a guild repair that fails and no money of your own is one line", function()
    repairSettings(true)
    local w = repairWorld({ money = 10 })
    w.send("MERCHANT_SHOW")
    w.advance(3)
    assertEqual(#w.calls, 1)
    assertEqual(w.lines[1], "Couldn't repair: the guild bank repair didn't go through and you don't have 5g 0s 0c.")
    assertEqual(#w.lines, 1)
    w.close()
  end)

  test("6.4b Repair: an unrelated error while the guild repair is slow still reports the guild", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.send("UI_ERROR_MESSAGE")
    w.advance(1.1) -- looks failed, so your own repair is sent
    w.repaired(0) -- but the guild one had gone through
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.")
    assertEqual(#w.lines, 1)
    w.close()
  end)

  test("6.4b Repair: failures say so, and are not retried", function()
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.advance(3)
    assertEqual(#w.calls, 1)
    assertEqual(w.lines[1], "Couldn't confirm the repair.")
    w.close()
    w = repairWorld({ money = 10 })
    w.send("MERCHANT_SHOW")
    assertEqual(#w.calls, 0)
    assertEqual(#w.lines, 1)
    assertEqual(w.lines[1], "Not enough money to repair: it costs 5g 0s 0c.")
    w.close()
  end)

  test("6.4b Repair: closing the vendor or switching it off never claims a repair", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.send("MERCHANT_CLOSED")
    assertEqual(w.lines[1], "The vendor closed before the repair could be confirmed.")
    w.cost = 0 -- what the game reports with no vendor open
    w.advance(10)
    w.send("MERCHANT_CLOSED")
    assertEqual(#w.lines, 1)
    assertEqual(#w.calls, 1)
    w.close()
    w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.cost = 0
    w.send("UPDATE_INVENTORY_DURABILITY")
    w.send("MERCHANT_CLOSED")
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.", "seen repaired before the close")
    w.close()
    w = repairWorld()
    w.send("MERCHANT_SHOW")
    MRF.Profile.SetOverride("qol.autoRepair", false)
    w.advance(10)
    assertEqual(#w.calls, 1, "no fallback after it is switched off")
    w.close()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  local DURABILITY = "UPDATE_INVENTORY_DURABILITY"

  test("6.4b Repair: an earlier wait running out doesn't cut the wait for your money short", function()
    -- Seen repaired just before the 2.5 s wait of your own try, or the 1 s after
    -- an error, runs out; the money follows a moment later.
    for _, c in ipairs({ { fallback = true, seenAt = 2.4 }, { fallback = false, seenAt = 0.9 } }) do
      repairSettings(true)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      if c.fallback then
        w.advance(2.6)
        assertEqual(#w.calls, 2, "your own try")
      else
        w.send("UI_ERROR_MESSAGE")
      end
      w.advance(c.seenAt)
      w.cost = 0
      w.send(DURABILITY)
      w.advance(0.2)
      assertEqual(#w.lines, 0, "still waiting for the money")
      w.money = w.money - 50000
      w.advance(0.2)
      assertEqual(#w.lines, 1)
      assertEqual(w.lines[1], c.fallback
        and "Repaired for 5g 0s 0c, paid with your own money (the guild bank repair didn't go through)."
        or "Repaired for 5g 0s 0c, paid with your own money.")
      w.close()
    end
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  local LATE_LINE = "Your gear is repaired now: the repair went through."

  test("6.4b Repair: after a failed guild try, only untouched money says the guild bank paid", function()
    local function toFallback(between)
      repairSettings(true)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      w.money = w.money + (between or 0) -- junk sold by another addon
      w.advance(2.6)
      assertEqual(#w.calls, 2)
      return w
    end
    local w = toFallback()
    w.money = w.money + 80000 -- more junk than the repair costs
    w.repaired(50000)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c.", "earned more than the cost")
    w.close()
    w = toFallback(100000) -- junk sold before your own try went out
    w.repaired(0)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.", "unchanged since that try")
    w.close()
  end)

  test("6.4b Repair: an unconfirmed repair says so, and says if it went through later", function()
    for _, c in ipairs({
      { guild = false, line = "Couldn't confirm the repair." },
      { guild = true, money = 10,
        line = "Couldn't repair: the guild bank repair didn't go through and you don't have 5g 0s 0c." },
    }) do
      repairSettings(c.guild)
      local w = repairWorld({ money = c.money })
      w.send("MERCHANT_SHOW")
      w.send("UI_ERROR_MESSAGE") -- bags full, too far away: anything red
      w.advance(1.1)
      assertEqual(#w.lines, c.guild and 1 or 0, "an error hurries only a guild try")
      w.advance(1.5)
      assertEqual(w.lines[1], c.line)
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW " .. DURABILITY)
      w.send(DURABILITY) -- still damaged
      assertEqual(#w.lines, 1)
      w.cost = 0
      w.send(DURABILITY)
      w.send(DURABILITY)
      assertEqual(#w.lines, 2)
      assertEqual(w.lines[2], LATE_LINE)
      assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
      assertEqual(#w.calls, 1)
      w.close()
    end
    -- Not after the vendor has closed: the game then reports a cost of 0.
    repairSettings(false)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.advance(3)
    w.send("MERCHANT_CLOSED")
    w.cost = 0
    w.send(DURABILITY)
    assertEqual(#w.lines, 1)
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_SHOW")
    w.close()
  end)

  test("6.4b Repair: a repair already sent still gets its line when switched off mid-visit", function()
    for _, key in ipairs({ "qol.autoRepair", "modules.QoL.enabled" }) do
      repairSettings(false)
      local w = repairWorld()
      w.send("MERCHANT_SHOW")
      MRF.Profile.SetOverride(key, false)
      assertEqual(events(MRF.QoL.Repair.listening),
        "MERCHANT_CLOSED MERCHANT_SHOW UI_ERROR_MESSAGE " .. DURABILITY, key)
      w.repaired(50000)
      assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money.", key)
      assertEqual(events(MRF.QoL.Repair.listening), "", key)
      MRF.Profile.SetOverride(key, true)
      w.cost = 50000
      w.send("MERCHANT_SHOW") -- the close was not heard while off
      assertEqual(#w.calls, 2, key .. ": on again, the next vendor repairs")
      w.close()
    end
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    MRF.Profile.SetOverride("qol.autoRepair", false)
    w.advance(3)
    assertEqual(#w.calls, 1, "no try with your money once off")
    assertEqual(w.lines[1], "Couldn't confirm the repair.")
    w.send("MERCHANT_CLOSED")
    assertEqual(events(MRF.QoL.Repair.listening), "")
    w.close()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("6.4b Repair: a wait that belonged to an earlier visit changes nothing", function()
    repairSettings(true)
    local w = repairWorld()
    w.send("MERCHANT_SHOW")
    w.advance(2)
    w.send("MERCHANT_CLOSED")
    w.send("MERCHANT_SHOW")
    w.advance(0.6) -- the first visit's time is up, the second's is not
    assertEqual(#w.calls, 2)
    assertEqual(w.calls[2], true, "no try with your own money")
    w.close()
  end)

  test("6.4b Repair: a guild balance that has not arrived gets one second", function()
    local BALANCE = "GUILDBANK_UPDATE_MONEY"
    local function open(o, guild)
      repairSettings(guild ~= false)
      local w = repairWorld(o or { bank = 0 })
      w.send("MERCHANT_SHOW")
      return w
    end
    local w = open()
    assertEqual(#w.calls, 0, "nothing sent yet")
    assertEqual(events(MRF.QoL.Repair.listening), BALANCE .. " MERCHANT_CLOSED MERCHANT_SHOW")
    w.advance(0.4)
    w.bank = 10000000
    w.send(BALANCE)
    assertEqual(#w.calls, 1)
    assertEqual(w.calls[1], true)
    w.send(BALANCE)
    w.advance(0.7)
    assertEqual(#w.calls, 1, "decided once")
    w.repaired(0)
    assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid by the guild bank.")
    w.close()
    for _, event in ipairs({ true, false }) do
      w = open()
      if event then
        w.send(BALANCE) -- it came, and is still short
      else
        w.advance(0.9)
        assertEqual(#w.calls, 0)
        w.advance(0.2)
      end
      assertEqual(#w.calls, 1)
      assertEqual(w.calls[1], false)
      w.repaired(50000)
      assertEqual(w.lines[1], "Repaired for 5g 0s 0c, paid with your own money (the guild bank couldn't be used).")
      w.close()
    end
    -- Closing the vendor, switching it off or repairing by hand cancels it.
    w = open()
    w.send("MERCHANT_CLOSED")
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_SHOW")
    w.advance(2)
    assertEqual(#w.calls + #w.lines, 0)
    w.send("MERCHANT_SHOW")
    w.advance(0.6)
    w.send("MERCHANT_CLOSED")
    w.send("MERCHANT_SHOW")
    w.advance(0.6) -- the second visit's second is up, not the third's
    assertEqual(#w.calls, 0)
    w.close()
    w = open()
    MRF.Profile.SetOverride("qol.autoRepair", false)
    assertEqual(events(MRF.QoL.Repair.listening), "")
    w.advance(2)
    assertEqual(#w.calls + #w.lines, 0)
    w.close()
    w = open()
    w.cost = 0
    w.advance(2)
    assertEqual(#w.calls + #w.lines, 0, "already repaired")
    assertEqual(events(MRF.QoL.Repair.listening), "MERCHANT_CLOSED MERCHANT_SHOW")
    w.close()
    -- No wait when the answer is already known.
    for _, c in ipairs({
      { o = {}, call = true },
      { o = { bank = 0, allowed = false }, call = false },
      { o = { limit = 0 }, call = false },
      { o = { bank = 0 }, guild = false, call = false },
    }) do
      w = open(c.o, c.guild)
      assertEqual(w.calls[1], c.call)
      w.close()
    end
    MRF.Profile.ResetActiveProfileOverrides()
  end)
end
