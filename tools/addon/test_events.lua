-- Event-driven checks on a fresh, minimal client.
local t = ...
local assertEqual, assertTrue, assertFalse, test = t.assertEqual, t.assertTrue, t.assertFalse, t.test
local RF, QoL = t.RF, t.QoL

-- ---- Event-driven checks on a fresh, minimal client -------------------------

-- Loads `files` into their own globals, with frames that keep their scripts so a
-- test can hand game events to them. `api` supplies the WoW functions.
local function sandbox(files, api)
  local env = {}
  for _, n in ipairs({ "assert", "error", "ipairs", "next", "pairs", "pcall", "select", "tonumber", "tostring",
    "type", "unpack", "math", "string", "table", "os", "setmetatable", "getmetatable", "rawget", "rawset" }) do
    env[n] = _G[n]
  end
  env._G = env
  local frames = {}
  env.CreateFrame = function()
    local f = { events = {} }
    function f:RegisterEvent(e) self.events[e] = true end
    function f:UnregisterEvent(e) self.events[e] = nil end
    function f:SetScript(k, fn) if k == "OnEvent" then self.onEvent = fn end end
    frames[#frames + 1] = f
    return f
  end
  local clock = { now = 1000 }
  env.GetTime = function() return clock.now end
  env.GetNormalizedRealmName = function() return "Area52" end
  env.UnitName = function() return "Tester" end
  for k, v in pairs(api or {}) do env[k] = v end
  for _, path in ipairs(files) do
    local chunk = assert(loadfile("assets/addon/" .. path .. ".lua"))
    setfenv(chunk, env)
    chunk("RoomForty", {})
  end
  local function fire(event, ...)
    for _, f in ipairs(frames) do
      if f.events[event] and f.onEvent then f.onEvent(f, event, ...) end
    end
  end
  return env, fire, clock
end

test("auto-accept: no decline goes out, the invite popup is hidden once in the group", function()
  local grouped, calls = false, {}
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    IsInGroup = function(cat) return cat == nil and grouped end,
    IsInRaid = function() return false end,
    IsGuildMember = function() return true end,
    AcceptGroup = function() calls[#calls + 1] = "accept" end,
    -- Blizzard's popup declines when hidden without its own accepted mark.
    StaticPopup_Hide = function(which)
      if which == "PARTY_INVITE" then calls[#calls + 1] = grouped and "hide" or "decline" end
    end,
  })
  env.RoomForty.Profile.SetOverride("qol.autoAcceptGuildInvites", true)
  fire("PARTY_INVITE_REQUEST", "Buddy-Area52", false, false, false, false, false, "Player-1")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(table.concat(calls, ","), "accept")
  grouped = true
  fire("GROUP_ROSTER_UPDATE")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(table.concat(calls, ","), "accept,hide")
end)

test("auto-invite: the sixth player is invited once the party has become a raid", function()
  local raid, size, invited, converts = false, 5, {}, 0
  local env, fire, clock = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    IsInGroup = function(cat) return cat == nil end,
    IsInRaid = function() return raid end,
    GetNumGroupMembers = function() return size end,
    UnitIsGroupLeader = function() return true end,
    C_PartyInfo = {
      ConvertToRaid = function() converts = converts + 1 end, -- the server answers later
      InviteUnit = function(name) invited[#invited + 1] = name .. (raid and "" or " (too early)") end,
    },
  })
  env.RoomForty.Profile.SetOverride("qol.autoInviteEnabled", true)
  env.RoomForty.Profile.SetOverride("qol.inviteGuildOnly", false)
  fire("CHAT_MSG_WHISPER", "inv", "Six-Area52")
  fire("CHAT_MSG_WHISPER", "inv", "Seven-Area52")
  fire("CHAT_MSG_WHISPER", "inv", "Six-Area52")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(converts, 1)
  assertEqual(#invited, 0)
  raid = true
  fire("GROUP_ROSTER_UPDATE")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(table.concat(invited, ","), "Six-Area52,Seven-Area52")
end)

test("auto-invite: a conversion that doesn't happen is asked again, and the invite still goes out", function()
  local grouped, invited, converts, timers = true, {}, 0, {}
  local env, fire, clock = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    IsInGroup = function(cat) return cat == nil and grouped end,
    IsInRaid = function() return false end,
    GetNumGroupMembers = function() return 5 end,
    UnitIsGroupLeader = function() return true end,
    C_PartyInfo = {
      ConvertToRaid = function() converts = converts + 1 end,
      InviteUnit = function(name) invited[#invited + 1] = name end,
    },
    C_Timer = { After = function(delay, fn) timers[#timers + 1] = { delay = delay, fn = fn } end },
  })
  env.RoomForty.Profile.SetOverride("qol.autoInviteEnabled", true)
  env.RoomForty.Profile.SetOverride("qol.inviteGuildOnly", false)
  local function runTimer(i)
    clock.now = 1000 + timers[i].delay
    timers[i].fn()
  end
  fire("CHAT_MSG_WHISPER", "inv", "One-Area52")
  assertEqual(converts, 1)
  runTimer(1) -- no roster event at all
  assertEqual(table.concat(invited, ","), "One-Area52")
  fire("CHAT_MSG_WHISPER", "inv", "Two-Area52")
  assertEqual(converts, 2)
  clock.now = clock.now + 3
  fire("CHAT_MSG_WHISPER", "inv", "Three-Area52")
  assertEqual(converts, 2) -- asked too recently
  clock.now = clock.now + 3
  fire("CHAT_MSG_WHISPER", "inv", "Four-Area52")
  assertEqual(converts, 3)
  assertEqual(table.concat(invited, ","), "One-Area52,Two-Area52")
  -- Nobody is invited once we no longer lead a party.
  grouped, invited = false, {}
  clock.now = clock.now + 6
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(#invited, 0)
end)

test("spec profiles: the switch is per account, works both ways and applies at login", function()
  local spec = 1
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/Mover" }, {
    GetSpecialization = function() return spec end,
    GetSpecializationInfo = function(i) return 255 + i end,
  })
  -- Saved by an older addon: on in the profile it was turned on in, off in the copy.
  env.RoomFortyDB = {
    activeProfile = "Default",
    profiles = {
      Default = { overrides = { ["core.specProfileSync"] = true }, guildSnapshot = {}, anchors = {} },
      Shadow = { overrides = {}, guildSnapshot = {}, anchors = {} },
    },
    specProfiles = { [256] = "Default", [257] = "Shadow" },
  }
  local P = env.RoomForty.Profile
  P.Init()
  spec = 2
  fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  assertEqual(P.GetActiveProfileName(), "Shadow")
  assertEqual(P.Get("core.specProfileSync"), true)
  spec = 1
  fire("ACTIVE_PLAYER_SPECIALIZATION_CHANGED")
  assertEqual(P.GetActiveProfileName(), "Default")
  spec = 2
  fire("PLAYER_LOGIN")
  assertEqual(P.GetActiveProfileName(), "Shadow")
  P.ResetActiveProfileOverrides()
  assertEqual(P.Get("core.specProfileSync"), true, "Reset Overrides leaves the account switch")
  assertEqual(P.GetProvenance("core.specProfileSync"), "override")
  P.SetOverride("core.specProfileSync", false)
  P.SelectProfile("Default")
  P.Init()
  assertEqual(P.Get("core.specProfileSync"), false, "off stays off in every profile")
  assertEqual(P.GetProvenance("core.specProfileSync"), "guild")
  P.SetOverride("core.specProfileSync", true)
  P.ResetToGuildDefault("core.specProfileSync")
  assertEqual(P.Get("core.specProfileSync"), false)
end)

test("Always Promote keeps a realm with a space together", function()
  local AI = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }).RoomForty.QoL.AutoInvite
  local function promotes(name, list) return AI.ShouldPromote(name, nil, false, 2, list, 0) end
  assertTrue(promotes("Bob-BurningLegion", "Bob-Burning Legion"))
  assertFalse(promotes("Legion", "Bob-Burning Legion"))
  assertTrue(promotes("Bob-BurningLegion", "Ann, Bob-Burning Legion; Cid"))
  for _, list in ipairs({ "Ann Bob", "Ann Bob-Area52", "Ann-Area52 Bob-Area52", "Ann,Bob" }) do
    assertTrue(promotes("Ann-Area52", list), list)
    assertTrue(promotes("Bob-Area52", list), list)
  end
end)

test("Always Promote: a list typed with spaces only stays separate names", function()
  local AI = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }).RoomForty.QoL.AutoInvite
  local function promotes(name, list) return AI.ShouldPromote(name, nil, false, 2, list, 0) end
  for _, list in ipairs({ "Bob-Area52 Ann Carl", "Bob-Area52 Ann", "Bob-Illidan Ann Carl", "Bob-Area52 Ann, Carl" }) do
    assertTrue(promotes("Ann-Area52", list), list)
  end
  assertTrue(promotes("Bob-Area52", "Bob-Area52 Ann Carl"))
  assertTrue(promotes("Carl-Area52", "Bob-Area52 Ann Carl"))
  assertTrue(promotes("Bob-AltarofStorms", "Bob-Altar of Storms"))
end)

test("RF40 whispers from others are dropped, and a drop notice names its sender", function()
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty/Comms" }, {
    UnitName = function() return "Tester", "Area52" end,
  })
  local RF2, got = env.RoomForty, {}
  RF2.Comms.RegisterHandler("QOL_DROP", {}, function(_, _, sender) got[#got + 1] = sender end)
  local wire = RF2.Comms.SplitChunks("QOL_DROP", RF2.Comms.EncodePayload({ k = "feast" }), "a")[1]
  assertFalse(RF2.Comms.ReceiveRaw("RF40", wire, "WHISPER", "Stranger-Area52"))
  assertTrue(RF2.Comms.ReceiveRaw("RF40", wire, "WHISPER", "Tester-Area52"))
  assertTrue(RF2.Comms.ReceiveRaw("RF40", wire, "RAID", "Mate-Area52"))
  assertEqual(table.concat(got, ","), "Tester-Area52,Mate-Area52")

  local Con = QoL.Consumables
  _G.RoomFortyDB = nil
  RF.Profile.Init()
  local shown = Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "x", c = "Rude words" }, "Sender-Area52", 900)
  assertTrue(shown)
  assertFalse(Con.HandleCommsDrop({ k = "feast", s = 1259659, n = "x", c = "Sender" }, "Sender-Area52", 901),
    "deduped under the sender's name")
end)

test("auto-promote: a roster change in combat is looked at again after combat", function()
  local combat, promoted = true, {}
  local env, fire = sandbox({ "RoomForty/Init", "RoomForty/Profile", "RoomForty_QoL/Core", "RoomForty_QoL/AutoInvite" }, {
    InCombatLockdown = function() return combat end,
    IsInRaid = function() return true end,
    UnitIsGroupLeader = function() return true end,
    GetNumGroupMembers = function() return 1 end,
    GetRaidRosterInfo = function() return "Friend", 0 end,
    PromoteToAssistant = function(name) promoted[#promoted + 1] = name end,
  })
  env.RoomForty.Profile.SetOverride("qol.alwaysPromote", "Friend")
  fire("GROUP_ROSTER_UPDATE")
  assertEqual(#promoted, 0)
  combat = false
  fire("PLAYER_REGEN_ENABLED")
  assertEqual(table.concat(promoted, ","), "Friend")
end)
