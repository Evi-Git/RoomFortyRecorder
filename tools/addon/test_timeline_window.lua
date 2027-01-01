-- The /tk timeline window.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local pressEscape = t.pressEscape

return function(env)
  local MRF, MRem, timelineFramesAtLoad = env.RF, env.Rem, env.timelineFramesAtLoad

  -- ---- 6.1b part b: the /tk timeline window ----------------------------------
  do
    local Window, Canvas, E = MRem.TimelineWindow, MRem.TimelineCanvas, MRem.Engine
    local TM = MRem.TimelineModel

    local function near(a, b, msg)
      assertTrue(a and math.abs(a - b) < 1e-6, string.format("%s: expected %s, got %s", msg or "value", b, tostring(a)))
    end

    local function setUp(data)
      Window.Close()
      _G.RoomFortyDB = nil
      MRF.Profile.Init()
      _G.RoomForty_Data = data
      local state = Window.GetState()
      state.encounterId, state.difficultyId, state.view, state.scrollY = nil, 16, nil, 0
      state.collapsed, state.showHidden = { others = true }, false
      local runtime = E.GetRuntime()
      runtime.encounterId, runtime.difficultyId, runtime.testMode = nil, nil, false
      MRF.EncounterBus.GetState().inEncounter = false
    end

    local function raid()
      return {
        week = "2026-12-15",
        plans = {
          { encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 5,
            rows = { r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" } },
            cds = { c1 = { row = "r1", spellId = 31821, t = 20, timer = "pull", note = "Aura Mastery" } },
            notes = {} },
          { encounterId = 3421, difficultyId = 15, week = "2026-12-15", planRev = 1, bossName = "Named By Plan",
            rows = {}, cds = {}, notes = {} },
        },
        bossTimelines = {
          ["3420-16"] = {
            duration = 330,
            phases = { { n = 1, t = 0, label = "P1" }, { n = 2, t = 120, label = "Intermission" } },
            abilities = { [444001] = { name = "Void Eruption", kind = "raid" } },
            casts = { { 15, 444001, 1 }, { 18, 444001 }, { 60, 444001 } },
          },
        },
      }
    end

    -- 30 raiders' cooldowns and 2000 boss casts.
    local function bigRaid()
      local data = raid()
      local rows, cds, casts, abilities = data.plans[1].rows, data.plans[1].cds, {}, {}
      for i = 1, 30 do
        local name = "Raider" .. i
        rows["x" .. i] = { name = name, realm = "Area 52", key = string.lower(name) .. "-area52", class = "PRIEST" }
        for j = 1, 8 do
          cds["x" .. i .. "-" .. j] = { row = "x" .. i, spellId = 62618, t = j * 40, timer = "pull" }
        end
      end
      for i = 1, 2000 do casts[i] = { i * 0.165, 444001 + (i % 8) } end
      data.bossTimelines["3420-16"].casts, data.bossTimelines["3420-16"].abilities = casts, abilities
      return data
    end

    local function mineOf(entry)
      local _, ui = Window.GetState()
      for _, line in ipairs(ui.model.mine) do
        if line.id == entry then return line end
      end
    end

    local tier, tierCalls
    local function stubJournal()
      tier, tierCalls = 2, 0
      _G.EJ_GetNumTiers = function() return 3 end
      _G.EJ_GetCurrentTier = function() return tier end
      _G.EJ_SelectTier = function(t) tier, tierCalls = t, tierCalls + 1 end
      _G.EJ_GetInstanceByIndex = function(i, isRaid) if i == 1 and isRaid then return 1000 end end
      _G.EJ_GetEncounterInfoByIndex = function(j, instanceId)
        local bosses = tier == 3 and instanceId == 1000 and { { "Journal Boss", 3499 }, { "Journal Second", 3420 } } or {}
        if bosses[j] then return bosses[j][1], "", 1, 1, "", instanceId, bosses[j][2], 5 end
      end
    end

    test("6.1b window: nothing is built before the first open, and it won't open in combat", function()
      setUp(raid())
      assertEqual(timelineFramesAtLoad, 0)
      local _, ui = Window.GetState()
      assertEqual(ui, nil)
      _G.InCombatLockdown = function() return true end
      _G.SlashCmdList.ROOMFORTY("timeline")
      _G.InCombatLockdown = function() return false end
      _G.IsEncounterInProgress = function() return true end
      assertFalse(Window.Open())
      _G.IsEncounterInProgress = nil
      MRF.EncounterBus.GetState().inEncounter = true
      assertFalse(Window.Open())
      MRF.EncounterBus.GetState().inEncounter = false
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertEqual(_G.RoomFortyTimelineFrame, nil)
      assertEqual(select(2, Window.GetState()), nil)
    end)

    test("6.1b window: a journal that breaks halfway still gets its tier back", function()
      setUp(raid())
      stubJournal()
      local walked = 0
      _G.EJ_GetEncounterInfoByIndex = function() walked = walked + 1; error("journal broke") end
      assertTrue(Window.Open(3420, 16))
      assertEqual(walked, 1)
      assertEqual(tierCalls, 2)
      assertEqual(tier, 2)
      Window.Close()
    end)

    test("6.1b window: bosses are planned, then your own, then the journal's, named by plan or journal", function()
      setUp(raid())
      _G.RoomFortyDB.personalReminders = { ["3400-14"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 5, text = "Mine" },
      } } }
      assertEqual(Window.BossName(3499), "Boss 3499", "no journal")
      stubJournal()
      _G.EncounterJournal = { IsShown = function() return true end }
      _G.SlashCmdList.ROOMFORTY("timeline")
      assertTrue(Window.IsOpen())
      assertEqual(tierCalls, 0, "an open journal is left alone")
      Window.Close()
      _G.EncounterJournal = nil
      Window.Open()
      assertEqual(tierCalls, 2)
      assertEqual(tier, 2, "the selected tier is put back")

      local ids = {}
      for _, boss in ipairs(Window.Bosses()) do ids[#ids + 1] = boss.encounterId end
      assertEqual(table.concat(ids, ","), "3420,3421,3400,3499")
      local state, ui = Window.GetState()
      local labels = {}
      for _, option in ipairs(ui.bossDrop._options) do labels[#labels + 1] = option[2] end
      assertEqual(table.concat(labels, ", "), "Journal Second, Named By Plan, Boss 3400 (your lines), Journal Boss (no plan), "
        .. "Practice fight (test plan)")
      assertEqual(state.encounterId, 3420, "the first planned boss")
      assertEqual(state.difficultyId, 16)
      assertEqual(ui.frame.subtitleText:GetText(), "Synced plan")

      Window.SetBoss(3421)
      assertEqual(state.difficultyId, 15, "the difficulty that has a plan")
      Window.SetBoss(3400)
      assertEqual(state.difficultyId, 14, "else the one with your lines")
      ui.diffDrop:SetValue(16)
      assertEqual(state.difficultyId, 16)
      Window.Close()
      Window.Open()
      assertEqual(state.difficultyId, 16, "a picked difficulty is kept, plan or not")

      setUp(raid())
      local runtime = E.GetRuntime()
      runtime.encounterId, runtime.difficultyId = 3421, 15
      Window.Open()
      assertEqual(state.encounterId, 3421, "the boss the engine has loaded")
      assertEqual(state.difficultyId, 15)
    end)

    test("6.1b window: looking around never changes what the engine has loaded", function()
      setUp(raid())
      E.LoadBoss(3420, 16, nil, true)
      local function snapshot()
        local r = E.GetRuntime()
        return { r.encounterId, r.difficultyId, r.plan, r.planSource, r.timeline, r.reminders, r.allLines, r.bossExplicit }
      end
      local before = snapshot()
      local realLoad, loads = E.LoadBoss, 0
      E.LoadBoss = function(...) loads = loads + 1; return realLoad(...) end
      Window.Open()
      for _, boss in ipairs(Window.Bosses()) do
        for difficultyId = 14, 16 do Window.SetBoss(boss.encounterId, difficultyId) end
      end
      _G.SlashCmdList.ROOMFORTY("timeline 3421 15")
      Window.Rebuild()
      E.LoadBoss = realLoad
      assertEqual(loads, 0)
      local after = snapshot()
      for i = 1, 8 do assertEqual(after[i], before[i], "runtime field " .. i) end
      local state = Window.GetState()
      assertEqual(state.encounterId, 3421)
      assertFalse(Window.Command("nonsense"))
      assertEqual(state.encounterId, 3421)
    end)

    test("6.1b window: combat and an encounter close it, and it comes back where it was", function()
      setUp(raid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      ui.zoomInBtn:Fire("OnClick")
      ui.zoomInBtn:Fire("OnClick")
      local pps, from = state.view.pps, state.view.from
      assertTrue(pps > TM.NewView({ width = Canvas.LANES_W, minT = -20, maxT = 345 }).pps)
      Window.Rebuild()
      assertEqual(state.view.pps, pps)
      near(state.view.from, from)
      for _, event in ipairs({ "PLAYER_REGEN_DISABLED", "ENCOUNTER_START" }) do
        assertTrue(ui.frame._events[event])
        ui.frame:Fire("OnEvent", event)
        assertFalse(Window.IsOpen(), event)
        assertTrue(Window.Open())
        assertEqual(state.view.pps, pps)
        near(state.view.from, from)
        assertEqual(state.encounterId, 3420)
      end
      assertTrue(pressEscape())
      assertFalse(Window.IsOpen(), "Escape")
    end)

    test("6.1b window: it redraws for new plan data, your own lines and a spec change, keeping the view", function()
      local data = raid()
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      assertEqual(#ui.model.mine, 1)
      data.plans[1].cds.c2 = { row = "r1", spellId = 642, t = -40, timer = "pull", note = "Early" }
      MRF.FireCallback("PLAN_UPDATED", 3420, 16)
      assertEqual(#ui.model.mine, 2)
      assertEqual(mineOf("cd:c2").prePull, true)
      near(state.view.from, -45, "a fitted view stays fitted")

      TM.ZoomAt(state.view, 400, 4)
      local pps = state.view.pps
      _G.RoomFortyDB.personalReminders = { ["3420-16"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 5, text = "Mine" },
      } } }
      MRF.FireCallback("PERSONAL_CMD", "")
      assertEqual(#ui.model.own, 1)
      assertEqual(state.view.pps, pps)
      local model = ui.model
      ui.frame:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
      assertEqual(ui.model, model, "nothing about you changed")
      _G.UnitName = function() return "Otherpal", "Area52" end
      ui.frame:Fire("OnEvent", "GROUP_ROSTER_UPDATE")
      _G.UnitName = function() return "Tester", "Area52" end
      assertEqual(#ui.model.mine, 0)
      ui.frame:Fire("OnEvent", "ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
      assertEqual(#ui.model.mine, 2)
    end)

    test("6.1b window: what is missing is said in plain words", function()
      local _, ui
      local function open(data, encounterId, difficultyId)
        setUp(data)
        Window.Open(encounterId, difficultyId)
        _, ui = Window.GetState()
        return ui.stateCode
      end
      assertEqual(open(nil, 3420, 16), "noData")
      assertTrue(string.find(ui.empty:GetText(), "Not synced", 1, true) == nil)
      assertTrue(string.find(ui.empty:GetText(), "No synced data", 1, true) ~= nil)
      assertEqual(open({ status = "serverUnsupported" }, 3420, 16), "serverOld")
      assertEqual(open(raid(), 3499, 16), "noPlan")
      assertEqual(#ui.layout.rows, 0)
      assertTrue(string.find(ui.empty:GetText(), "No plan", 1, true) ~= nil)
      assertEqual(open(raid(), 3421, 15), "noTimeline")
      assertEqual(ui.empty:GetText(), "")
      assertTrue(string.find(ui.status:GetText(), "timeline", 1, true) ~= nil)
      assertEqual(open(raid(), 3420, 16), nil)
      assertEqual(ui.status:GetText(), "")

      -- Your own lines still show with no plan, on a plain ruler.
      setUp(raid())
      _G.RoomFortyDB.personalReminders = { ["3499-16"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = 5, text = "Mine" },
      } } }
      Window.Open(3499, 16)
      _, ui = Window.GetState()
      assertEqual(ui.stateCode, "noPlan")
      assertEqual(#ui.layout.rows, 3)
      assertTrue(ui.marks > 10)
    end)

    test("6.1b window: wheel zooms at the pointer, right-drag pans, headers fold, hover explains", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      local mouse, at = ui.mouse, { 0, 0 }
      local realTooltip, said = _G.GameTooltip, {}
      _G.GameTooltip = {
        SetOwner = function() said = {} end, AddLine = function(_, text) said[#said + 1] = text end,
        Show = function() end, Hide = function() said = {} end,
        IsOwned = function() return true end,
      }
      _G.GetCursorPosition = function() return at[1], at[2] end
      local function pointAt(x, y)
        at[1], at[2] = mouse:GetLeft() + x, mouse:GetTop() - y
      end

      pointAt(Canvas.NAMES_W + 454, 100)
      local under = TM.XToTime(state.view, 454)
      local fitted = state.view.pps
      mouse:Fire("OnMouseWheel", 1)
      assertTrue(state.view.pps > fitted)
      near(TM.XToTime(state.view, 454), under)
      assertEqual(ui.layout.pps, state.view.pps)

      state.collapsed.others = false
      ui.stale = true
      pointAt(20, 100) -- over the names the wheel scrolls
      mouse:Fire("OnMouseWheel", -1)
      assertEqual(state.scrollY, 56)
      _G.IsShiftKeyDown = function() return true end
      pointAt(Canvas.NAMES_W + 100, 100)
      mouse:Fire("OnMouseWheel", -1)
      assertEqual(state.scrollY, 112)
      for _ = 1, 60 do mouse:Fire("OnMouseWheel", -1) end
      assertEqual(state.scrollY, ui.layout.height - Window.VIEW_H, "no further than the last row")
      for _ = 1, 60 do mouse:Fire("OnMouseWheel", 1) end
      assertEqual(state.scrollY, 0)
      _G.IsShiftKeyDown = nil

      pointAt(20, 10) -- the "Boss mechanics" header
      local height = ui.layout.height
      mouse:Fire("OnMouseDown", "LeftButton")
      assertTrue(state.collapsed.boss)
      assertTrue(ui.layout.height < height)
      mouse:Fire("OnMouseDown", "LeftButton")
      assertEqual(ui.layout.height, height)

      _G.IsMouseButtonDown = function() return true end
      pointAt(700, 100)
      local from = state.view.from + 100 / state.view.pps
      state.view.from = from
      mouse:Fire("OnEnter")
      mouse:Fire("OnMouseDown", "RightButton")
      pointAt(750, 100)
      mouse:Fire("OnUpdate")
      near(state.view.from, from - 50 / state.view.pps)
      mouse:Fire("OnMouseUp", "RightButton")
      assertTrue(ui.cursor:IsShown())
      assertTrue(ui.cursorTime:GetText() ~= "")

      TM.Fit(state.view)
      ui.stale = true
      mouse:Fire("OnMouseWheel", 1)
      mouse:Fire("OnUpdate")
      local mine
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "lines" and row.key == "mine" then mine = row end
      end
      pointAt(Canvas.NAMES_W + TM.TimeToX(state.view, 20) + 5, mine.y - state.scrollY + 10)
      mouse:Fire("OnUpdate")
      assertEqual(said[1], "Aura Mastery")
      assertTrue(string.find(table.concat(said, "\n"), "For: you", 1, true) ~= nil)
      pointAt(Canvas.NAMES_W + 700, 3)
      mouse:Fire("OnUpdate")
      assertEqual(#said, 0, "nothing under the pointer")
      mouse:Fire("OnLeave")
      assertEqual(mouse:GetScript("OnUpdate"), nil, "no work once the pointer is away")
      assertFalse(ui.cursor:IsShown())

      _G.GameTooltip = realTooltip
      _G.GetCursorPosition, _G.IsMouseButtonDown = nil, nil
    end)

    test("6.1b window: 2000 casts and 30 raiders stay cheap to draw, and regions are reused", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      state.collapsed.others = false
      Window.Rebuild()
      assertTrue(ui.marks < 2500, "fitted: " .. ui.marks)
      TM.ZoomAt(state.view, 0, 1000)
      Window.Rebuild()
      assertEqual(state.view.pps, 40)
      assertTrue(ui.marks < 800, "closest zoom: " .. ui.marks)

      TM.Fit(state.view)
      Window.Rebuild()
      local created = ui.renderer.Created()
      for _ = 1, 10 do Window.Rebuild() end
      assertEqual(ui.renderer.Created(), created)

      state.collapsed = { boss = true, mine = true, own = true, others = true }
      Window.Rebuild()
      local shown = 0
      for _, surface in ipairs(ui.renderer.surfaces) do
        for name, pool in pairs(surface.pools) do
          for _, region in ipairs(pool.items) do
            if region:IsShown() then
              shown = shown + 1
            elseif name == "text" then
              assertEqual(region:GetText(), "", "a spare label keeps no text")
            else
              assertEqual(region._tex, nil, "a spare texture keeps no file")
            end
          end
        end
      end
      assertEqual(shown, ui.marks)
      assertEqual(ui.renderer.Created(), created)
      Window.Close()
    end)

    local function regions(surfaceIndex, pool)
      local _, ui = Window.GetState()
      local p, out = ui.renderer.surfaces[surfaceIndex].pools[pool], {}
      for _, region in ipairs(p and p.items or {}) do
        if region:IsShown() then out[#out + 1] = region end
      end
      return out
    end
    local NAMES, LANES, RULER = 1, 2, 3
    local function regionAt(surfaceIndex, pool, x, y)
      for _, region in ipairs(regions(surfaceIndex, pool)) do
        local point = region._points[1]
        if math.abs(point.x - x) < 1e-6 and math.abs(point.y + y) < 1e-6 then return region end
      end
      error(string.format("no %s at %s, %s", pool, x, y))
    end

    test("6.1c window: what a cast lasts is a lighter bar after it, its ticks only zoomed in", function()
      local data = bigRaid()
      local ticks = { 21, 22, 23, 24, 25, 26 }
      data.bossTimelines["3420-16"].casts = {
        { 18, 444001, 1 }, { 20, 444001, 0, { e = 26, ticks = ticks } }, { 40, 444001, 0, { e = 43 } }, { 60, 444001 },
      }
      data.bossTimelines["3420-16"].abilities = { [444001] = { name = "Void Eruption", kind = "raid" } }
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      state.view.pps, state.view.from, state.scrollY = 10, 10, 0
      Window.Rebuild()
      local y
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "ability" then y = row.y + 6 end
      end
      local cast, rest = regionAt(LANES, "bar", 80, y), regionAt(LANES, "bar", 100, y)
      assertEqual(cast._w, 20)
      assertEqual(rest._w, 60)
      assertTrue(rest._alpha < cast._alpha / 2, "lighter than the cast")
      -- No cast time: a mark where it lands, the rest behind it.
      assertEqual(regionAt(LANES, "bar", 300, y)._w, 2)
      assertEqual(regionAt(LANES, "bar", 302, y)._w, 28)
      assertEqual(regionAt(LANES, "bar", 500, y)._w, 2)
      assertEqual(#regions(LANES, "bar"), 5, "a hit has nothing behind it")
      assertEqual(#regions(LANES, "hit"), 6)
      for _, t in ipairs(ticks) do regionAt(LANES, "hit", (t - 10) * 10, y) end

      -- Ticks 5 px apart are a smear: the bar alone. And only the ones in view.
      state.view.pps = 5
      Window.Rebuild()
      assertEqual(#regions(LANES, "hit"), 0)
      assertEqual(#regions(LANES, "bar"), 5)
      state.view.pps, state.view.from = 40, 23.5
      Window.Rebuild()
      assertEqual(#regions(LANES, "hit"), 3)
      Window.Close()
    end)

    test("6.1b window: zoomed, panned and scrolled, everything lands where the maths says", function()
      local data = bigRaid()
      data.bossTimelines["3420-16"].casts = { { 15, 444001, 1 }, { 18, 444001 }, { 130, 444001 } }
      data.bossTimelines["3420-16"].abilities = { [444001] = { name = "Void Eruption", kind = "raid" } }
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      state.collapsed.others = false
      state.view.pps, state.view.from, state.scrollY = 10, 100, 30
      Window.Rebuild()
      assertEqual(state.view.pps, 10)
      near(state.view.from, 100)
      assertEqual(state.scrollY, 30)

      local ability, lane
      for _, row in ipairs(ui.layout.rows) do
        if row.kind == "ability" then ability = row end
        if row.kind == "lines" and row.key == "others" and not lane then lane = row end
      end
      local bar = regionAt(LANES, "bar", 300, ability.y + 6 - 30)
      assertEqual(bar._h, 16)
      regionAt(LANES, "chipEdge", 600, lane.y + 3 - 30)
      regionAt(LANES, "tail", 600, lane.y + 6 - 30)
      regionAt(LANES, "phaseLine", 199, 0)
      regionAt(RULER, "badge", 200, 3)
      local band = regionAt(LANES, "band", 200, 0)
      assertEqual(band._w, 708)
      assertEqual(band._h, Window.VIEW_H)

      state.view.from = -10
      Window.Rebuild()
      local prePull = regionAt(LANES, "band", 0, 0)
      assertEqual(prePull._w, 100)
      regionAt(LANES, "phaseLine", 100, 0) -- the pull

      -- Zoomed in on an early line, the shade still starts at the left edge.
      _G.RoomFortyDB.personalReminders = { ["3420-16"] = { custom = {
        { id = "own:1:1", kind = "reminder", source = "added", at = 1, baseRev = 0, t = -30, text = "Early" },
      } } }
      state.view.pps, state.view.from = 40, -30
      Window.Rebuild()
      near(state.view.from, -30)
      prePull = regionAt(LANES, "band", 0, 0)
      assertEqual(prePull._w, 908)
    end)

    test("6.1b window: with no boss it stays empty, also when an untagged paste is waiting (#312 A2)", function()
      setUp(nil)
      _G.RoomFortyDB.personalReminders = { ["0-16"] = { custom = {
        { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 0, t = 5, text = "Pasted" },
      } } }
      Window.Command("0")
      assertFalse(Window.IsOpen(), "0 is no boss")
      local bosses = Window.Bosses
      Window.Bosses = function() return {} end -- nothing in the journal either
      Window.Open(0)
      Window.Bosses = bosses
      local state, ui = Window.GetState()
      assertEqual(state.encounterId, nil)
      Window.SetBoss(0)
      assertEqual(state.encounterId, nil)
      assertEqual(#ui.model.own + #ui.model.mine + #ui.model.others, 0)
      assertEqual(#ui.layout.rows, 0)
      assertTrue(ui.model.bossKey ~= "0-16")
      Window.SetBoss(nil, 15)
      assertEqual(state.difficultyId, 15, "the list and the window agree")
    end)

    test("6.1b window: a reused region carries nothing over from the draw before", function()
      setUp(raid())
      local function own(id, t, more)
        local e = { id = id, kind = "reminder", source = "added", at = 1, baseRev = 0, t = t, timer = "pull", spellId = 31821, text = id }
        for k, v in pairs(more or {}) do e[k] = v end
        return e
      end
      _G.RoomFortyDB.personalReminders = {
        ["3499-16"] = { custom = {
          own("own:1:1", 5, { muted = true }), own("own:1:2", 50), own("own:1:3", 250, { hidden = true }),
        } },
        ["0-16"] = { custom = { own("paste:1:1", 300, { source = "paste", edited = true }) } },
      }
      Window.Open(3499, 16)
      local state, ui = Window.GetState()
      state.showHidden = true
      Window.Rebuild()
      local function count(pool, test)
        local n = 0
        for _, region in ipairs(regions(LANES, pool)) do
          if test(region) then n = n + 1 end
        end
        return n
      end
      local function redTail(r) return math.abs(r._colorTex[1] - 248 / 255) < 1e-6 end
      assertEqual(count("icon", function(r) return r._desaturated end), 1)
      assertTrue(count("icon", function(r) return r._alpha < 1 end) >= 2, "muted and hidden")
      assertEqual(count("strip", function() return true end), 2, "edited and shared")
      assertTrue(count("tail", redTail) > 0, "used again too soon")
      local created = ui.renderer.Created()

      _G.RoomFortyDB.personalReminders = { ["3499-16"] = { custom = {
        own("own:2:1", 5), own("own:2:2", 200), own("own:2:3", 400), own("own:2:4", 600),
      } } }
      state.showHidden = false
      MRF.FireCallback("PERSONAL_CMD", "")
      assertEqual(#regions(LANES, "icon"), 4)
      assertEqual(count("icon", function(r) return r._desaturated ~= false or r._alpha ~= 1 end), 0)
      assertEqual(count("chipEdge", function(r) return r._alpha ~= 1 end), 0)
      assertEqual(#regions(LANES, "strip"), 0)
      assertEqual(count("tail", redTail), 0)
      assertEqual(count("tail", function(r) return math.abs(r._colorTex[4] - 0.11) > 1e-6 or r._alpha ~= 1 end), 0)
      assertEqual(ui.renderer.Created(), created)
    end)

    test("6.1b window: another boss or difficulty starts fitted and at the top", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state = Window.GetState()
      for _, switch in ipairs({ { 3421, 15 }, { 3420, 16 }, { 3420, 14 } }) do
        state.view.pps, state.view.from, state.scrollY = 12, 80, 30
        state.collapsed.others = false
        Window.SetBoss(switch[1], switch[2])
        assertTrue(state.view.pps ~= 12, "view reset")
        near(state.view.from, state.view.minT)
        assertEqual(state.scrollY, 0)
      end
    end)

    test("6.1b window: LFR can be picked, and is the last resort for a new boss", function()
      local data = raid()
      data.plans[3] = { encounterId = 3422, difficultyId = 17, week = "2026-12-15", planRev = 1, rows = {}, cds = {}, notes = {} }
      data.plans[4] = { encounterId = 3423, difficultyId = 17, week = "2026-12-15", planRev = 1, rows = {}, cds = {}, notes = {} }
      data.plans[5] = { encounterId = 3423, difficultyId = 14, week = "2026-12-15", planRev = 1, rows = {}, cds = {}, notes = {} }
      setUp(data)
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      assertEqual(ui.diffDrop._options[1][2], "LFR")
      Window.SetBoss(3422)
      assertEqual(state.difficultyId, 17)
      Window.SetBoss(3420, 16)
      Window.SetBoss(3423)
      assertEqual(state.difficultyId, 14, "a harder plan first")
      assertTrue(Window.Command("3420 17"))
      assertEqual(state.difficultyId, 17)
    end)

    test("6.1b window: right-drag keeps going outside and ends when released there; the pointer is scaled", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      local mouse, at, held = ui.mouse, { 0, 0 }, true
      _G.GetCursorPosition = function() return at[1], at[2] end
      _G.IsMouseButtonDown = function() return held end
      local function pointAt(x, y, scale)
        at[1], at[2] = (mouse:GetLeft() + x) * (scale or 1), (mouse:GetTop() - y) * (scale or 1)
      end

      mouse:SetScale(0.5)
      pointAt(Canvas.NAMES_W + 454, 100, 0.5)
      local under, fitted = TM.XToTime(state.view, 454), state.view.pps
      mouse:Fire("OnMouseWheel", 1)
      assertTrue(state.view.pps > fitted, "over the lanes, so it zooms")
      near(TM.XToTime(state.view, 454), under)
      mouse:SetScale(1)

      pointAt(700, 100)
      state.view.pps, state.view.from = 10, 60
      mouse:Fire("OnEnter")
      mouse:Fire("OnMouseDown", "RightButton")
      mouse:Fire("OnLeave")
      assertTrue(mouse:GetScript("OnUpdate") ~= nil, "still dragging")
      pointAt(-200, -50)
      mouse:Fire("OnUpdate")
      local dragged = state.view.from
      assertTrue(dragged > 60)
      held = false
      pointAt(400, 100)
      mouse:Fire("OnUpdate")
      near(state.view.from, dragged, "released: no more panning")
      assertEqual(mouse:GetScript("OnUpdate"), nil)
      _G.GetCursorPosition, _G.IsMouseButtonDown = nil, nil
    end)

    test("6.1b window: clearing pushed or pasted notes redraws, and it listens for what changes you", function()
      setUp(raid())
      Window.Open(3420, 16)
      local _, ui = Window.GetState()
      for _, event in ipairs({ "PLAYER_REGEN_DISABLED", "ENCOUNTER_START", "GROUP_ROSTER_UPDATE",
        "ACTIVE_PLAYER_SPECIALIZATION_CHANGED" }) do
        assertTrue(ui.frame._events[event], event)
      end
      for _, event in ipairs({ "CLEAR_LIVE_PUSH", "CLEAR_PASTED_NOTES" }) do
        local model = ui.model
        MRF.FireCallback(event, "")
        assertTrue(ui.model ~= model, event)
      end
    end)

    test("6.1b window: it comes to the front, stops a header drag on close, and leaves others' tooltips", function()
      setUp(raid())
      Window.Open(3420, 16)
      local _, ui = Window.GetState()
      assertTrue(ui.frame._toplevel)
      local raised = ui.frame._raised or 0
      assertTrue(raised > 0)
      ui.frame.header:Fire("OnDragStart")
      assertTrue(ui.frame._moving)
      Window.Close()
      assertFalse(ui.frame._moving)

      Window.Open()
      local realTooltip, hidden, owner = _G.GameTooltip, 0, nil
      _G.GameTooltip = {
        SetOwner = function(_, o) owner = o end, AddLine = function() end, Show = function() end,
        Hide = function() hidden = hidden + 1 end, IsOwned = function(_, o) return owner == o end,
      }
      owner = ui.frame -- someone else's
      ui.mouse:Fire("OnEnter")
      ui.mouse:Fire("OnLeave")
      assertEqual(hidden, 0)
      owner = ui.mouse
      ui.mouse:Fire("OnLeave")
      assertEqual(hidden, 1)
      _G.GameTooltip = realTooltip
    end)

    -- Drag the corner until the window is `w` by `h`, as the game does it.
    local function resize(ui, w, h)
      ui.grip:Fire("OnMouseDown", "LeftButton")
      assertEqual(ui.frame._sizing, "BOTTOMRIGHT")
      ui.frame:SetSize(w, h)
      ui.frame:Fire("OnSizeChanged", w, h)
      ui.grip:Fire("OnMouseUp", "LeftButton")
    end

    test("timeline: dragging the corner resizes every part, and the size is kept", function()
      setUp(bigRaid())
      Window.Open(3420, 16)
      local state, ui = Window.GetState()
      local w = MRem.TimelineEdit.Frames()
      assertEqual(ui.frame:GetWidth() .. "x" .. ui.frame:GetHeight(), "1160x660")
      assertEqual(state.view.width, Canvas.LANES_W)
      assertEqual(ui.viewH, Window.VIEW_H)
      assertEqual(table.concat(ui.frame._bounds, ","), "1066,500," .. ui.maxW .. "," .. ui.maxH)
      state.collapsed = { others = false }
      Window.Rebuild()
      state.scrollY = 99999
      Window.Rebuild()
      assertTrue(state.scrollY > 0)
      resize(ui, 1360, 760)
      assertEqual(state.view.width, Canvas.LANES_W + 200)
      near(state.view.pps, state.view.width / (state.view.maxT - state.view.minT), "a fitted view fills the new width")
      assertEqual(ui.viewH, Window.VIEW_H + 100)
      assertEqual(state.scrollY, ui.layout.height - ui.viewH, "no gap under the last row")
      local p = ui.parts
      assertEqual(p.lanesClip:GetWidth() .. "x" .. p.lanesClip:GetHeight(), Canvas.LANES_W + 200 .. "x" .. ui.viewH)
      assertEqual(p.namesClip:GetHeight(), ui.viewH)
      assertEqual(p.rulerClip:GetWidth(), Canvas.LANES_W + 200)
      assertEqual(p.ruler:GetWidth(), Canvas.LANES_W + 200)
      assertEqual(p.toolbar:GetWidth(), 1356)
      assertEqual(p.footer:GetWidth(), 1356)
      assertEqual(p.footer._points[1].y, -(760 - 38 - 4 - 36), "the footer stays at the bottom")
      assertEqual(ui.mouse:GetWidth() .. "x" .. ui.mouse:GetHeight(), "1356x" .. ui.viewH)
      assertEqual(ui.cursor:GetHeight(), ui.viewH)
      assertEqual(w.guide:GetHeight(), ui.viewH)
      assertEqual(w.headLine:GetHeight(), ui.viewH)
      assertEqual(w.strip:GetWidth(), 1356 - 216)
      -- Zoomed in, the times on the left stay put.
      ui.zoomInBtn:Fire("OnClick"); ui.zoomInBtn:Fire("OnClick")
      local pps, from = state.view.pps, state.view.from
      resize(ui, 1200, 600)
      near(state.view.pps, pps); near(state.view.from, from)
      -- Kept for the next time, also after a /reload.
      assertEqual(_G.RoomFortyDB.timelineWindow.w .. "x" .. _G.RoomFortyDB.timelineWindow.h, "1200x600")
      Window.Close()
      ui.frame:SetSize(1160, 660)
      Window.Open()
      assertEqual(ui.frame:GetWidth() .. "x" .. ui.frame:GetHeight(), "1200x600")
      assertEqual(ui.viewH, Window.VIEW_H - 60)
      -- A double-click brings the usual size back.
      -- Dragged out of the way, `/tk timeline` brings it back.
      ui.frame.header:Fire("OnDragStart")
      ui.frame:ClearAllPoints(); ui.frame:SetPoint("CENTER", _G.UIParent, "CENTER", 3000, 0)
      ui.frame.header:Fire("OnDragStop")
      Window.Open()
      assertEqual(#ui.frame._points, 1)
      assertEqual(ui.frame._points[1].x, 0)
      ui.grip:Fire("OnDoubleClick")
      assertEqual(ui.frame:GetWidth() .. "x" .. ui.frame:GetHeight(), "1160x660")
      assertEqual(ui.viewH, Window.VIEW_H)
      assertEqual(_G.RoomFortyDB.timelineWindow, nil)
    end)

    test("timeline: a saved size never leaves the screen or gets too small, and closing ends a resize", function()
      setUp(raid())
      Window.Open(3420, 16)
      local _, ui = Window.GetState()
      for _, case in ipairs({ { w = 99999, h = 99999 }, { w = 5, h = 5 }, { w = "x" }, "broken" }) do
        _G.RoomFortyDB.timelineWindow = case
        Window.Close(); Window.Open()
        local w, h = ui.frame:GetWidth(), ui.frame:GetHeight()
        assertTrue(w >= 1066 and w <= ui.maxW and h >= 500 and h <= ui.maxH, w .. "x" .. h)
      end
      assertEqual(table.concat({ Window.MaxSize(1920, 1080, 1) }, "x"), "1881x1036")
      assertEqual(table.concat({ Window.MaxSize(800, 600, 0.5) }, "x"), "1568x1152")
      _G.RoomFortyDB.timelineWindow = nil
      ui.grip:Fire("OnMouseDown", "LeftButton")
      ui.frame:SetSize(1200, 700)
      ui.frame:Fire("OnSizeChanged", 1200, 700)
      ui.frame:Fire("OnEvent", "PLAYER_REGEN_DISABLED")
      assertFalse(Window.IsOpen())
      assertEqual(_G.RoomFortyDB.timelineWindow.w, 1200)
      assertFalse(ui.sizing)
      -- The smallest window still has room for the speed beside Simulate.
      local parts = MRem.TimelineEdit.Frames()
      assertTrue(1066 - 4 - 8 - parts.simBtn:GetWidth() - 4 - parts.speedDrop:GetWidth()
        >= parts.orphanBtn:GetLeft() - ui.parts.toolbar:GetLeft() + parts.orphanBtn:GetWidth())
      parts.speedDrop:SetValue(5)
      assertEqual(E.GetSimSpeed(), 5)
      parts.speedDrop:SetValue(1)
      -- The corner's tooltip goes with the window, someone else's doesn't.
      local realTip, owner, hidden = _G.GameTooltip, nil, 0
      _G.GameTooltip = { SetOwner = function(_, o) owner = o end, AddLine = function() end, Show = function() end,
        Hide = function() hidden = hidden + 1 end, IsOwned = function(_, o) return owner == o end }
      ui.grip:Fire("OnEnter"); ui.grip:Fire("OnHide")
      owner = "other"; ui.grip:Fire("OnHide")
      _G.GameTooltip = realTip
      assertEqual(hidden, 1)
      -- The leftover edits' list ends where its button does, inside the smallest window.
      local w = MRem.TimelineEdit.Frames()
      local at, btn = w.orphans._points[1], w.orphanBtn
      assertEqual(at.point .. " " .. at.relPoint, "TOPRIGHT BOTTOMRIGHT")
      assertTrue(at.relTo == btn)
      local right = btn:GetLeft() - ui.parts.toolbar:GetLeft() + btn:GetWidth()
      assertTrue(right <= 1066 - 4)
      assertTrue(right - w.orphans:GetWidth() >= 0)
    end)

    test("timeline: /tk timeline test shows a made-up fight with every kind of line", function()
      setUp(nil) -- also with nothing synced
      _G.SlashCmdList.ROOMFORTY("timeline test")
      local state, ui = Window.GetState()
      assertTrue(MRem.TimelinePractice.Is(state.encounterId))
      assertEqual(ui.message, nil)
      assertEqual(ui.bossDrop.label:GetText(), "Practice fight (test plan)")
      local styles, clash, moved, hidden = {}, false, false, 0
      for _, line in ipairs(ui.model.mine) do
        styles[line.displayType or "default"] = true
        moved = moved or line.edited == true and not line.hidden
        hidden = hidden + (line.hidden and 1 or 0)
      end
      for _, name in ipairs({ "default", "bar", "icon", "text", "circle", "icontext" }) do
        assertTrue(styles[name], name)
      end
      assertTrue(moved, "one line you moved")
      local castTime, lasts, ticks = 0, 0, 0
      for _, spans in pairs(ui.model._spans) do
        for _, span in ipairs(spans) do
          castTime = math.max(castTime, span.c - span.t)
          if span.e - span.c > lasts then lasts, ticks = span.e - span.c, #span.ticks end
        end
      end
      assertEqual(castTime, 5, "casts with a cast time are bars")
      assertEqual(lasts, 8, "one that lasts after it lands")
      assertEqual(ticks, 8)
      assertEqual(hidden, 1)
      assertEqual(#ui.model.own, 1, "one line of your own")
      assertEqual(#ui.model.orphans, 1, "one edit whose line is gone")
      assertEqual(#ui.model.phases, 3)
      local mine = 0
      for _ in pairs(MRem.TimelinePractice.Get(16).cds) do mine = mine + 1 end
      assertEqual(#ui.model.mine + 3, mine + 9, "the rest are teammates' lines")
      assertEqual(next(_G.RoomFortyDB.personalReminders), nil)
      assertEqual(next(_G.RoomFortyDB.livePush), nil)
      -- Another boss from the list, and back.
      ui.bossDrop:SetValue(3420)
      assertEqual(state.encounterId, 3420)
      ui.bossDrop:SetValue(MRem.TimelinePractice.ENCOUNTER_ID)
      assertEqual(#ui.model.own, 1, "its lines are not added twice")
      for _, boss in ipairs(Window.Bosses()) do
        assertFalse(MRem.TimelinePractice.Is(boss.encounterId), "never the boss it opens on by itself")
      end
      for id = 14, 17 do
        Window.SetBoss(MRem.TimelinePractice.ENCOUNTER_ID, id)
        assertEqual(#ui.model.own, 1)
      end
    end)

    test("timeline: without its file (a /reload instead of a restart) the test fight says so", function()
      setUp(raid())
      local real, printed, realPrint = MRem.TimelinePractice, nil, MRF.Print
      MRem.TimelinePractice, MRF.Print = nil, function(msg) printed = msg end
      local ok, err = pcall(function()
        assertFalse(Window.Command("test"))
        assertTrue(string.find(printed, "restart WoW", 1, true) ~= nil)
        assertTrue(Window.Open(3420, 16))
        assertTrue(E.StartSimulation(3420, 16, 0))
        E.CancelTest()
      end)
      MRem.TimelinePractice, MRF.Print = real, realPrint
      if not ok then error(err, 0) end
    end)

    test("6.1b window: it shrinks to fit a small screen", function()
      assertEqual(Window.FitScale(1920, 1080), 1)
      near(Window.FitScale(1024, 768), 1024 * 0.96 / 1160)
      near(Window.FitScale(2560, 600), 600 * 0.94 / 660)
    end)

    Window.Close()
    _G.EJ_GetNumTiers, _G.EJ_GetCurrentTier, _G.EJ_SelectTier = nil, nil, nil
    _G.EJ_GetInstanceByIndex, _G.EJ_GetEncounterInfoByIndex = nil, nil
  end
end
