-- The open timeline window and its editor, for the test_timeline_edit*.lua files:
-- loaded in the mocked world. State the tests change is a field of S.
local t, env = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local MRF, MRem = env.RF, env.Rem
local S = { writes = 0, reloads = 0, at = { 0, 0 }, held = false, ctrl = false, shift = false,
  clock = 1000, said = {}, alt = false }

do
  local Window, Edit, Canvas, E = MRem.TimelineWindow, MRem.TimelineEdit, MRem.TimelineCanvas, MRem.Engine
  local TM, PM = MRem.TimelineModel, MRem.PlanMerge
  local realWrites, realReload = {}, E.Reload

  local function near(a, b)
    assertTrue(a and math.abs(a - b) < 1e-6, string.format("expected %s, got %s", b, tostring(a)))
  end

  local function data()
    return {
      week = "2026-12-15",
      plans = {
        { encounterId = 3420, difficultyId = 16, week = "2026-12-15", planRev = 5,
          rows = {
            r1 = { name = "Tester", realm = "Area 52", key = "tester-area52", class = "PALADIN" },
            r2 = { name = "Mate", realm = "Area 52", key = "mate-area52", class = "PRIEST" },
          },
          cds = {
            a = { row = "r1", spellId = 31821, t = 40, timer = "pull", note = "Alpha" },
            b = { row = "r1", spellId = 642, t = 200, timer = "pull", note = "Bravo" },
            m = { row = "r2", spellId = 62618, t = 90, timer = "pull", note = "Theirs" },
          },
          notes = {} },
        { encounterId = 3421, difficultyId = 16, week = "2026-12-15", planRev = 1,
          rows = {}, cds = {}, notes = {} },
      },
      bossTimelines = {
        ["3420-16"] = { duration = 330, casts = { { 100, 444001, 1 } },
          abilities = { [444001] = { name = "Void Eruption", kind = "raid" } },
          phases = { { n = 1, t = 0, label = "P1" } } },
      },
    }
  end

  local function open()
    Window.Close()
    E.CancelTest()
    E.StopSession()
    MRF.EncounterBus.ResetForTests()
    _G.RoomFortyDB = nil
    MRF.Profile.Init()
    _G.RoomForty_Data = data()
    local runtime = E.GetRuntime()
    runtime.encounterId, runtime.difficultyId, runtime.testMode = nil, nil, false
    S.at, S.held, S.ctrl, S.shift, S.focus = { 0, 0 }, false, false, false, nil
    assertTrue(Window.Open(3420, 16))
    local state, ui = Window.GetState()
    state.showHidden, state.collapsed = false, { others = false }
    TM.Fit(state.view)
    local history = Edit.History()
    history.undo, history.redo = {}, {}
    Window.Rebuild()
    S.writes, S.reloads = 0, 0
    return state, ui
  end

  local function line(id)
    local _, ui = Window.GetState()
    for _, list in ipairs({ ui.model.mine, ui.model.own, ui.model.others }) do
      for _, entry in ipairs(list) do
        if entry.id == id then return entry end
      end
    end
  end

  local function pointAt(x, y)
    local _, ui = Window.GetState()
    S.at[1], S.at[2] = ui.mouse:GetLeft() + x, ui.mouse:GetTop() - y
  end

  -- The pointer on a line's chip.
  local function chipAt(id)
    local state, ui = Window.GetState()
    for _, row in ipairs(ui.layout.rows) do
      for k, items in ipairs(row.subs or {}) do
        for _, item in ipairs(items) do
          if item.line and item.line.id == id then
            return Canvas.NAMES_W + item.x - state.view.from * state.view.pps + 4,
              row.y - state.scrollY + (k - 1) * Canvas.ROW_H + 10
          end
        end
      end
    end
    error("no chip for " .. id)
  end

  local function fire(event, button)
    local _, ui = Window.GetState()
    ui.mouse:Fire(event, button)
  end

  local function frame(elapsed)
    local _, ui = Window.GetState()
    ui.mouse:Fire("OnUpdate", elapsed or 0.02)
  end

  local function click(id)
    pointAt(chipAt(id))
    S.held = true
    fire("OnMouseDown", "LeftButton")
    S.held = false
    fire("OnMouseUp", "LeftButton")
  end

  -- Press on a chip and move `seconds` along; the button stays down.
  local function dragBy(id, seconds)
    local state = Window.GetState()
    local x, y = chipAt(id)
    pointAt(x, y)
    S.held = true
    fire("OnMouseDown", "LeftButton")
    pointAt(x + seconds * state.view.pps, y)
    frame()
    return x, y
  end

  local function release()
    S.held = false
    fire("OnMouseUp", "LeftButton")
  end

  local function key(name)
    local _, ui = Window.GetState()
    ui.frame:Fire("OnKeyDown", name)
    local passed = ui.frame._propagate
    ui.frame:Fire("OnKeyUp", name)
    return passed
  end

  local function wrap()
    for _, name in ipairs({ "ReplaceOverride", "AddCustom", "UpdateCustom", "RemoveCustom", "RestoreCustom" }) do
      realWrites[name] = PM[name]
      PM[name] = function(...)
        S.writes = S.writes + 1
        return realWrites[name](...)
      end
    end
    E.Reload = function()
      S.reloads = S.reloads + 1
      return realReload()
    end
    _G.GetCursorPosition = function() return S.at[1], S.at[2] end
    _G.IsMouseButtonDown = function() return S.held end
    _G.IsControlKeyDown = function() return S.ctrl end
    _G.IsShiftKeyDown = function() return S.shift end
    _G.IsAltKeyDown = function() return false end
    _G.GetCurrentKeyBoardFocus = function() return S.focus end
  end

  local function unwrap()
    for name, fn in pairs(realWrites) do PM[name] = fn end
    E.Reload = realReload
    _G.GetCursorPosition, _G.IsMouseButtonDown, _G.IsControlKeyDown = nil, nil, nil
    _G.IsShiftKeyDown, _G.IsAltKeyDown, _G.GetCurrentKeyBoardFocus = nil, nil, nil
    Window.Close()
  end

  local function editTest(name, fn)
    test(name, function()
      wrap()
      local ok, err = pcall(fn)
      unwrap()
      if not ok then error(err, 0) end
    end)
  end

  local Editor = MRem.TimelineEditor
  local BASE = { id = true, kind = true, source = true, at = true, baseRev = true, timer = true, ph = true, pt = true, t = true, prePull = true }
  local KEY = "3420-16"

  local function ed() return Editor.Frames() end

  local function typeIn(name, text)
    local box = ed().boxes[name]
    box:SetText(text)
    box:Fire("OnTextChanged", true)
  end

  local function press(button) button:Fire("OnClick") end

  local function sameTable(a, b)
    if type(a) ~= "table" or type(b) ~= "table" then return a == b end
    for k, v in pairs(a) do if not sameTable(v, b[k]) then return false end end
    for k in pairs(b) do if a[k] == nil then return false end end
    return true
  end

  local function show(t)
    if type(t) ~= "table" then return tostring(t) end
    local keys = {}
    for k in pairs(t) do keys[#keys + 1] = k end
    table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
    for i, k in ipairs(keys) do keys[i] = tostring(k) .. "=" .. show(t[k]) end
    return "{" .. table.concat(keys, ",") .. "}"
  end

  local function assertSame(actual, expected)
    assertTrue(sameTable(actual, expected), "expected " .. show(expected) .. ", got " .. show(actual))
  end

  local function bucket() return _G.RoomFortyDB.personalReminders and _G.RoomFortyDB.personalReminders[KEY] end
  local function customs() local b = bucket() return b and b.custom or {} end

  local function extras(entry)
    local out = {}
    for k, v in pairs(entry) do if not BASE[k] then out[k] = v end end
    return out
  end

  local function mouse(x, y, button)
    pointAt(x, y)
    S.held = true
    fire("OnMouseDown", button or "LeftButton")
    S.held = false
    fire("OnMouseUp", button or "LeftButton")
  end

  local function doubleAt(x, y)
    S.clock = S.clock + 5
    mouse(x, y)
    S.clock = S.clock + 0.1
    mouse(x, y)
  end

  local function emptySpot(t)
    local state, ui = Window.GetState()
    return Canvas.NAMES_W + TM.TimeToX(state.view, t), ui.mouse:GetHeight() - 4
  end

  local function addAt(t)
    doubleAt(emptySpot(t))
    assertTrue(Editor.IsOpen(), "the editor should be open")
  end

  local function editLine(id)
    doubleAt(chipAt(id))
    assertTrue(Editor.IsOpen(), "the editor should be open on " .. id)
  end

  -- A line of your own, stored before the window reads it.
  local function own(fields, T)
    local _, ui = Window.GetState()
    local record = TM.Add(ui.model, fields, T)
    Window.Rebuild()
    S.writes, S.reloads = 0, 0
    return record.id
  end

  local function paste(fields)
    local entry = { id = "paste:1:1", kind = "reminder", source = "paste", at = 1, baseRev = 5, timer = "pull", t = 120, ph = 1, pt = 120, text = "Spread", tag = "everyone" }
    for k, v in pairs(fields or {}) do entry[k] = v end
    _G.RoomFortyDB.personalReminders = { [KEY] = { rev = 1, overrides = {}, custom = { entry } } }
    Window.Rebuild()
    S.writes, S.reloads = 0, 0
    return entry.id
  end

  local function editorTest(name, fn)
    editTest(name, function()
      local realTime, realPrint, realSpell, realSpec, realSpecInfo = _G.GetTime, MRF.Print, _G.C_Spell, _G.GetSpecialization, _G.GetSpecializationInfo
      S.said, S.alt = {}, false
      Editor.ResetForTests()
      _G.GetTime = function() return S.clock end
      _G.IsAltKeyDown = function() return S.alt end
      MRF.Print = function(msg) S.said[#S.said + 1] = msg end
      _G.C_Spell = {
        GetSpellName = function(id) return ({ [31821] = "Aura Mastery", [642] = "Divine Shield" })[id] end,
        GetSpellTexture = function(id) return "tex" .. id end,
      }
      local ok, err = pcall(fn)
      Window.Close()
      Editor.ResetForTests()
      _G.GetTime, MRF.Print, _G.C_Spell, _G.GetSpecialization, _G.GetSpecializationInfo = realTime, realPrint, realSpell, realSpec, realSpecInfo
      if not ok then error(err, 0) end
    end)
  end

  -- A class color as it is stored: to the nearest 1/255.
  local function classHex(token)
    local c = MRF.Theme.CLASS_COLORS[token]
    return string.format("%02x%02x%02x", math.floor(c[1] * 255 + 0.5), math.floor(c[2] * 255 + 0.5), math.floor(c[3] * 255 + 0.5))
  end
  local function classList(token)
    local hex = classHex(token)
    return { tonumber(string.sub(hex, 1, 2), 16) / 255, tonumber(string.sub(hex, 3, 4), 16) / 255, tonumber(string.sub(hex, 5, 6), 16) / 255, 1 }
  end
  local function classSwatch(token) return ed().swatches[classHex(token)] end

  local KEPT = "Your unsaved reminder is kept: it comes back in /tk timeline."
  local DISCARDED = "Your unsaved reminder changes were discarded."

  local function windowEvent(event)
    local _, ui = Window.GetState()
    ui.frame:Fire("OnEvent", event)
  end

  local function endPull()
    MRF.EncounterBus.StartPull(0) -- as the game calls one off
    E.CancelTest()
    MRF.EncounterBus.ResetForTests()
  end

  local function reopen(boss, difficulty)
    assertTrue(Window.Open(boss or 3420, difficulty or 16))
  end

  S.Window, S.Edit, S.Canvas, S.E, S.TM, S.PM, S.near, S.data = Window, Edit, Canvas, E, TM, PM, near, data
  S.open, S.line, S.pointAt, S.chipAt, S.fire, S.frame, S.click = open, line, pointAt, chipAt, fire, frame, click
  S.dragBy, S.release, S.key, S.wrap, S.unwrap, S.editTest = dragBy, release, key, wrap, unwrap, editTest
  S.Editor, S.BASE, S.KEY, S.ed, S.typeIn, S.press, S.sameTable = Editor, BASE, KEY, ed, typeIn, press, sameTable
  S.show, S.assertSame, S.bucket, S.customs, S.extras = show, assertSame, bucket, customs, extras
  S.mouse, S.doubleAt, S.emptySpot, S.addAt, S.editLine = mouse, doubleAt, emptySpot, addAt, editLine
  S.own, S.paste, S.editorTest, S.classHex, S.classList = own, paste, editorTest, classHex, classList
  S.classSwatch, S.KEPT, S.DISCARDED, S.windowEvent = classSwatch, KEPT, DISCARDED, windowEvent
  S.endPull, S.reopen = endPull, reopen
end

return S
