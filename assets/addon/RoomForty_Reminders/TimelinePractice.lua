-- [RoomForty_Reminders] The practice fight of `/tk timeline test`: a made-up boss with
-- a plan for whoever is looking, to try the timeline, its editor and Simulate on.
--
-- Its lines, and every change made to them, live in a table of their own that is
-- never saved: nothing here reaches RoomFortyDB, the guild server or a real boss.

local RF = _G.RoomForty
local Reminders = RF.GetModule("Reminders") or RF.RegisterModule("Reminders", {})
local Practice = {}
Reminders.TimelinePractice = Practice

Practice.ENCOUNTER_ID = 9999999 -- far above any real encounter
Practice.NAME = "Practice fight (test plan)"

-- A defensive each class has whatever its spec, for the cooldown lines.
local DEFENSIVES = {
  WARRIOR = 97462, PALADIN = 642, HUNTER = 186265, ROGUE = 31224, PRIEST = 19236, DEATHKNIGHT = 48792,
  SHAMAN = 108271, MAGE = 45438, WARLOCK = 104773, MONK = 115203, DRUID = 22812, DEMONHUNTER = 198589,
  EVOKER = 363916,
}
local HEALTHSTONE = 5512

-- The ids only lend their icons.
local FLAME, BLOW, RIFT, MARK, STORM = 2948, 12294, 48018, 589, 190356

-- `{ cast time, when each cast lands... }` by ability, as the server lists casts: the
-- start (third value 1), then the success. An instant one has no start. `channels`:
-- `{ cast time, how long it lasts, when each cast lands... }`.
local function casts(byAbility, channels)
  local out = {}
  for spellId, list in pairs(byAbility) do
    for i = 2, #list do
      if list[1] > 0 then
        out[#out + 1] = { list[i] - list[1], spellId, 1 }
      end
      out[#out + 1] = { list[i], spellId }
    end
  end
  -- One that lasts: it ticks every second until the end (fourth value).
  for spellId, list in pairs(channels) do
    for i = 3, #list do
      local at, ticks = list[i], {}
      for s = 1, list[2] do
        ticks[s] = at + s
      end
      out[#out + 1] = { at - list[1], spellId, 1 }
      out[#out + 1] = { at, spellId, 0, { e = at + list[2], ticks = ticks } }
    end
  end
  table.sort(out, function(a, b)
    return a[1] < b[1]
  end)
  return out
end

local function timeline()
  return {
    duration = 150,
    phases = {
      { n = 1, t = 0, label = "Phase 1" }, { n = 2, t = 60, label = "Intermission" },
      { n = 3, t = 85, label = "Phase 2" },
    },
    abilities = {
      [FLAME] = { name = "Flame Wave", kind = "raid" }, [BLOW] = { name = "Crushing Blow", kind = "tank" },
      [RIFT] = { name = "Rift Soak", kind = "soak" }, [MARK] = { name = "Shadow Mark", kind = "debuff" },
      [STORM] = { name = "Shard Storm", kind = "move" },
    },
    casts = casts({
      [BLOW] = { 1.5, 8, 24, 40, 56, 92, 108, 124, 140 }, [FLAME] = { 3, 15, 45, 100, 130 },
      [MARK] = { 0, 20, 50, 105 }, [RIFT] = { 5, 30, 116 },
    }, {
      [STORM] = { 2, 8, 62, 74 },
    }),
  }
end

local function plan(difficultyId)
  local me = RF.GetPlayerIdentity()
  local defensive = DEFENSIVES[me.classToken] or 19236
  return {
    encounterId = Practice.ENCOUNTER_ID, difficultyId = difficultyId, planRev = 1, bossName = Practice.NAME,
    rows = {
      me = { name = me.name, realm = string.match(me.nameRealm or "", "%-(.+)$"), key = me.key, class = me.classToken },
      priest = { name = "Testpriest", key = "testpriest", class = "PRIEST" },
      druid = { name = "Testdruid", key = "testdruid", class = "DRUID" },
    },
    cds = {
      first = { row = "me", spellId = defensive, t = 14, timer = "pull" },
      -- Inside the first one's cooldown: shown red.
      soon = { row = "me", spellId = defensive, t = 44, timer = "pull", note = "Too soon on purpose" },
      barrier = { row = "priest", spellId = 62618, t = 13, timer = "pull" },
      hymn = { row = "priest", spellId = 64843, ph = 3, pt = 14, timer = "phase" },
      tranq = { row = "druid", spellId = 740, ph = 2, pt = 3, timer = "phase" },
    },
    notes = {
      ready = { who = "all", t = -5, timer = "pull", text = "Potion now", displayType = "text" },
      spread = { who = "all", t = 20, timer = "pull", text = "Spread for marks", displayType = "bar", colors = "1 0.6 0.2" },
      soak = { who = "all", t = 30, timer = "pull", text = "Soak left", displayType = "circle", countdown = 3 },
      stone = { who = "all", t = 50, timer = "pull", text = "Healthstone", itemId = HEALTHSTONE, displayType = "icon",
        soundName = "Raid Warning", ttsDisabled = true },
      stack = { who = "all", ph = 2, pt = 3, timer = "phase", text = "Stack on the boss", displayType = "icontext",
        ttsText = "Stack now" },
      out = { who = "all", ph = 3, pt = 15, timer = "phase", text = "Move out", displayType = "text", countdown = 5 },
      dispel = { who = "all", ph = 3, pt = 20, timer = "phase", text = "Watch for dispels", displayType = "bar" },
      soak2 = { who = "all", ph = 3, pt = 31, timer = "phase", text = "Soak right", displayType = "circle",
        ttsDisabled = true },
      quiet = { who = "all", ph = 3, pt = 45, timer = "phase", text = "You hid this one", displayType = "text" },
    },
  }
end

-- What you would have changed by now, so each kind of line is there from the start.
local function addChanges(bossKey, db)
  local PlanMerge = Reminders.PlanMerge
  PlanMerge.SetOverride(bossKey, "note:quiet", { hidden = true }, db)
  PlanMerge.SetOverride(bossKey, "note:dispel", { offset = 3 }, db)
  PlanMerge.SetOverride(bossKey, "note:gone", { muted = true }, db) -- no longer in the plan
  PlanMerge.AddCustom(bossKey, {
    t = 75, ph = 2, pt = 15, timer = "phase", text = "Your own line", displayType = "icontext",
  }, db)
end

function Practice.Is(encounterId)
  return encounterId == Practice.ENCOUNTER_ID
end

local db = nil
local seeded = {}

--- The plan, its timeline, and the table that stands in for your saved data. Your
--- changes stay until the interface reloads.
function Practice.Get(difficultyId)
  db = db or { personalReminders = {} }
  local bossKey = Reminders.PlanMerge.BossKey(Practice.ENCOUNTER_ID, difficultyId)
  if not seeded[bossKey] then
    seeded[bossKey] = true
    addChanges(bossKey, db)
  end
  return plan(difficultyId), timeline(), db
end

return Practice
