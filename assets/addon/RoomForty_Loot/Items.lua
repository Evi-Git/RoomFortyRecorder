-- [RoomForty_Loot] What the windows need to know about an item: its name and
-- icon, which slots and classes it is for, and what you wore there at the pull.

local RF = _G.RoomForty
local Loot = RF.Loot
local Setup = Loot.Setup

local Items = {}
Loot.Items = Items

local CLASS_ID = {
  WARRIOR = 1, PALADIN = 2, HUNTER = 3, ROGUE = 4, PRIEST = 5, DEATHKNIGHT = 6, SHAMAN = 7,
  MAGE = 8, WARLOCK = 9, MONK = 10, DRUID = 11, DEMONHUNTER = 12, EVOKER = 13,
}
local ARMOR, CLOTH, LEATHER, MAIL, PLATE = 4, 1, 2, 3, 4
local ARMOR_OF = {
  PRIEST = CLOTH, MAGE = CLOTH, WARLOCK = CLOTH, ROGUE = LEATHER, MONK = LEATHER, DRUID = LEATHER,
  DEMONHUNTER = LEATHER, HUNTER = MAIL, SHAMAN = MAIL, EVOKER = MAIL, WARRIOR = PLATE, PALADIN = PLATE,
  DEATHKNIGHT = PLATE,
}
-- Slot numbers as the character window has them.
local SLOTS = {
  INVTYPE_HEAD = { 1 }, INVTYPE_NECK = { 2 }, INVTYPE_SHOULDER = { 3 }, INVTYPE_CHEST = { 5 }, INVTYPE_ROBE = { 5 },
  INVTYPE_WAIST = { 6 }, INVTYPE_LEGS = { 7 }, INVTYPE_FEET = { 8 }, INVTYPE_WRIST = { 9 }, INVTYPE_HAND = { 10 },
  INVTYPE_FINGER = { 11, 12 }, INVTYPE_TRINKET = { 13, 14 }, INVTYPE_CLOAK = { 15 }, INVTYPE_WEAPON = { 16, 17 },
  INVTYPE_2HWEAPON = { 16, 17 }, INVTYPE_WEAPONMAINHAND = { 16, 17 }, INVTYPE_WEAPONOFFHAND = { 16, 17 },
  INVTYPE_HOLDABLE = { 16, 17 }, INVTYPE_SHIELD = { 16, 17 }, INVTYPE_RANGED = { 16, 17 }, INVTYPE_RANGEDRIGHT = { 16, 17 },
}
local SLOT_NAME = {
  INVTYPE_HEAD = "Head", INVTYPE_NECK = "Neck", INVTYPE_SHOULDER = "Shoulders", INVTYPE_CHEST = "Chest",
  INVTYPE_ROBE = "Chest", INVTYPE_WAIST = "Waist", INVTYPE_LEGS = "Legs", INVTYPE_FEET = "Feet",
  INVTYPE_WRIST = "Wrists", INVTYPE_HAND = "Hands", INVTYPE_FINGER = "Ring", INVTYPE_TRINKET = "Trinket",
  INVTYPE_CLOAK = "Cloak", INVTYPE_WEAPON = "One-hand weapon", INVTYPE_2HWEAPON = "Two-hand weapon",
  INVTYPE_WEAPONMAINHAND = "Main hand", INVTYPE_WEAPONOFFHAND = "Off hand", INVTYPE_HOLDABLE = "Off hand",
  INVTYPE_SHIELD = "Shield", INVTYPE_RANGED = "Ranged weapon", INVTYPE_RANGEDRIGHT = "Ranged weapon",
}
local NO_LOOK = { INVTYPE_NECK = true, INVTYPE_FINGER = true, INVTYPE_TRINKET = true }
local TOKEN_SLOT = { HEAD = 1, SHOULDER = 3, CHEST = 5, HAND = 10, LEGS = 7 }
local TOKEN_NAME = {
  HEAD = "Head token", SHOULDER = "Shoulder token", CHEST = "Chest token", HAND = "Hand token",
  LEGS = "Leg token", ANY = "Token for any slot",
}
local TIER_SLOTS = { 1, 3, 5, 7, 10 }

local cache = {} -- item string -> description, once the client knows the item
local worn = nil -- slot -> item level, as it was at the last pull

local function call(fn, ...)
  if type(fn) ~= "function" then return nil end
  local ok, a, b, c, d, e, f, g, h, i, j, k, l, m = pcall(fn, ...)
  if ok then return a, b, c, d, e, f, g, h, i, j, k, l, m end
  return nil
end

local function clean(v)
  if v == nil or RF.IsSecret(v) then return nil end
  return v
end

local function guildItem(id)
  local data = RF.GetData()
  local loot = data and type(data.loot) == "table" and data.loot
  local item = loot and type(loot.items) == "table" and loot.items[id]
  return type(item) == "table" and item or {}
end

-- Epic, and what the game files a tier token under: Miscellaneous/Junk, or Reagent/Context
-- Token (as `isTokenItem` in journal.mjs). The guild data only has this season's.
local function isToken(id, quality, classId, subclassId)
  if Setup.IsToken(id) then return true end
  return (quality or 4) >= 4 and (classId == 15 and subclassId == 0 or classId == 5 and subclassId == 2)
end

--- What `itemString` is: `{ id, name, icon, quality, link, ilvl, equipLoc, slots,
--- slotName, boss, classId, subclassId, token, tokenSlot, classes, loaded }`. Until the
--- client has loaded the item, `loaded` is false and the name comes from the guild
--- data; `LOOT_CHANGED` fires with no session when it is there.
function Items.Describe(itemString)
  local known = cache[itemString]
  if known then return known end
  local id = Setup.ItemId(itemString)
  local info = C_Item or {}
  local guild = guildItem(id)
  local name, link, quality = call(info.GetItemInfo, itemString)
  local _, _, _, equipLoc, icon, classId, subclassId = call(info.GetItemInfoInstant, itemString)
  local ilvl = call(info.GetDetailedItemLevelInfo, itemString)
  local d = {
    id = id, loaded = clean(name) ~= nil, name = clean(name) or guild.name or ("Item " .. tostring(id)),
    link = clean(link), quality = clean(quality), icon = clean(icon) or "Interface\\Icons\\INV_Misc_QuestionMark",
    boss = type(guild.encounterId) == "number" and guild.encounterId or nil,
    ilvl = clean(ilvl), equipLoc = clean(equipLoc) or "", classId = clean(classId), subclassId = clean(subclassId),
    token = isToken(id, clean(quality), clean(classId), clean(subclassId)) or nil,
  }
  if d.token then
    d.tokenSlot, d.classes = guild.tokenSlot, guild.classes
    d.slots = d.tokenSlot == "ANY" and TIER_SLOTS or { TOKEN_SLOT[d.tokenSlot or ""] }
    d.slotName = TOKEN_NAME[d.tokenSlot or ""] or "Tier token"
  else
    d.slots, d.slotName = SLOTS[d.equipLoc] or {}, SLOT_NAME[d.equipLoc] or "Item"
  end
  if d.loaded then
    cache[itemString] = d
  else
    call(info.RequestLoadItemDataByID, id)
  end
  return d
end

--- Can `classToken` use it? Unknown counts as yes: better asked once too often.
function Items.CanUse(itemString, classToken)
  local class = CLASS_ID[classToken or ""]
  if not class then return true end
  local d = Items.Describe(itemString)
  if d.token then
    if type(d.classes) ~= "table" or #d.classes == 0 then return true end
    for _, c in ipairs(d.classes) do
      if c == classToken then return true end
    end
    return false
  end
  if d.classId == ARMOR and d.equipLoc ~= "INVTYPE_CLOAK" and d.subclassId and d.subclassId >= CLOTH and d.subclassId <= PLATE
    and d.subclassId ~= ARMOR_OF[classToken] then
    return false
  end
  local has = call(C_Item and C_Item.DoesItemContainSpec, itemString, class)
  return has ~= false or RF.IsSecret(has)
end

--- Is there a look to collect? Trinkets, rings and necks have none, nor does what isn't worn.
function Items.HasLook(itemString)
  local d = Items.Describe(itemString)
  return not d.token and #d.slots > 0 and not NO_LOOK[d.equipLoc]
end

local function levelIn(slot)
  local link = call(GetInventoryItemLink, "player", slot)
  local level = clean(link) and call(C_Item and C_Item.GetDetailedItemLevelInfo, link)
  return clean(level)
end

--- Remember what you wear now. Called at the pull, so nobody can swap gear before answering.
function Items.Freeze()
  worn = {}
  for slot = 1, 17 do worn[slot] = levelIn(slot) end
end

--- The item levels you wore where `itemString` goes: two for rings, trinkets and
--- weapons, the lowest tier slot for an any-slot token. Nil when unknown.
function Items.Worn(itemString)
  local d, out = Items.Describe(itemString), {}
  for _, slot in ipairs(d.slots) do
    out[#out + 1] = worn and worn[slot] or (not worn and levelIn(slot)) or nil
  end
  if d.tokenSlot == "ANY" and #out > 0 then return { math.min(unpack(out)) } end
  return #out > 0 and out or nil
end

--- Your class token, e.g. "PALADIN".
function Items.MyClass()
  local _, token = call(UnitClass, "player")
  return clean(token)
end

--- As after a /reload.
function Items.Reset()
  cache, worn = {}, nil
end

RF.RegisterCallback("ENCOUNTER_STARTED", Items, function()
  worn = nil
  if Loot.IsEnabled() then Items.Freeze() end
end)
if RF.IsWoW then
  local frame = CreateFrame("Frame")
  frame:RegisterEvent("ITEM_DATA_LOAD_RESULT")
  local waiting = false
  frame:SetScript("OnEvent", function(_, _, _, ok)
    -- Many can arrive at once: one redraw for all of them.
    if ok and not waiting and next(Loot.Sessions()) then
      waiting = true
      C_Timer.After(0.2, function()
        waiting = false
        RF.FireCallback("LOOT_CHANGED", nil, nil)
      end)
    end
  end)
end

return Items
