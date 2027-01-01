-- Battle res, the combat timer and the Combat Log page, on mocked frames.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local events = t.events

return function(env)
  local MRF, MRem = env.RF, env.Rem

  -- The game as the battle res tracker and combat timer see it. Timers run when
  -- the test says; `close` puts the globals back.
  local clockBase = 0
  local function fightWorld()
    clockBase = clockBase + 1000 -- the client's clock never goes back
    local w = {
      now = clockBase, combat = false, encounter = false, key = false, kind = "raid",
      charges = 2, duration = { name = "recharge" }, timers = {}, secrets = {}, tickers = 0, reads = 0,
    }
    local names = { "GetTime", "InCombatLockdown", "UnitAffectingCombat", "IsEncounterInProgress", "IsInInstance",
      "C_ChallengeMode", "C_Spell", "issecretvalue" }
    local saved = {}
    for _, n in ipairs(names) do saved[n] = _G[n] end
    local realAfter, realTicker = _G.C_Timer.After, _G.C_Timer.NewTicker
    _G.C_Timer.After = function(s, fn) w.timers[#w.timers + 1] = { at = w.now + s, fn = fn } end
    _G.C_Timer.NewTicker = function(s, fn)
      local t = {}
      local function tick()
        if t.cancelled then return end
        fn()
        w.timers[#w.timers + 1] = { at = w.now + s, fn = tick }
      end
      w.timers[#w.timers + 1] = { at = w.now + s, fn = tick }
      function t:Cancel()
        if not self.cancelled then w.tickers = w.tickers - 1 end
        self.cancelled = true
      end
      w.tickers = w.tickers + 1
      return t
    end
    _G.GetTime = function() return w.now end
    _G.InCombatLockdown = function() return w.combat end
    _G.UnitAffectingCombat = function() return w.combat end
    _G.IsEncounterInProgress = function() return w.encounter end
    _G.IsInInstance = function() return w.kind ~= nil, w.kind or "none" end
    _G.C_ChallengeMode = { IsChallengeModeActive = function() return w.key end }
    _G.C_Spell = {
      GetSpellCharges = function()
        w.reads = w.reads + 1
        if w.info ~= nil then return w.info end
        if w.charges == nil then return end
        return { currentCharges = w.charges, maxCharges = 5 }
      end,
      GetSpellChargeDuration = function() return w.duration end,
    }
    _G.issecretvalue = function(v) return w.secrets[v] == true end
    function w.advance(seconds)
      w.now = w.now + seconds
      local i = 1
      while i <= #w.timers do
        if w.timers[i].at <= w.now + 1e-9 then
          table.remove(w.timers, i).fn()
          i = 1
        else
          i = i + 1
        end
      end
    end
    function w.close()
      for _, n in ipairs(names) do _G[n] = saved[n] end
      _G.C_Timer.After, _G.C_Timer.NewTicker = realAfter, realTicker
    end
    return w
  end

  local function sameColor(got, key, msg)
    local want = MRF.Theme.GetPalette()[key]
    assertEqual(got[1], want[1], msg)
    assertEqual(got[2], want[2], msg)
    assertEqual(got[3], want[3], msg)
  end

  local function resDisplay()
    return _G.RoomFortyQoLBattleRes
  end

  test("6.4b Battle res: off by default; on, it waits for a pull or a key and listens for no more", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.FireCallback("CORE_READY") -- what PLAYER_LOGIN does
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    assertFalse(resDisplay():IsShown(), "off by default")
    assertEqual(events(Res.listening), "")
    w.encounter = false
    MRF.Profile.SetOverride("qol.battleRes", true)
    assertFalse(resDisplay():IsShown())
    assertEqual(events(Res.listening), "CHALLENGE_MODE_START ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.close()
  end)

  test("6.4b Battle res: shows charges and the recharge in a raid boss fight, and only then", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    MRF.Profile.SetOverride("qol.battleRes", false)
    MRF.Profile.SetOverride("qol.battleRes", true)
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    assertTrue(d:IsShown())
    assertEqual(d.count:GetText(), "2")
    assertEqual(d.timeLeft._duration, w.duration, "the client counts the recharge down")
    assertEqual(d.swipe._duration, w.duration)
    assertEqual(d.timeLeft._drawSwipe, false)
    assertEqual(d.label:GetText(), "", "no sample text on the live display")
    sameColor(d.count._color, "textPrimary")
    w.charges, w.duration = 0, nil
    w.advance(1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    sameColor(d.count._color, "statusRed", "red at 0")
    assertEqual(d.timeLeft._duration, nil, "no recharge: nothing left counting")
    w.charges = 1
    w.advance(1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    sameColor(d.count._color, "textPrimary")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertFalse(d:IsShown())
    assertEqual(events(Res.listening), "CHALLENGE_MODE_START ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.close()
  end)

  test("6.4b Battle res: a shared font setting restyles the display at once, mid-fight too", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter, w.charges = true, 0
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    for key, value in pairs({ ["core.hudFont"] = "Arial Narrow", ["core.fontShadow"] = false, ["core.iconBorder"] = false,
      ["core.iconZoom"] = 0.1, ["core.fontOutline"] = "THICKOUTLINE" }) do
      d.count._fontSet = nil
      MRF.Profile.SetOverride(key, value)
      assertTrue(d.count._fontSet, key .. " styles it again")
      assertEqual(d.count._fontFlags, MRF.Theme.GetFontFlags())
      if key ~= "core.fontOutline" then MRF.Profile.SetOverride(key, nil) end
    end
    assertTrue(d:IsShown())
    sameColor(d.count._color, "statusRed", "0 stays red")
    MRF.Profile.SetOverride("core.fontOutline", nil)
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: secret charges go to the text untouched, in a neutral colour", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    -- As in the client, reading into a secret is an error.
    local secret = setmetatable({}, {
      __tostring = function() return "secret" end,
      __index = function() error("attempt to index a secret value") end,
    })
    w.secrets[secret] = true
    w.encounter, w.charges = true, secret
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    local got
    d.count.SetText = function(_, v) got = v end
    d.count._color = nil
    w.advance(1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    d.count.SetText = nil
    d.count.SetText = function(self, t) self._text = tostring(t) end
    assertTrue(d:IsShown())
    assertTrue(got == secret, "the secret itself reaches SetText")
    sameColor(d.count._color, "textPrimary")
    -- `==` against a number raises for no mock in Lua 5.1, so hide a real zero:
    -- red would mean the secret was compared.
    w.charges, w.secrets[0] = 0, true
    w.advance(1)
    sameColor(d.count._color, "textPrimary", "a secret 0 is not compared")
    w.secrets[0] = nil
    w.info = secret -- the whole answer secret: nothing can be read
    w.advance(1)
    assertTrue(pcall(Res.OnEvent, "SPELL_UPDATE_CHARGES"))
    assertFalse(d:IsShown())
    w.info = nil
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: no charges from the game means nothing on screen, never a guess", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter, w.charges = true, nil
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    assertFalse(d:IsShown())
    w.info = { maxCharges = 0 }
    w.advance(0.1)
    Res.OnEvent("SPELL_UPDATE_CHARGES")
    assertFalse(d:IsShown(), "no currentCharges")
    w.info, w.charges = nil, 3
    w.advance(2) -- the recheck after the pull finds them
    assertTrue(d:IsShown())
    assertEqual(d.count:GetText(), "3")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: the count is read once a second while up, with or without an event", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    w.advance(2)
    local d = resDisplay()
    assertTrue(d:IsShown())
    assertEqual(w.tickers, 1)
    w.charges = 1
    w.advance(1)
    assertEqual(d.count:GetText(), "1", "someone else's res shows with no event")
    local reads = w.reads
    for _ = 1, 50 do Res.OnEvent("SPELL_UPDATE_CHARGES") end
    assertEqual(w.reads, reads, "events add no reads while the ticker runs")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertEqual(w.tickers, 0, "nothing runs after the fight")
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    w.advance(2)
    -- Off and Move on screen each stop it at once.
    MRF.Profile.SetOverride("qol.battleRes", false)
    assertEqual(w.tickers, 0, "off")
    MRF.Profile.SetOverride("qol.battleRes", true)
    assertEqual(w.tickers, 1, "on again mid-fight")
    MRF.Preview.Enter()
    assertEqual(w.tickers, 0, "preview")
    MRF.Preview.Exit()
    assertEqual(w.tickers, 1)
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertEqual(w.tickers, 0)
    w.close()
  end)

  test("6.4b Battle res: hidden in a fight, it keeps trying slowly until the fight ends", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter, w.charges = true, nil
    Res.OnEvent("ENCOUNTER_START")
    w.advance(2)
    local d = resDisplay()
    assertFalse(d:IsShown())
    assertEqual(w.tickers, 1)
    w.charges = 4 -- they arrive late, with no event
    w.advance(1.1)
    assertTrue(d:IsShown(), "found by the retry")
    assertEqual(d.count:GetText(), "4")
    assertEqual(w.tickers, 1)
    w.charges = nil -- one empty read
    w.advance(1.1)
    assertFalse(d:IsShown())
    w.charges = 3
    local reads = w.reads
    w.advance(2.8)
    assertEqual(w.reads, reads, "the retry is slow")
    w.advance(0.3)
    assertTrue(d:IsShown(), "back within the fight")
    w.charges = nil
    w.advance(1.1)
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    assertEqual(w.tickers, 0)
    reads = w.reads
    w.advance(10)
    assertEqual(w.reads, reads, "the retry stops with the fight")
    -- Events while hidden are read at most once a second.
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    w.advance(1.6)
    reads = w.reads
    for _ = 1, 40 do
      w.advance(0.02)
      Res.OnEvent("SPELL_UPDATE_CHARGES")
    end
    assertEqual(w.reads, reads + 1, "the first at once, the rest wait")
    w.advance(0.3)
    assertEqual(w.reads, reads + 2, "one more for everything that waited")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  test("6.4b Battle res: the game's numbers count down where the sample's text sits", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    assertEqual(d.timeLeft._hideNumbers, false, "the time is the game's countdown")
    assertEqual(d.swipe._hideNumbers, true, "none over the icon")
    local countdown = d.timeLeft:GetCountdownFontString()
    for side, want in pairs({ RIGHT = { "LEFT", "LEFT" }, LEFT = { "RIGHT", "RIGHT" },
      TOP = { "BOTTOM", "CENTER" }, BOTTOM = { "TOP", "CENTER" } }) do
      MRF.Profile.SetOverride("qol.battleResTextSide", side)
      for _, fs in ipairs({ d.label, countdown }) do
        assertEqual(#fs._points, 1, side)
        assertEqual(fs._points[1].point, want[1], side)
        assertEqual(fs._points[1].relPoint, want[1], side)
        assertTrue(fs._points[1].relTo == d.text, side)
        assertEqual(fs._justify, want[2], side)
      end
    end
    -- A widget that refuses the duration must not take the count with it.
    local real = d.swipe.SetCooldownFromDurationObject
    d.swipe.SetCooldownFromDurationObject = function() error("refused") end
    w.charges = 1
    w.advance(1)
    d.swipe.SetCooldownFromDurationObject = real
    assertTrue(d:IsShown())
    assertEqual(d.count:GetText(), "1")
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    MRF.Profile.SetOverride("qol.battleResTextSide", "RIGHT")
    w.close()
  end)

  test("6.4b Battle res: Mythic+ keys, other places, and a /reload or zone change mid-fight", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    local d = resDisplay()
    w.kind = "party"
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    assertFalse(d:IsShown(), "a dungeon boss without a key")
    w.encounter, w.key = false, true
    Res.OnEvent("CHALLENGE_MODE_START")
    assertTrue(d:IsShown())
    Res.OnEvent("ENCOUNTER_END")
    assertTrue(d:IsShown(), "a boss dying does not end the key")
    Res.OnEvent("CHALLENGE_MODE_COMPLETED")
    assertFalse(d:IsShown())
    Res.OnEvent("CHALLENGE_MODE_START")
    Res.OnEvent("CHALLENGE_MODE_RESET")
    assertFalse(d:IsShown())
    w.kind, w.key, w.encounter = nil, false, true
    Res.OnEvent("ENCOUNTER_START")
    assertFalse(d:IsShown(), "a world boss")
    w.kind, w.encounter = "raid", false
    Res.OnEvent("PLAYER_ENTERING_WORLD") -- reload: the fight is not known yet
    assertFalse(d:IsShown())
    w.encounter = true
    w.advance(2)
    assertTrue(d:IsShown(), "read again shortly after loading")
    w.kind, w.encounter = nil, false
    Res.OnEvent("PLAYER_ENTERING_WORLD")
    assertFalse(d:IsShown(), "left the instance")
    w.kind, w.key = "party", true
    Res.OnEvent("PLAYER_ENTERING_WORLD")
    assertTrue(d:IsShown(), "reload during a key")
    w.key, w.kind = false, nil
    Res.OnEvent("PLAYER_ENTERING_WORLD")
    w.close()
  end)

  test("6.4b Battle res: switching it on or off mid-fight works at once", function()
    local Res = MRF.QoL.BattleRes
    local w = fightWorld()
    w.encounter = true
    Res.OnEvent("ENCOUNTER_START")
    local d = resDisplay()
    for _, key in ipairs({ "qol.battleRes", "modules.QoL.enabled" }) do
      MRF.Profile.SetOverride(key, false)
      assertFalse(d:IsShown(), key)
      assertEqual(events(Res.listening), "", key)
      MRF.Profile.SetOverride(key, true)
      assertTrue(d:IsShown(), key)
    end
    w.encounter = false
    Res.OnEvent("ENCOUNTER_END")
    w.close()
  end)

  local function timerDisplay()
    return _G.RoomFortyQoLCombatTimer
  end

  -- Switch the timer off and on again, clean, with `settings` on top.
  local function timerWorld(settings)
    local w = fightWorld()
    MRF.Profile.ResetActiveProfileOverrides()
    for key, value in pairs(settings or {}) do MRF.Profile.SetOverride(key, value) end
    MRF.Profile.SetOverride("qol.combatTimer", true)
    local Timer = MRF.QoL.CombatTimer
    function w.event(event, ...)
      if event == "PLAYER_REGEN_DISABLED" then w.combat = true
      elseif event == "PLAYER_REGEN_ENABLED" then w.combat = false
      elseif event == "ENCOUNTER_START" then w.encounter = true
      elseif event == "ENCOUNTER_END" then w.encounter = false end
      Timer.OnEvent(event, ...)
    end
    -- Frames pass at 50 a second, as the client would run them.
    function w.run(seconds)
      for _ = 1, math.floor(seconds * 50 + 0.5) do
        w.advance(0.02)
        local d = timerDisplay()
        if d:IsShown() then d:Fire("OnUpdate", 0.02) end
      end
    end
    function w.text()
      return timerDisplay():IsShown() and timerDisplay().label:GetText() or nil
    end
    return w
  end

  local function timerDone(w)
    MRF.Profile.SetOverride("qol.combatTimer", false)
    w.close()
    MRF.Profile.ResetActiveProfileOverrides()
  end

  test("6.4b Timer: format", function()
    local F = MRF.QoL.CombatTimer.Format
    assertEqual(F(0), "0:00")
    assertEqual(F(-1), "0:00")
    assertEqual(F(9.99), "0:09")
    assertEqual(F(65.4), "1:05")
    assertEqual(F(65.4, true), "1:05.4")
    assertEqual(F(600), "10:00")
    assertEqual(F(0.3, true), "0:00.3")
  end)

  test("6.4b Timer: off, it listens for nothing and runs nothing", function()
    local Timer = MRF.QoL.CombatTimer
    local w = fightWorld()
    MRF.Profile.ResetActiveProfileOverrides()
    assertFalse(Timer.IsOn(), "off by default")
    w.combat = true
    Timer.OnEvent("PLAYER_REGEN_DISABLED")
    assertEqual(events(Timer.listening), "")
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
    assertFalse(timerDisplay():IsShown())
    w.close()
  end)

  test("6.4b Timer: a fight counts up, holds the last time for a few seconds, then hides", function()
    local Timer = MRF.QoL.CombatTimer
    local w = timerWorld()
    assertEqual(events(Timer.listening), "ENCOUNTER_START PLAYER_ENTERING_WORLD PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), nil)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    w.run(7.3)
    assertEqual(w.text(), "0:07")
    w.event("PLAYER_REGEN_ENABLED")
    assertEqual(w.text(), "0:07")
    sameColor(timerDisplay().label._color, "accentText", "a stopped time looks stopped")
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil, "nothing runs while it holds")
    assertEqual(events(Timer.listening), "ENCOUNTER_START PLAYER_ENTERING_WORLD PLAYER_REGEN_DISABLED")
    w.advance(4.9)
    assertEqual(w.text(), "0:07")
    w.advance(0.2)
    assertEqual(w.text(), nil)
    -- A new fight during the hold starts over, and the old expiry leaves it alone.
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.1)
    w.event("PLAYER_REGEN_ENABLED")
    w.advance(1)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    sameColor(timerDisplay().label._color, "textPrimary")
    w.run(6.1)
    assertEqual(w.text(), "0:06")
    -- A second short fight inside the first one's hold keeps its own 5 seconds.
    w.event("PLAYER_REGEN_ENABLED")
    w.advance(1)
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.1)
    w.event("PLAYER_REGEN_ENABLED")
    w.advance(4.5)
    assertEqual(w.text(), "0:02", "the earlier expiry must not end this hold")
    w.advance(0.6)
    assertEqual(w.text(), nil)
    timerDone(w)
  end)

  test("6.4b Timer: a boss fight is timed from the pull, in either event order, through death and res", function()
    for _, order in ipairs({ "pull first", "combat first" }) do
      local w = timerWorld()
      if order == "pull first" then
        w.event("ENCOUNTER_START")
        w.run(0.4)
        w.event("PLAYER_REGEN_DISABLED")
        w.run(10.2)
        assertEqual(w.text(), "0:10", order)
      else
        w.event("PLAYER_REGEN_DISABLED")
        w.run(1.5) -- trash, or your combat starting first
        w.event("ENCOUNTER_START")
        assertEqual(w.text(), "0:00", order)
        w.run(10.2)
        assertEqual(w.text(), "0:10", order)
      end
      w.event("PLAYER_REGEN_ENABLED") -- you die
      w.run(5)
      assertEqual(w.text(), "0:15", order .. ": your death does not stop it")
      w.event("PLAYER_REGEN_DISABLED") -- battle res
      w.event("ENCOUNTER_START") -- and a repeated start does not restart it
      w.run(5)
      assertEqual(w.text(), "0:20", order .. ": no restart")
      w.event("PLAYER_REGEN_ENABLED") -- wipe
      w.event("ENCOUNTER_END")
      assertEqual(w.text(), "0:20", order)
      w.advance(6)
      assertEqual(w.text(), nil, order)
      timerDone(w)
    end
  end)

  test("6.4b Timer: boss fights only", function()
    local Timer = MRF.QoL.CombatTimer
    local w = timerWorld({ ["qol.combatTimerBossOnly"] = true })
    assertEqual(events(Timer.listening), "ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), nil)
    w.event("ENCOUNTER_START")
    assertEqual(events(Timer.listening), "ENCOUNTER_END ENCOUNTER_START PLAYER_ENTERING_WORLD")
    w.run(3.1)
    assertEqual(w.text(), "0:03")
    w.event("ENCOUNTER_END")
    assertEqual(w.text(), "0:03")
    timerDone(w)
    -- Switched mid-fight, it applies at once.
    w = timerWorld()
    w.event("PLAYER_REGEN_DISABLED")
    w.run(3)
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", true)
    assertEqual(w.text(), nil, "a trash timer goes")
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", false)
    assertEqual(w.text(), nil, "its start is gone: nothing until the next fight")
    w.event("PLAYER_REGEN_ENABLED")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    w.event("ENCOUNTER_START")
    w.run(2.1)
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", true)
    assertEqual(w.text(), "0:02", "a boss timer stays")
    timerDone(w)
  end)

  test("6.4b Timer: after a /reload in a fight it stays hidden until a start it saw", function()
    for _, boss in ipairs({ false, true }) do
      local w = timerWorld()
      w.combat, w.encounter = true, boss
      w.event("PLAYER_ENTERING_WORLD", false, true)
      w.event("PLAYER_REGEN_DISABLED")
      w.run(3.1)
      assertEqual(w.text(), nil)
      assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
      if boss then
        w.event("PLAYER_REGEN_ENABLED") -- died
        w.event("PLAYER_REGEN_DISABLED")
        assertEqual(w.text(), nil, "res after a reload: still unknown")
        w.event("ENCOUNTER_END")
        assertEqual(w.text(), nil)
      end
      w.event("PLAYER_REGEN_ENABLED")
      w.event("PLAYER_REGEN_DISABLED")
      assertEqual(w.text(), "0:00")
      timerDone(w)
    end
    -- Combat not readable yet at load, then reported by the event.
    local late = timerWorld()
    late.event("PLAYER_ENTERING_WORLD", false, true)
    late.run(1)
    late.event("PLAYER_REGEN_DISABLED")
    assertEqual(late.text(), nil, "that fight was already running")
    late.event("PLAYER_REGEN_ENABLED")
    late.run(3)
    late.event("PLAYER_REGEN_DISABLED")
    assertEqual(late.text(), "0:00")
    timerDone(late)
    -- A fresh pull is a known start, whatever came before it.
    local w = timerWorld()
    w.combat = true
    w.event("PLAYER_ENTERING_WORLD", false, true)
    w.event("ENCOUNTER_START")
    assertEqual(w.text(), "0:00")
    timerDone(w)
  end)

  test("6.4b Timer: switched on mid-fight, only a pull the core saw is shown", function()
    local Timer = MRF.QoL.CombatTimer
    local state = MRF.EncounterBus.GetState()
    local was = { state.inEncounter, state.encounterId, state.startedAt }
    local w = timerWorld()
    MRF.Profile.SetOverride("qol.combatTimer", false)
    w.combat, w.encounter = true, true
    state.inEncounter, state.encounterId, state.startedAt = true, 3420, w.now - 42
    MRF.Profile.SetOverride("qol.combatTimer", true)
    assertEqual(w.text(), "0:42")
    MRF.Profile.SetOverride("qol.combatTimer", false)
    assertEqual(w.text(), nil, "off at once")
    assertEqual(events(Timer.listening), "")
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
    state.encounterId = nil -- recovered after a reload with nothing saved: start unknown
    MRF.Profile.SetOverride("qol.combatTimer", true)
    assertEqual(w.text(), nil)
    MRF.Profile.SetOverride("qol.combatTimer", false)
    w.encounter = false
    state.inEncounter = false
    MRF.Profile.SetOverride("qol.combatTimer", true) -- trash: start unknown
    assertEqual(w.text(), nil)
    w.run(2)
    assertEqual(w.text(), nil)
    state.inEncounter, state.encounterId, state.startedAt = was[1], was[2], was[3]
    timerDone(w)
  end)

  test("6.4b Timer: at most 10 redraws a second with tenths, else 1", function()
    for _, c in ipairs({ { tenths = false, most = 4, last = "0:03" }, { tenths = true, most = 31, last = "0:03.0" } }) do
      local w = timerWorld({ ["qol.combatTimerTenths"] = c.tenths })
      local label = timerDisplay().label
      local draws = 0
      label.SetText = function(self, t) draws = draws + 1; self._text = tostring(t) end
      w.event("PLAYER_REGEN_DISABLED")
      draws = 0
      w.run(3.01)
      assertTrue(draws <= c.most and draws >= c.most - 2, "redraws: " .. draws)
      assertEqual(w.text(), c.last)
      label.SetText = function(self, t) self._text = tostring(t or "") end
      timerDone(w)
    end
  end)

  test("6.4b Timer: hold off, tenths switched mid-fight, and a fight that never ended", function()
    local w = timerWorld({ ["qol.combatTimerHold"] = false })
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.5)
    MRF.Profile.SetOverride("qol.combatTimerTenths", true)
    assertEqual(w.text(), "0:02.5", "tenths apply at once")
    w.event("PLAYER_REGEN_ENABLED")
    assertEqual(w.text(), nil, "no hold")
    MRF.Profile.SetOverride("qol.combatTimerHold", true)
    w.event("PLAYER_REGEN_DISABLED")
    w.event("PLAYER_REGEN_ENABLED")
    MRF.Profile.SetOverride("qol.combatTimerHold", false)
    assertEqual(w.text(), nil, "switched off while holding")
    w.event("ENCOUNTER_START")
    w.run(2)
    w.encounter, w.combat = false, false
    w.event("PLAYER_ENTERING_WORLD", false, false) -- hearthed out, no ENCOUNTER_END
    assertEqual(w.text(), nil)
    assertEqual(timerDisplay():GetScript("OnUpdate"), nil)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00.0")
    timerDone(w)
  end)

  test("6.4b: Move on screen shows samples only, and leaves nothing running", function()
    local w = timerWorld()
    local res, timer = resDisplay(), timerDisplay()
    MRF.Preview.Enter()
    MRF.Preview.Select("battleRes")
    MRF.Preview.Select("combatTimer")
    assertFalse(res:IsShown() or timer:IsShown(), "the live ones stay hidden")
    local sample = MRF.Preview.GetAnchorFrame("battleRes").samples[1]
    assertEqual(sample.count:GetText(), "2")
    assertEqual(sample.label:GetText(), "1:23")
    MRF.Preview.Exit()
    assertFalse(res:IsShown())
    assertFalse(timer:IsShown())

    MRF.Profile.SetOverride("qol.combatTimer", true)
    w.event("PLAYER_REGEN_DISABLED")
    w.run(2.1)
    w.combat = false -- it opens out of combat
    MRF.Preview.Enter()
    assertFalse(timer:IsShown(), "Preview draws its own sample")
    assertEqual(timer:GetScript("OnUpdate"), nil)
    local group = MRF.Preview.GetAnchorFrame("combatTimer")
    assertTrue(group:IsShown())
    group.UpdateSamples(4)
    assertEqual(group.samples[1].label:GetText(), "1:27")
    MRF.Profile.SetOverride("qol.combatTimerTenths", true) -- a settings change while previewing
    assertFalse(timer:IsShown())
    MRF.Preview.Exit()
    assertFalse(group:IsShown())
    assertTrue(timer:IsShown(), "the running fight is back")
    assertEqual(timer.label:GetText(), "0:02.1")
    timerDone(w)
    assertEqual(timer:GetScript("OnUpdate"), nil)
  end)

  test("6.4b Timer: boss fights only switched off forgets what it could not hear", function()
    local w = timerWorld({ ["qol.combatTimerBossOnly"] = true })
    w.combat = true
    w.event("PLAYER_ENTERING_WORLD", false, true) -- /reload on trash
    w.combat = false -- it ends; boss-only mode hears nothing of that
    w.run(4)
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", false)
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00", "the next fight is timed")
    timerDone(w)
    w = timerWorld({ ["qol.combatTimerBossOnly"] = true })
    w.combat = true
    MRF.Profile.SetOverride("qol.combatTimerBossOnly", false) -- still fighting
    w.run(4)
    assertEqual(w.text(), nil, "this fight's start was not seen")
    w.event("PLAYER_REGEN_ENABLED")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    timerDone(w)
  end)

  test("6.4b Timer: a boss ending unblocks, a zone change in combat keeps the time", function()
    local w = timerWorld()
    w.encounter = true -- /reload while dead on a boss: no combat of your own
    w.event("PLAYER_ENTERING_WORLD", false, true)
    w.run(4)
    w.event("ENCOUNTER_END")
    w.event("PLAYER_REGEN_DISABLED")
    assertEqual(w.text(), "0:00")
    w.run(2.1)
    w.event("PLAYER_ENTERING_WORLD", false, false) -- zoned, still fighting
    w.run(1)
    assertEqual(w.text(), "0:03")
    timerDone(w)
  end)

  test("6.4b: a setting changed while moving things redraws the sample", function()
    local w = timerWorld()
    MRF.Preview.Enter()
    MRF.Preview.Select("combatTimer")
    local sample = MRF.Preview.GetAnchorFrame("combatTimer").samples[1]
    assertEqual(sample.label:GetText(), "1:23")
    MRF.Profile.SetOverride("qol.combatTimerTenths", true)
    assertEqual(sample.label:GetText(), "1:23.0")
    MRF.Preview.Exit()
    timerDone(w)
  end)

  test("6.4b: both displays have sizes in Move on screen for icon size, text size and text side", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Preview.Enter()
    for id, prefix in pairs({ battleRes = "qol.battleRes", combatTimer = "qol.combatTimer" }) do
      local af = MRF.Preview.GetAnchorFrame(id)
      MRF.Preview.Select(id)
      if MRF.Preview.GetOpenSizesId() ~= id then _G.RoomFortyMoveBar.sizesBtn:Fire("OnClick") end
      local pop = _G.RoomFortyMoveSizes
      assertEqual(pop.rows[1].lbl:GetText(), "Icon size")
      assertEqual(pop.rows[2].lbl:GetText(), "Text size")
      assertEqual(pop.rows[3].lbl:GetText(), "The text goes")
      local sample = af.samples[1]
      local size = MRF.Profile.Get(prefix .. "Size")
      assertEqual(sample.icon:GetWidth(), size)
      for _, side in ipairs({ "LEFT", "TOP", "BOTTOM", "RIGHT" }) do
        pop.rows[3].dropdown._onChange(side)
        local l, t = sample:GetLeft(), sample:GetTop()
        local textL, textT = sample.text:GetLeft(), sample.text:GetTop()
        if side == "RIGHT" then assertTrue(textL >= l + size, id .. " right") end
        if side == "LEFT" then assertEqual(textL, l, id .. " left") end
        if side == "TOP" then assertEqual(textT, t, id .. " above") end
        if side == "BOTTOM" then assertTrue(textT <= t - size, id .. " below") end
        assertEqual(af:GetWidth(), sample:GetWidth(), id .. " stage follows the size")
        assertEqual(af:GetHeight(), sample:GetHeight(), id)
      end
      MRF.Profile.SetOverride(prefix .. "Size", 60)
      MRF.FireCallback("PROFILE_CHANGED")
      assertEqual(sample.icon:GetWidth(), 60)
    end
    MRF.Preview.Exit()
    MRF.Profile.ResetActiveProfileOverrides()
  end)

  test("6.4b: at their default spots the notice, battle res, timer and pace cover nothing at common UI sizes", function()
    MRF.Profile.ResetActiveProfileOverrides()
    MRF.Preview.Enter()

    -- The rectangles each Preview group covers, relative to its anchored corner.
    local function box(l, t, w, h) return { l = l, r = l + w, t = t, b = t - h } end
    local groups, previewKeys = {}, {}
    for _, def in ipairs(MRF.Preview.GetAnchorConfigs()) do
      local af = MRF.Preview.GetAnchorFrame(def.id)
      if not def.id:match("^probe") then
        previewKeys[def.anchorKey] = true
        local rect = MRF.Mover.GetHudAnchorRect(def.anchorKey) or def
        local width, height = af:GetWidth(), af:GetHeight()
        local boxes = { box(0, 0, width, height) }
        local parts = { af.tag }
        for i = 1, #(af.samples or {}) do parts[#parts + 1] = af.samples[i] end
        for _, part in pairs(parts) do
          local under = (def.id == "icons" and part ~= af.tag) and 18 or 0 -- the name below the icon
          boxes[#boxes + 1] = box(part:GetLeft() - af:GetLeft(), part:GetTop() - af:GetTop(),
            part:GetWidth(), part:GetHeight() + under)
        end
        if def.id == "notice" then -- the widest a notice can get, about its centre
          boxes[#boxes + 1] = box(width / 2 - 380, 0, 760, height)
        end
        groups[#groups + 1] = { id = def.id, default = rect.default, boxes = boxes, w = width, h = height }
      end
    end
    for _, key in ipairs(MRF.Mover.GetRegisteredKeys()) do
      if not previewKeys[key] and not key:match("^probe") then
        local entry = MRF.Mover.GetAnchorEntry(key)
        local width, height = entry.frame:GetWidth(), entry.frame:GetHeight()
        groups[#groups + 1] = { id = key, default = entry.default, w = width, h = height,
          boxes = { box(0, 0, width, height) } }
      end
    end
    local barWidth = _G.RoomFortyMoveBar:GetWidth()
    MRF.Preview.Exit()

    local others = {}
    for _, g in ipairs(groups) do others[g.id] = true end
    assertTrue(others["break"] and others.ready and others.note, "the break timer, ready check and note")

    local function place(g, W, H, into)
      local d = g.default
      local x, y = d.x, d.y
      if d.relPoint == "LEFT" then x = x - W / 2 end
      if d.relPoint == "TOP" then y = y + H / 2 end
      local left, top = x, y
      if d.point == "TOP" then left = x - g.w / 2 end
      if d.point == "CENTER" then left, top = x - g.w / 2, y + g.h / 2 end
      for _, b in ipairs(g.boxes) do
        into[#into + 1] = { id = g.id, l = left + b.l, r = left + b.r, t = top + b.t, b = top + b.b }
      end
    end

    local ours = { notice = true, battleRes = true, combatTimer = true, pace = true }
    for _, size in ipairs({ { 1229, 768 }, { 1365, 768 }, { 1707, 960 }, { 1920, 1080 }, { 1920, 1200 },
      { 2133, 1200 }, { 1792, 768 }, { 2560, 1440 } }) do
      local W, H = size[1], size[2]
      local rects = { { id = "preview bar", l = -barWidth / 2, r = barWidth / 2, t = H / 2 - 20, b = H / 2 - 64 } }
      for _, g in ipairs(groups) do place(g, W, H, rects) end
      for _, a in ipairs(rects) do
        if ours[a.id] then
          assertTrue(a.l >= -W / 2 and a.r <= W / 2, a.id .. " is on screen at " .. W .. "x" .. H)
          for _, b in ipairs(rects) do
            if a.id ~= b.id then
              local apart = a.r <= b.l or b.r <= a.l or a.t <= b.b or b.t <= a.b
              assertTrue(apart, string.format("%s covers %s at %dx%d", a.id, b.id, W, H))
            end
          end
        end
      end
    end
  end)

  test("Combat Log page: ticking places in the list saves them, and the menu stays open", function()
    MRF.Settings.Open("combatlog")
    local rows = {}
    for _, row in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if row:IsShown() then rows[row.label:GetText()] = row end
    end
    assertTrue(rows["Say it in chat"] ~= nil)
    assertTrue(_G.RoomFortySettingsFrame.pageHead.toggle:GetValue(), "the log's own switch is in the header")
    local row = rows["Record in"]
    local drop = row.dropdown
    assertEqual(drop.label:GetText(), "Mythic Raid, Heroic Raid")
    drop:GetScript("OnClick")(drop)
    assertTrue(drop.menu:IsShown())
    assertFalse(drop.menu.search ~= nil and drop.menu.search:IsShown(), "no search box over the ticks")
    local function line(name)
      for _, r in ipairs(drop.menu._rows) do
        if r:IsShown() and r.text:GetText() == name then return r end
      end
    end
    local function click(name)
      local r = line(name)
      r:GetScript("OnClick")(r)
    end
    assertTrue(line("Mythic Raid").tick:IsShown())
    assertFalse(line("LFR").tick:IsShown())
    click("LFR")
    assertTrue(drop.menu:IsShown(), "still open")
    assertTrue(line("LFR").tick:IsShown())
    click("Mythic Raid")
    assertFalse(line("Mythic Raid").tick:IsShown())
    assertEqual(MRF.Profile.Get("qol.combatLogIn"), "raidHeroic,raidFinder")
    assertEqual(drop.label:GetText(), "Heroic Raid, LFR")
    assertTrue(row.resetBtn:IsShown())
    click("Heroic Raid")
    click("LFR")
    assertEqual(MRF.Profile.Get("qol.combatLogIn"), "")
    assertEqual(drop.label:GetText(), "Nowhere")
    row.resetBtn:GetScript("OnClick")(row.resetBtn)
    assertEqual(MRF.Profile.Get("qol.combatLogIn"), "raidMythic,raidHeroic")
    -- Sound lists open wider than their button; the rows are shared with other kinds.
    MRF.Settings.Open("sound")
    local widths = {}
    for _, r in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if r:IsShown() and r.dropdown:IsShown() then
        r.dropdown:GetScript("OnClick")(r.dropdown)
        widths[r.label:GetText()] = r.dropdown.menu:GetWidth()
        MRF.Widgets.CloseAllDropdowns()
      end
    end
    assertEqual(widths["Warning sound"], 300)
    assertEqual(widths["Play ours on"], 218)
    -- A choice saved under an old name shows today's.
    _G.RoomForty_SoundPack = { format = 1, voice = {}, alerts = { { "Siren", "Warning", "Alerts\\siren.ogg" } } }
    MRF.Profile.SetOverride("audio.warnSound", "Toolkit: Siren")
    MRF.Settings.Open("sound")
    local shown
    for _, r in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if r:IsShown() and r.label:GetText() == "Warning sound" then shown = r.dropdown.label:GetText() end
    end
    _G.RoomForty_SoundPack = nil
    MRF.Profile.ResetToGuildDefault("audio.warnSound")
    assertEqual(shown, "|cffe8b450Siren -Toolkit|r")
    -- The same row on another page is a list with one choice again.
    MRF.Settings.Open("fonts")
    for _, r in ipairs(_G.RoomFortySettingsFrame.rowPool) do
      if r:IsShown() and r.label:GetText() == "Outline on screen" then
        r.dropdown:GetScript("OnClick")(r.dropdown)
        assertFalse(r.dropdown.menu._rows[1].box:IsShown())
        r.dropdown.menu._rows[1]:GetScript("OnClick")(r.dropdown.menu._rows[1])
        assertFalse(r.dropdown.menu:IsShown())
        MRF.Profile.ResetToGuildDefault("core.fontOutline")
      end
    end
  end)

  test("6.4b: a group that errors reports once and leaves the rest working", function()
    local errors, realError = {}, MRF.PrintError
    MRF.PrintError = function(msg) errors[#errors + 1] = msg end
    local function boom() error("boom") end
    MRF.Preview.RegisterGroup({
      id = "broken", label = "Broken", anchorKey = "probeBroken", width = 10, height = 10, savePoint = "TOPLEFT",
      default = { point = "TOPLEFT", relPoint = "CENTER", x = 0, y = 0 }, rows = {},
      build = boom, layout = boom, update = boom,
    })
    MRF.Preview.Enter()
    for _, def in ipairs(MRF.Preview.GetAnchorConfigs()) do
      assertTrue(MRF.Preview.GetAnchorFrame(def.id) ~= nil, def.id .. " must still be built")
    end
    assertTrue(MRF.Preview.GetAnchorFrame("bars"):IsShown())
    MRF.Preview.Exit()
    MRF.Preview.Enter()
    MRF.Preview.Exit()
    assertEqual(#errors, 1)
    MRF.PrintError = realError
    local list = MRF.Preview.GetAnchorConfigs()
    list[#list] = nil -- keep the broken group out of the later tests
  end)

  test("6.4b: RegisterGroup refuses an incomplete group, and a bad one can't leave Move on screen half open", function()
    local function def(id, without, extra)
      local d = {
        id = id, label = id, anchorKey = id, width = 10, height = 10, savePoint = "TOPLEFT",
        default = { point = "TOPLEFT", relPoint = "CENTER", x = 0, y = 0 }, rows = {},
        build = function() end, layout = function() end,
      }
      if without then d[without] = nil end
      for k, v in pairs(extra or {}) do d[k] = v end
      return d
    end
    local count = #MRF.Preview.GetAnchorConfigs()
    for _, field in ipairs({ "id", "label", "anchorKey", "default", "rows", "build", "layout" }) do
      assertFalse(MRF.Preview.RegisterGroup(def("probePartial", field)), "without " .. field)
    end
    assertEqual(#MRF.Preview.GetAnchorConfigs(), count)
    local errors, realError = {}, MRF.PrintError
    MRF.PrintError = function(msg) errors[#errors + 1] = msg end
    local entered = 0
    local owner = {}
    MRF.RegisterCallback("PREVIEW_ENTERED", owner, function() entered = entered + 1 end)
    -- No size: its stage cannot even be made. A layout that answers nonsense fails the box.
    assertTrue(MRF.Preview.RegisterGroup(def("probeNoSize", "width")))
    assertTrue(MRF.Preview.RegisterGroup(def("probeBadLayout", nil, { layout = function() return "x", 0, 1, 1 end })))
    assertTrue(MRF.Preview.RegisterGroup(def("probeAfter")))
    for round = 1, 2 do
      assertTrue(MRF.Preview.Enter())
      assertEqual(entered, round)
      assertEqual(MRF.Preview.GetAnchorFrame("probeNoSize"), nil)
      local stray = _G.RoomFortyPreviewAnchor_probeNoSize
      assertFalse(stray:IsShown(), "no half-made anchor on screen")
      assertTrue(MRF.Preview.GetAnchorFrame("probeAfter"):IsShown(), "later groups still open")
      MRF.Preview.Exit()
      assertFalse(MRF.Preview.GetAnchorFrame("probeAfter"):IsShown())
    end
    assertEqual(#errors, 2, "each bad group reports once")
    MRF.PrintError = realError
    MRF.UnregisterCallback("PREVIEW_ENTERED", owner)
    local list = MRF.Preview.GetAnchorConfigs()
    for _ = 1, 3 do list[#list] = nil end
  end)

  test("raid note follows a profile switch and Reset Overrides", function()
    MRF.Profile.ResetActiveProfileOverrides()
    local before = MRF.Profile.GetActiveProfileName()
    MRF.Profile.CreateProfile("Quiet")
    MRF.Profile.SetOverride("note.enabled", false)
    MRF.Profile.SelectProfile(before)
    local note = MRem.Display.GetNoteAnchor()
    assertTrue(note:IsShown(), "on in this profile")
    MRF.Profile.SelectProfile("Quiet")
    assertFalse(note:IsShown(), "off in this profile")
    MRF.Profile.ResetActiveProfileOverrides()
    assertTrue(note:IsShown(), "Reset Overrides turns it back on")
    MRF.Profile.SelectProfile(before)
    MRF.Profile.DeleteProfile("Quiet")
  end)
end
