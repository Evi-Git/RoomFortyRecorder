-- 6.2 loot: tests for RoomForty_Loot/Items.lua and the shared session helpers.
-- Loaded by test_lua.lua.
local t = ...
local test, assertEqual, assertTrue, assertFalse = t.test, t.assertEqual, t.assertTrue, t.assertFalse
local W = t.world
local key, RING, TOKEN = W.key, W.RING, W.TOKEN

-- A plate helm, an intellect staff, a cloak and three kinds of token.
local HELM, STAFF, CLOAK = "item:800001::::::::80", "item:800002::::::::80", "item:800003::::::::80"
local LEGS, ANY, BARE = "item:800004::::::::80", "item:800005::::::::80", "item:800006::::::::80"

local function withItems(level)
  return function(env)
    local instant = { -- equipLoc, icon, class, subclass
      [800001] = { "INVTYPE_HEAD", 1, 4, 4 }, [800002] = { "INVTYPE_2HWEAPON", 2, 2, 10 }, [800003] = { "INVTYPE_CLOAK", 3, 4, 1 },
      [900001] = { "INVTYPE_FINGER", 4, 4, 0 },
    }
    local function id(item) return tonumber(string.match(tostring(item), "item:(%d+)")) or item end
    env.known = { [800001] = true, [800002] = true, [800003] = true, [900001] = true }
    env.asked = {}
    env.C_Item = {
      GetItemInfo = function(item) if env.known[id(item)] then return "Name " .. id(item), "link" .. id(item), 4 end end,
      GetItemInfoInstant = function(item)
        local i = instant[id(item)]
        if i then return id(item), "", "", i[1], i[2], i[3], i[4] end
        return id(item), "", "", "", 9, 15, 0
      end,
      GetDetailedItemLevelInfo = function(item) return level[item] or 700 end,
      DoesItemContainSpec = function(item, class) return id(item) ~= 800002 or class == 8 end,
      RequestLoadItemDataByID = function(itemId) env.asked[#env.asked + 1] = itemId end,
    }
    env.GetInventoryItemLink = function(_, slot) return level[slot] and ("worn" .. slot) or nil end
    local items = env.RoomForty_Data.loot.items
    items[800004] = { name = "Leg token", token = true, tokenSlot = "LEGS", classes = { "MAGE", "PRIEST" } }
    items[800005] = { name = "Curio", token = true, tokenSlot = "ANY" }
    items[800006] = { name = "Old token", token = true }
  end
end

test("6.2 items: an item is named by the client, else by the guild data, and asked for", function()
  local c = W.client(W.newWorld(), "Raider", nil, nil, withItems({}))
  local Items = c.Loot.Items
  local helm = Items.Describe(HELM)
  assertEqual(helm.name, "Name 800001")
  assertTrue(helm.loaded)
  assertEqual(helm.slotName, "Head")
  assertEqual(helm.ilvl, 700)
  local legs = Items.Describe(LEGS)
  assertEqual(legs.name, "Leg token")
  assertFalse(legs.loaded)
  assertTrue(legs.token)
  assertEqual(legs.slotName, "Leg token")
  assertEqual(c.env.asked[1], 800004)
  assertEqual(Items.Describe("item:5").name, "Item 5")
  -- Not kept until it is loaded.
  c.env.known[800004] = true
  assertEqual(Items.Describe(LEGS).name, "Name 800004")
end)

test("6.2 items: who can use a drop: tokens by class, armor by type, the rest by spec, unknown is yes", function()
  local c = W.client(W.newWorld(), "Raider", nil, nil, withItems({}))
  local can = c.Loot.Items.CanUse
  assertTrue(can(LEGS, "MAGE"))
  assertFalse(can(LEGS, "PALADIN"))
  assertTrue(can(ANY, "PALADIN"))
  assertTrue(can(BARE, "PALADIN"), "a token with no class list")
  assertTrue(can(HELM, "PALADIN"))
  assertFalse(can(HELM, "MAGE"), "plate")
  assertTrue(can(CLOAK, "PALADIN"), "every cloak is cloth")
  assertTrue(can(STAFF, "MAGE"))
  assertFalse(can(STAFF, "ROGUE"))
  assertTrue(can(RING, "ROGUE"))
  assertTrue(can(HELM, nil))
  c.env.C_Item = nil
  c.Loot.Items.Reset()
  assertTrue(can(STAFF, "ROGUE"), "the game can't say")
end)

test("6.2 items: worn levels are the ones at the pull, two for rings, the lowest tier slot for an any-slot token", function()
  local level = { [1] = true, [11] = true, [12] = true, [3] = true, [5] = true, worn1 = 300, worn11 = 310, worn12 = 320, worn3 = 290, worn5 = 330 }
  local c = W.client(W.newWorld(), "Raider", nil, nil, withItems(level))
  local Items = c.Loot.Items
  local function worn(item) return table.concat(Items.Worn(item) or { "none" }, ",") end
  assertEqual(worn(HELM), "300", "before any pull: now")
  c.RF.FireCallback("ENCOUNTER_STARTED", {})
  level.worn1, level.worn11 = 1, 1 -- swapped after the kill
  assertEqual(worn(HELM), "300")
  assertEqual(worn(RING), "310,320")
  assertEqual(worn(ANY), "290")
  assertEqual(worn(LEGS), "none")
  assertEqual(worn(STAFF), "none")
end)

test("6.2 sessions: handed over is told by the holder, reaches latecomers and starts over for a new winner", function()
  local w, old, new, raider, officer = W.raid()
  local sid = W.openBoss(w, old)
  local S = old.Loot.Session
  local function owes(c, copy) return S.OwesTrade(c.Loot.Get(sid), 1, copy) end
  assertFalse(owes(old, 1), "not awarded")
  assertTrue(old.Loot.Award(sid, 1, 1, key("Raider"), "tmog"))
  assertTrue(old.Loot.Award(sid, 1, 2, key("Oldlead"), "tmog"))
  W.deliver(w)
  assertTrue(owes(raider, 1))
  assertFalse(owes(raider, 2), "the holder won it")
  assertFalse(raider.Loot.Given(sid, 1, 1), "not theirs to say")
  assertTrue(old.Loot.Given(sid, 1, 1))
  assertFalse(old.Loot.Given(sid, 1, 1), "once")
  W.deliver(w)
  for _, c in ipairs({ old, new, raider, officer }) do assertFalse(owes(c, 1), c.name) end
  w.group[#w.group + 1] = "Spare"
  for _, c in ipairs(w.clients) do c.Loot.OnRosterUpdate() end
  local spare = W.client(w, "Spare")
  W.advance(w, 30)
  assertFalse(owes(spare, 1), "caught up")
  assertTrue(old.Loot.Award(sid, 1, 1, key("Newlead"), "tmog"))
  W.deliver(w)
  assertTrue(owes(raider, 1), "someone else has to get it now")
end)

test("6.2 sessions: only the loot leader's roll is believed, and only with their own switch on do they run it", function()
  local w, old, new, raider = W.raid()
  local heard = {}
  raider.RF.RegisterCallback("LOOT_LEADER_ROLLED", {}, function(_, roll) heard[#heard + 1] = roll end)
  assertFalse(new.Loot.PostRoll(RING, 1), "not leading loot")
  W.sendRaw(w, new, "L_ROLL", { l = RING, c = 1 }, raider)
  assertEqual(#heard, 0)
  assertTrue(old.Loot.PostRoll(RING, 2))
  W.deliver(w)
  assertEqual(#heard, 1)
  assertEqual(heard[1].itemString .. " " .. heard[1].count, RING .. " 2")
  assertFalse(old.Loot.Running())
  old.RF.Profile.SetOverride("loot.run", true)
  new.RF.Profile.SetOverride("loot.run", true)
  assertTrue(old.Loot.Running())
  assertFalse(new.Loot.Running())
end)

test("6.2 sessions: the roster knows unit, name and class", function()
  local w, old = W.raid()
  old.env.UnitClass = function() return "Mage", "MAGE" end
  local m = old.Loot.Roster()[key("Raider")]
  assertEqual(m.name .. " " .. m.class .. " " .. m.unit, "Raider MAGE raid3")
end)

return TOKEN
