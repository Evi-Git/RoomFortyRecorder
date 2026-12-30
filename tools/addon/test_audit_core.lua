-- Fixes from the combat and loot audits in the core and QoL files. Loaded by
-- test_lua.lua. (The Timers ones are in test_timers.lua.)
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse

-- ---- A small client of its own ----------------------------------------------

local SECRET = "\1secret"

local function isSecret(v) return rawequal(v, SECRET) end

-- Lua 5.1 compares a hidden string without complaint, the game does not. So these
-- files are loaded with their comparisons against constants turned into calls.
local function strict(source)
  for _, rhs in ipairs({ '"[^"\n]*"', "DBM_PREFIX", "Comms%.PREFIX", "false" }) do
    source = source:gsub("([%a_][%w_%.]*) == (" .. rhs .. ")", "__eq(%1, %2)")
    source = source:gsub("([%a_][%w_%.]*) ~= (" .. rhs .. ")", "__ne(%1, %2)")
  end
  return source
end

-- `files` are addon paths, or functions run on the client between two of them.
local function client(files, api, opts)
  local env = {}
  for _, n in ipairs({ "assert", "error", "ipairs", "next", "pairs", "pcall", "select", "tonumber", "tostring",
    "type", "unpack", "math", "string", "table", "os", "setmetatable", "getmetatable", "rawget", "rawset" }) do
    env[n] = _G[n]
  end
  env._G = env
  local function compare(a, b)
    if isSecret(a) or isSecret(b) then error("compared a hidden value", 3) end
    return a == b
  end
  env.__eq = function(a, b) return (compare(a, b)) end
  env.__ne = function(a, b) return not compare(a, b) end
  env.issecretvalue = isSecret
  local frames = {}
  env.CreateFrame = function()
    local f = { events = {} }
    function f:RegisterEvent(e) self.events[e] = true end
    function f:RegisterUnitEvent(e, unit) self.events[e] = unit end
    function f:UnregisterEvent(e) self.events[e] = nil end
    function f:SetScript(k, fn) if k == "OnEvent" then self.onEvent = fn end end
    frames[#frames + 1] = f
    return f
  end
  env.GetTime = function() return 1000 end
  env.GetNormalizedRealmName = function() return "Area52" end
  env.UnitName = function() return "Tester" end
  for k, v in pairs(api or {}) do env[k] = v end
  for _, path in ipairs(files) do
    if type(path) == "function" then
      path(env)
    else
      local file = assert(io.open("assets/addon/" .. path .. ".lua", "r"))
      local source = file:read("*a")
      file:close()
      if opts and opts.strict then source = strict(source) end
      local chunk = assert(loadstring(source, "@assets/addon/" .. path .. ".lua"))
      setfenv(chunk, env)
      chunk("RoomForty", {})
    end
  end
  local function fire(event, ...)
    for _, f in ipairs(frames) do
      if f.events[event] and f.onEvent then f.onEvent(f, event, ...) end
    end
  end
  local function heard(event)
    for _, f in ipairs(frames) do
      if f.events[event] then return f.events[event] end
    end
    return nil
  end
  return env, fire, heard
end

-- ---- Tooltips ---------------------------------------------------------------

local TOOLTIPS = { "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/Tooltips" }

test("audit F1: a forbidden tooltip is left alone", function()
  local env = client(TOOLTIPS)
  local tip = setmetatable({ IsForbidden = function() return true end }, {
    __index = function() error("touched a forbidden tooltip") end,
  })
  assertFalse(env.RoomForty.QoL.Tooltips.OnTooltipPostCall(tip, { id = 12345 }, "spell"))
end)

test("audit F1: hidden tooltip data is not looked into", function()
  local data = setmetatable({}, { __index = function() error("looked into hidden data") end })
  local env = client(TOOLTIPS, { issecretvalue = function(v) return rawequal(v, data) end })
  assertEqual(env.RoomForty.QoL.Tooltips.ExtractId(data), nil)
end)

-- ---- Hidden values are asked about before they are compared -----------------

test("audit F2: /tk ver never compares a hidden version, name, realm or online state", function()
  local unit, realm, connected = "Friend", "Area52", true
  local raid = false
  local rosterName, rosterOnline = "Friend", true
  local env = client({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/ReadyCheck" }, {
    C_AddOns = { GetAddOnMetadata = function() return SECRET end },
    IsInRaid = function() return raid end,
    IsInGroup = function() return true end,
    GetNumGroupMembers = function() return raid and 1 or 2 end,
    GetRaidRosterInfo = function() return rosterName, 0, 1, 80, "Mage", "MAGE", "", rosterOnline end,
    UnitClass = function() return "Mage", "MAGE" end,
    UnitIsConnected = function() return connected end,
  }, { strict = true })
  env.UnitName = function(u)
    if u == "player" then return "Tester" end
    return unit, realm
  end
  local RC = env.RoomForty.ReadyCheck
  assertEqual(next(RC.GetLocalAddonVersions({ "BigWigs" })), nil)

  unit = SECRET
  assertTrue(pcall(RC.CollectCurrentRoster))
  unit, realm = "Friend", SECRET
  assertTrue(RC.CollectCurrentRoster()["friend-area52"] ~= nil)
  realm = ""
  env.GetNormalizedRealmName = function() return SECRET end
  assertTrue(pcall(RC.CollectCurrentRoster))
  env.GetNormalizedRealmName = function() return "Area52" end
  realm, connected = "Area52", SECRET
  assertEqual(RC.CollectCurrentRoster()["friend-area52"].online, true)
  connected = false
  assertEqual(RC.CollectCurrentRoster()["friend-area52"].online, false)

  raid, rosterOnline = true, SECRET
  assertEqual(RC.CollectCurrentRoster()["friend-area52"].online, true)
  rosterName = SECRET
  assertEqual(next(RC.CollectCurrentRoster()), nil)
end)

test("audit F2: addon messages and senders are checked without comparing hidden values", function()
  local realm = SECRET
  local env, fire = client({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/Comms", "RoomForty/EncounterBus" }, {
    IsInGroup = function() return true end,
    IsInRaid = function() return true end,
    GetNumGroupMembers = function() return 0 end,
    UnitIsGroupLeader = function() return true end,
  }, { strict = true })
  env.UnitName = function() return "Tester", realm end
  local RF = env.RoomForty
  assertTrue(RF.Comms.IsAuthorizedOfficerSender("Tester-Area52"))
  assertFalse(RF.Comms.ReceiveRaw(SECRET, "x", "RAID", "Tester-Area52"))
  assertFalse(RF.Comms.ReceiveRaw(RF.Comms.PREFIX, "x", SECRET, "Tester-Area52"))
  assertFalse(RF.EncounterBus.HandleBossModMessage("\t1\tBT\t300", SECRET, "Tester-Area52"))
  fire("CHAT_MSG_ADDON", SECRET, "\t1\tBT\t300", "RAID", "Tester-Area52")
end)

-- ---- Less work in combat ----------------------------------------------------

test("audit F7: reading a setting doesn't walk every profile again", function()
  local walks, watched = 0, nil
  local env = client({ "RoomForty/Init", "RoomForty/Profile" }, {
    pairs = function(tbl)
      if tbl == watched then walks = walks + 1 end
      return pairs(tbl)
    end,
  })
  local P = env.RoomForty.Profile
  P.Init()
  local db = env.RoomFortyDB
  watched = db.profiles
  for _ = 1, 100 do P.Get("reminders.lookahead") end
  assertEqual(walks, 0)

  local function legacy()
    return { overrides = { ["note.personalOnly"] = false }, guildSnapshot = {}, anchors = {} }
  end
  -- A new profile, or a replaced table, asks for the walk again.
  db.profiles.Old = legacy()
  P.CreateProfile("Fresh")
  assertEqual(db.profiles.Old.overrides["note.viewMode"], "all")
  env.RoomFortyDB = { activeProfile = "Old", profiles = { Old = legacy() } }
  assertEqual(P.Get("note.viewMode"), "all")
end)

local function consumables()
  local env, fire, heard = client({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core",
    function(e) e.RoomForty.Preview = { RegisterGroup = function() end } end, "RoomForty_QoL/Consumables" })
  return env.RoomForty, heard
end

test("audit F7: casts are only heard while the consumable tools are on", function()
  local RF, heard = consumables()
  RF.FireCallback("CORE_READY")
  assertEqual(heard("UNIT_SPELLCAST_SUCCEEDED"), true)
  RF.Profile.SetOverride("qol.consumablesEnabled", false)
  assertEqual(heard("UNIT_SPELLCAST_SUCCEEDED"), "player", "only our own, to tell the others")
  RF.Profile.SetOverride("modules.QoL.enabled", false)
  assertEqual(heard("UNIT_SPELLCAST_SUCCEEDED"), nil)
  RF.Profile.SetOverride("modules.QoL.enabled", true)
  RF.Profile.SetOverride("qol.consumablesEnabled", true)
  assertEqual(heard("UNIT_SPELLCAST_SUCCEEDED"), true)
end)

local AUTOINVITE = { "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }

test("audit F7: auto-invite listens only while one of its features is on", function()
  local env, _, heard = client(AUTOINVITE)
  local P = env.RoomForty.Profile
  env.RoomForty.FireCallback("CORE_READY")
  for _, e in ipairs({ "GUILD_ROSTER_UPDATE", "GROUP_ROSTER_UPDATE", "CHAT_MSG_WHISPER", "PARTY_INVITE_REQUEST" }) do
    assertEqual(heard(e), nil, e)
  end
  for _, key in ipairs({ "qol.autoInviteEnabled", "qol.autoAcceptGuildInvites", "qol.autoPromoteOfficers",
    "qol.alwaysPromote" }) do
    P.SetOverride(key, key == "qol.alwaysPromote" and "Friend" or true)
    assertTrue(heard("GUILD_ROSTER_UPDATE"), key)
    P.SetOverride("modules.QoL.enabled", false)
    assertEqual(heard("GUILD_ROSTER_UPDATE"), nil, key)
    P.SetOverride("modules.QoL.enabled", true)
    P.ResetToGuildDefault(key)
    assertEqual(heard("GUILD_ROSTER_UPDATE"), nil, key)
  end
end)

test("audit F7: the guild cache waits for the end of combat", function()
  local combat, reads = false, 0
  local env, fire = client(AUTOINVITE, {
    InCombatLockdown = function() return combat end,
    GetNumGuildMembers = function() return 1 end,
    GetGuildRosterInfo = function() reads = reads + 1; return "Friend-Area52", "Raider", 3 end,
  })
  env.RoomForty.Profile.SetOverride("qol.autoAcceptGuildInvites", true)
  combat, reads = true, 0
  fire("GUILD_ROSTER_UPDATE")
  fire("GUILD_ROSTER_UPDATE")
  assertEqual(reads, 0)
  combat = false
  fire("PLAYER_REGEN_ENABLED")
  assertEqual(reads, 1)
  fire("PLAYER_REGEN_ENABLED")
  assertEqual(reads, 1)
end)

test("audit F11: an invite waiting for the raid is not sent in combat", function()
  local combat, raid, invited = false, false, {}
  local env, fire = client(AUTOINVITE, {
    InCombatLockdown = function() return combat end,
    IsInGroup = function(cat) return cat == nil end,
    IsInRaid = function() return raid end,
    GetNumGroupMembers = function() return 5 end,
    UnitIsGroupLeader = function() return true end,
    C_PartyInfo = { ConvertToRaid = function() end, InviteUnit = function(n) invited[#invited + 1] = n end },
  })
  env.RoomForty.Profile.SetOverride("qol.autoInviteEnabled", true)
  env.RoomForty.Profile.SetOverride("qol.inviteGuildOnly", false)
  fire("CHAT_MSG_WHISPER", "inv", "Six-Area52")
  combat, raid = true, true
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(#invited, 0)
  combat = false
  fire("PLAYER_REGEN_ENABLED")
  assertEqual(table.concat(invited, ","), "Six-Area52")
end)

test("audit F9: the bus no longer takes Blizzard's timeline and warning events", function()
  local _, _, heard = client({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/EncounterBus" })
  assertTrue(heard("ENCOUNTER_START"))
  for _, e in ipairs({ "ENCOUNTER_TIMELINE_EVENT_ADDED", "ENCOUNTER_TIMELINE_EVENT_STATE_CHANGED",
    "ENCOUNTER_WARNING" }) do
    assertEqual(heard(e), nil, e)
  end
end)

test("audit F7: an invite in combat doesn't walk the guild roster", function()
  local reads = 0
  local env, fire = client(AUTOINVITE, {
    InCombatLockdown = function() return true end,
    GetNumGuildMembers = function() return 1 end,
    GetGuildRosterInfo = function() reads = reads + 1; return "Friend-Area52", "Raider", 3 end,
  })
  env.RoomForty.Profile.SetOverride("qol.autoAcceptGuildInvites", true)
  fire("PARTY_INVITE_REQUEST", "Friend-Area52")
  assertEqual(reads, 0)
end)

test("audit F2: hidden spell and item names at a ready check are not compared", function()
  local env = client({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/ReadyCheck" }, {
    C_Spell = { GetSpellName = function() return SECRET end },
    C_Item = { GetItemCount = function() return 1 end, GetItemNameByID = function() return SECRET end },
    GetActionInfo = function() end,
  }, { strict = true })
  assertTrue(pcall(env.RoomForty.ReadyCheck.BuildAuditChips))
end)

test("audit loot: Hide votes on and off again leaves no override", function()
  local env = client({ "RoomForty/Init", "RoomForty/Profile" })
  local P = env.RoomForty.Profile
  P.Init()
  P.SetOverride("loot.hideVotes", true)
  P.SetOverride("loot.hideVotes", false)
  assertEqual(P.GetActiveProfile().overrides["loot.hideVotes"], nil)
end)

test("audit loot: a bare sender name is only a player of our own realm", function()
  for _, raid in ipairs({ true, false }) do
    local group, leader = {}, nil
    local env = client({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/Comms" }, {
      IsInGroup = function() return true end,
      IsInRaid = function() return raid end,
      GetNumGroupMembers = function() return #group end,
      UnitIsGroupLeader = function(unit) return unit == leader end,
    })
    local prefix = raid and "raid" or "party"
    env.UnitName = function(unit)
      if unit == "player" then return "Tester" end
      local m = group[tonumber(string.match(unit, "%d+$"))]
      if m then return m[1], m[2] end
    end
    local allowed = env.RoomForty.Comms.IsAuthorizedOfficerSender

    group, leader = { { "Bob", "OtherRealm" } }, prefix .. "1"
    assertFalse(allowed("Bob"), prefix)
    assertTrue(allowed("Bob-OtherRealm"), prefix)
    for _, realm in ipairs({ false, "", "Area52" }) do
      group = { { "Bob", realm or nil } }
      assertTrue(allowed("Bob"), prefix)
      assertTrue(allowed("Bob-Area52"), prefix)
    end
    -- A namesake from elsewhere listed first doesn't stand in the way.
    group, leader = { { "Bob", "OtherRealm" }, { "Bob" } }, prefix .. "2"
    assertTrue(allowed("Bob"), prefix)
    leader = prefix .. "1"
    assertFalse(allowed("Bob"), prefix)
  end
end)

t.mocked(function(mock)
  test("audit combat: Move on screen leaves the window open in combat", function()
    local real = _G.InCombatLockdown
    mock.RF.Settings.Open()
    local frame = _G.RoomFortySettingsFrame
    _G.InCombatLockdown = function() return true end
    frame.moveBtn:Fire("OnClick", "LeftButton")
    local stayed = frame:IsShown()
    _G.InCombatLockdown = real
    assertTrue(stayed)
    frame.moveBtn:Fire("OnClick", "LeftButton")
    assertFalse(frame:IsShown())
    mock.RF.Preview.Exit()
  end)

  test("audit qol: a test notice makes room for its sample in Move on screen", function()
    mock.RF.QoL.Consumables.HandleTestCommand("")
    local banner = _G.RoomFortyQoLNoticeBanner
    assertTrue(mock.RF.Preview.Enter())
    assertFalse(banner:IsShown())
    assertTrue(mock.RF.Preview.GetAnchorFrame("notice"):IsShown())
    mock.RF.Preview.Exit()
    assertFalse(banner:IsShown())
    mock.RF.QoL.Consumables.ResetForTests()
  end)
end)

-- ---- The Escape stack -------------------------------------------------------

t.mocked(function(mock)
  local W = mock.RF.Widgets

  -- `hooksecurefunc`, which the mocked game lacks, for as long as `fn` runs.
  local function withHooks(fn)
    local real = _G.hooksecurefunc
    _G.hooksecurefunc = function(object, name, after)
      local before = object[name]
      object[name] = function(...) before(...); after(...) end
    end
    local ok, err = pcall(fn)
    _G.hooksecurefunc = real
    W.ResetDialogStack()
    if not ok then error(err, 0) end
  end

  test("audit loot F10: hiding the whole UI leaves a window in its place on Escape", function()
    withHooks(function()
      W.ResetDialogStack()
      local closed = 0
      local win = W.CreateWindowShell({ name = "AuditShell", onClose = function() closed = closed + 1 end })
      local ask = mock.frame("Frame", "AuditAsk", mock.parent)
      ask:Hide()
      W.CloseOnEscape(ask, function() end)
      win:Show()
      ask:Show()
      win:Fire("OnHide") -- only the parent went: `IsShown` stays true
      ask:Fire("OnHide")
      assertEqual(W.GetDialogStackDepth(), 2)
      win:Fire("OnShow")
      ask:Fire("OnShow")
      assertEqual(W.GetTopDialogName(), "AuditAsk")
      -- The other order of the two, coming back.
      win:Fire("OnHide")
      ask:Fire("OnShow")
      win:Fire("OnShow")
      assertEqual(W.GetTopDialogName(), "AuditAsk")
      assertEqual(closed, 1 + 1, "what `onClose` hears is as before")
    end)
  end)

  test("audit loot F10: a window closed while the UI is hidden leaves the Escape list", function()
    withHooks(function()
      W.ResetDialogStack()
      local win = W.CreateWindowShell({ name = "AuditShell2" })
      win:Show()
      win:Fire("OnHide")
      -- A frame already out of sight gets no second OnHide.
      win:SetScript("OnHide", nil)
      win:Hide()
      assertEqual(W.GetDialogStackDepth(), 0)
    end)
  end)

  test("Escape stack: a frame that isn't a window keeps its place through Alt-Z, and leaves when closed meanwhile (#377 A5)", function()
    withHooks(function()
      W.ResetDialogStack()
      local closed = 0
      local strip = mock.frame("Frame", "AuditStrip", mock.parent)
      strip:Hide()
      W.CloseOnEscape(strip, function() closed = closed + 1 end)
      local win = W.CreateWindowShell({ name = "AuditShell4" })
      strip:Show()
      win:Show()
      win:Fire("OnHide") -- Alt-Z
      strip:Fire("OnHide")
      win:Fire("OnShow")
      strip:Fire("OnShow")
      assertEqual(W.GetTopDialogName(), "AuditShell4", "what it opened closes first")
      win:Hide()
      strip:Fire("OnHide")
      strip:SetScript("OnHide", nil) -- already out of sight: no second OnHide
      strip:Hide()
      assertEqual(W.GetDialogStackDepth(), 0)
      assertEqual(closed, 0)
    end)
  end)

  test("audit loot F10: in Move on screen, Escape ends that before it closes a window", function()
    withHooks(function()
      W.ResetDialogStack()
      local win = W.CreateWindowShell({ name = "AuditShell3" })
      win:Show()
      assertTrue(mock.RF.Preview.Enter())
      local top = W.GetTopDialogName()
      mock.RF.Preview.Exit()
      assertEqual(top, "RoomFortyMoveBar")
    end)
  end)
end)
