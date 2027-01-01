-- The shared parts of our windows: buttons as wide as their words, one font for every text,
-- lists that open at the chosen one, and the guild's changes behind the header's pill.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse

t.mocked(function(env)
  local RF = env.RF
  local W, Theme, P = RF.Widgets, RF.Theme, RF.Profile

  test("button: at least as wide as its words, also after another label", function()
    local parent = CreateFrame("Frame", nil, UIParent)
    local b = W.CreateButton(parent, { label = "Go", width = 80 })
    assertEqual(b:GetWidth(), 80)
    b:SetLabel("Remove what was sent")
    assertEqual(b:GetWidth(), 20 * 6 + 24)
    b:SetLabel("Go")
    assertEqual(b:GetWidth(), 80)
    local fixed = W.CreateButton(parent, { label = "Remove what was sent", width = 80, fixed = true })
    assertEqual(fixed:GetWidth(), 80)
  end)

  test("button: one made while hidden is measured when it shows", function()
    _G.HIDDEN_TEXT_HAS_NO_SIZE = true
    local parent = CreateFrame("Frame", nil, UIParent)
    parent:Hide()
    local b = W.CreateButton(parent, { label = "Remove what was sent", width = 80 })
    local before = b:GetWidth()
    parent:Show()
    b:Fire("OnShow")
    _G.HIDDEN_TEXT_HAS_NO_SIZE = nil
    assertEqual(before, 80)
    assertEqual(b:GetWidth(), 20 * 6 + 24)
  end)

  test("font: another one reaches every text of our windows, in its own size and color", function()
    local parent = CreateFrame("Frame", nil, UIParent)
    local fs = parent:CreateFontString()
    local hud = parent:CreateFontString()
    Theme.CheckWindowFont()
    Theme.StyleFontString(fs, 17, "statusAmber", "window")
    Theme.StyleFontString(hud, 20, "textPrimary", "hud")
    local fonts, colors = {}, 0
    fs.SetFont = function(_, path, size) fonts.window = path .. " " .. size return true end
    hud.SetFont = function() fonts.hud = true return true end
    fs.SetTextColor = function() colors = colors + 1 end
    Theme.CheckWindowFont()
    assertEqual(fonts.window, nil, "nothing changed")
    P.SetOverride("core.font", "Urbanist")
    Theme.CheckWindowFont()
    assertEqual(fonts.window, "Interface\\AddOns\\RoomForty\\Media\\Fonts\\Urbanist.ttf 17")
    assertEqual(colors, 0)
    assertEqual(fonts.hud, nil)
    P.ResetToGuildDefault("core.font")
    Theme.CheckWindowFont()
  end)

  test("font: picking one on the page reaches the titles and the buttons on screen", function()
    RF.Settings.Open("fonts")
    local window = _G.RoomFortySettingsFrame
    local b = W.CreateButton(window, { label = "Remove what was sent", width = 80 })
    b:SetWidth(1)
    local got
    window.titleText.SetFont = function(_, path) got = path return true end
    P.SetOverride("core.font", "Urbanist")
    assertTrue(got ~= nil and string.find(got, "Urbanist", 1, true) ~= nil, tostring(got))
    assertEqual(b:GetWidth(), 20 * 6 + 24)
    P.ResetToGuildDefault("core.font")
    window:Hide()
  end)

  test("font: our new default is not shown as a change by the guild", function()
    P.SetOverride("core.font", "Barlow")
    P.SetOverride("core.hudFont", "Barlow")
    local snap = P.GetActiveProfile().guildSnapshot
    snap["core.font"], snap["core.hudFont"] = "PT Sans Narrow", "Montserrat Narrow"
    assertEqual(P.CountGuildUpdated(), 2)
    P.Init()
    assertEqual(P.CountGuildUpdated(), 0)
    assertEqual(P.Get("core.font") .. P.Get("core.hudFont"), "BarlowBarlow")
    P.ResetToGuildDefault("core.font")
    P.ResetToGuildDefault("core.hudFont")
  end)

  test("button: one with only an icon keeps the size it was given", function()
    local b = W.CreateButton(CreateFrame("Frame", nil, UIParent), { icon = "x", width = 32 })
    b:SetSize(28, 28)
    for _, event in ipairs({ "OnEnter", "OnLeave", "OnHide", "OnShow" }) do b:Fire(event) end
    assertEqual(b:GetWidth(), 28)
  end)

  test("windows: nothing behind them shows through, and arrows point the right way", function()
    for _, key in ipairs({ "bgShell", "bgSidebar", "bgHeaderTop", "bgHeaderBot" }) do
      assertEqual(Theme.GetColor(key)[4], 1, key)
    end
    local cut
    local tex = { SetTexture = function() end, SetTexCoord = function(_, ...) cut = { ... } end }
    Theme.SetIcon(tex, "down")
    assertTrue(cut[3] < cut[4])
    Theme.SetIcon(tex, "down", true)
    assertTrue(cut[3] > cut[4] and cut[1] < cut[2], "up")
    Theme.SetIcon(tex, "right", true)
    assertTrue(cut[1] > cut[2] and cut[3] < cut[4], "left")
  end)

  test("Move on screen: the bar is laid out for words that are already on screen", function()
    _G.HIDDEN_TEXT_HAS_NO_SIZE, _G.LETTER_WIDTH = true, 9
    RF.Preview.Enter()
    local bar = _G.RoomFortyMoveBar
    local opened = bar:GetWidth()
    RF.Preview.Select("icons")
    _G.HIDDEN_TEXT_HAS_NO_SIZE, _G.LETTER_WIDTH = nil, nil
    local later = bar:GetWidth()
    RF.Preview.Exit()
    assertEqual(opened, later)
  end)

  test("line: a whole number of pixels at any UI scale", function()
    local size = _G.GetPhysicalScreenSize
    local function pixels(height, scale)
      _G.GetPhysicalScreenSize = function() return height * 16 / 9, height end
      return Theme.Pixel({ GetEffectiveScale = function() return scale end }) * scale * height / 768
    end
    for _, case in ipairs({ { 1440, 0.64, 1 }, { 1440, 0.53, 1 }, { 1080, 0.71, 1 }, { 2160, 1, 3 }, { 2160, 0.64, 2 }, { 768, 0.3, 1 } }) do
      assertTrue(math.abs(pixels(case[1], case[2]) - case[3]) < 1e-9, case[1] .. " at " .. case[2])
    end
    _G.GetPhysicalScreenSize = size
  end)

  test("list: a long one opens at the chosen one", function()
    local options = {}
    for i = 1, 40 do options[i] = { i, "Choice " .. i } end
    local d = W.CreateDropdown(CreateFrame("Frame", nil, UIParent), { options = options, value = 30 })
    d:Fire("OnClick")
    local scrolled = d.menu.scrollWrap.scrollbar._val
    assertTrue(scrolled ~= nil and scrolled > 0, tostring(scrolled))
    W.CloseAllDropdowns()
    d:SetValue(1, true)
    d:Fire("OnClick")
    assertEqual(d.menu.scrollWrap.scrollbar._val, 0)
    W.CloseAllDropdowns()
  end)

  test("switch: the same gap on both sides", function()
    local s = W.CreateToggleSwitch(CreateFrame("Frame", nil, UIParent), { showLabel = false })
    local off = s.knob._points[1].x
    s:SetValue(true, true)
    local on = s.track:GetWidth() - s.knob._points[1].x - s.knob:GetWidth()
    assertEqual(off, on)
    assertEqual(off, (s.track:GetHeight() - s.knob:GetHeight()) / 2)
  end)

  test("header: the pill lists what the guild changed, and closes the list again", function()
    RF.Settings.Open("sound")
    local window = _G.RoomFortySettingsFrame
    local count, query = P.CountGuildUpdated, P.GetProvenance
    local summary = RF.GetDataSummary
    RF.GetDataSummary = function() return { loaded = true, planCount = 0 } end
    P.CountGuildUpdated = function() return 1 end
    P.GetProvenance = function(key) return key == "core.font" and "updated" or "override" end
    window.syncPill:Fire("OnClick")
    assertEqual(window.pageHead.title:GetText(), "Changed by the guild")
    local rows = {}
    for _, row in ipairs(window.rowPool) do
      if row:IsShown() then rows[#rows + 1] = row.label:GetText() end
    end
    assertEqual(table.concat(rows, ","), "In windows")
    window.syncPill:Fire("OnClick")
    assertEqual(window.pageHead.title:GetText(), "Sound and voice")
    -- Typing in the search box takes its place.
    window.syncPill:Fire("OnClick")
    window.searchBox:SetText("sound")
    window.searchBox:Fire("OnTextChanged", true)
    assertEqual(window.pageHead.title:GetText(), "Search")
    window.pageHead.clearBtn:Fire("OnClick")
    -- Without the guild's data nothing was changed by it: the click says what is wrong.
    local data, said, print_ = RF.GetData, nil, RF.Print
    RF.GetData = function() return { status = "serverUnsupported" } end
    RF.Print = function(text) said = text end
    window.syncPill:Fire("OnClick")
    RF.GetData, RF.Print = data, print_
    assertEqual(window.pageHead.title:GetText(), "Sound and voice")
    assertTrue(said ~= nil and string.find(said, "officer", 1, true) ~= nil, tostring(said))
    P.CountGuildUpdated, P.GetProvenance = count, query
    RF.GetDataSummary = summary
    window:Hide()
    assertFalse(window:IsShown())
  end)
end)
