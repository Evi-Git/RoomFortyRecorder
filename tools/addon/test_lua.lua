-- The RoomForty addon tests, pure Lua 5.1 (exact WoW Lua 5.1 engine):
--   lua5.1 tools/addon/test_lua.lua
-- Every test_*.lua in this folder is run. Each gets the table `t` of harness.lua
-- as `...`; a new file needs no edit here. The order only matters for the files
-- below, which share one Lua state.
local DIR = "tools/addon/"
local t = dofile(DIR .. "harness.lua")

local ran = { test_lua = true }
local function run(name)
  ran[name] = true
  return assert(loadfile(DIR .. name .. ".lua"))(t)
end

print("Running RoomForty Lua 5.1 test suite...")

-- A file may return `function(env)`: those run afterwards, in this order, in one
-- mocked-frame WoW (`t.mocked`).
local inWorld = {}
for _, name in ipairs({
  "core", "comms", "audio", "encounter", "plan", "engine", "ui", "runtime", "qol",
  "frames", "timeline_window", "timeline_simulate", "timeline_edit", "timeline_editor",
  "timeline_editor_followups", "personal", "timeline_model", "qol_display", "qol_combat",
  "timeline_canvas", "plan_look",
}) do
  inWorld[#inWorld + 1] = run("test_" .. name)
end
t.more = run("test_timer_bars") -- run by test_timers.lua
inWorld[#inWorld + 1] = run("test_timers")
inWorld[#inWorld + 1] = run("test_timer_choices")
t.mocked(function(env)
  for _, tests in ipairs(inWorld) do tests(env) end
end)

for _, name in ipairs({
  "fight", "events", "loot_session", "audit_core", "settings_window", "move_on_screen",
  "loot_items", "loot_rolls", "loot_popup", "loot_council", "loot_trades", "loot_bags", "loot_check",
  "sounds", "audit_reminders", "timer_log", "bossmod_jobs",
}) do
  run("test_" .. name)
end

-- Any other test file, by name. One that returns `function(env)` gets a mocked
-- world of its own.
local windows = package.config:sub(1, 1) == "\\"
local list = assert(io.popen(windows and 'dir /b "tools\\addon\\test_*.lua"' or "ls " .. DIR))
local others, listed = {}, false
for line in list:lines() do
  local name = line:match("^(test_.+)%.lua%s*$")
  if name == "test_lua" then listed = true end
  if name and not ran[name] then others[#others + 1] = name end
end
list:close()
assert(listed, "could not list " .. DIR .. ", so new test files would be skipped")
table.sort(others)
for _, name in ipairs(others) do
  local tests = run(name)
  if type(tests) == "function" then t.mocked(tests) end
end

local passed, failed = t.results()
print(string.format("\nLua 5.1 Results: %d passed, %d failed", passed, failed))
if failed > 0 then
  os.exit(1)
end
