# Analysis (formerly Pull desk)

Shortly after every tracked raid pull, the guild server builds a report from
one raider's combat log. The report is on the **Analysis** page in the app.
(The code and server routes still use the old name, `pulldesk`.)
Posting a summary of every pull to Discord is optional and off by default
(`GUILD_CLOUD_PULLDESK_POST_PULLS=true` turns it on).

Each report has:

- **Wipe cause**: a raid-wide mechanic ("Erupting Void Echo killed 14 at
  2:39"), the first death, and the first tank or healer death.
- **Boss HP** over the pull, with a tick for each death.
- **Deaths**: time, killing blow, the last hits on that raider, and a
  **Watch** button that opens their recording 10 s before the death.
- **Cooldown plan**: every assignment in that week's cooldown plan (or, when
  the plan has none, the boss's note) checked against what the raider
  actually cast: on time, late, early, missed, or dead before their timing.
  The section says which one it used (`plan.source`).
- **Avoidable hits**: hits per raider from a per-boss list of abilities.
  An ability matches by spell ID *or name*, so every ID it hits as counts
  (casts and hits often differ, e.g. Venom Roar hits as two IDs, one magic
  and one physical).
  Open a raider to see each hit moment per spell; click one to watch their
  recording just before it (ticks within 5 s count as one moment).
- **Defensives**: every raider's personal and external defensives, raid
  cooldowns, health potions, healthstones and combat potions (Light's
  Potential and any others on the server's list, every quality), matched by ability name (the
  same lists as the guild's Warcraft Logs queries). Each death also shows
  what that raider still had ready, from the last use and the ability's base
  cooldown (talents can shorten cooldowns, so treat it as an estimate). The
  list lives in `guild-cloud-server/pulldesk-defensives.mjs`.

The report is split into tabs (Deaths, Defensives, Cooldown plan, Avoidable
hits), and long sections are grouped per raider in rows you can open.

## Personal runs are left out

A member's pickup group is not on the Dashboard, in Logs, in the pull numbers,
in the cooldown planner's boss list or on Discord. The combat log doesn't name
the guild, so the server goes by who was there:

- A guild run needs 10 different roster players (half of a roster under 20) in
  that day's Normal and Heroic pulls, or in its Mythic pulls. Split groups add
  up. A pull with fewer than half that many of ours is always somebody's own.
- Raiders are matched to the roster the way attendance does it (Calendar.md):
  by linked character, else by a name that is on the roster once.
- Once a pull is a guild run it stays one, whoever leaves the roster later.
  Pulls from before this existed all stay. With an empty roster nothing is hidden.
- A hidden pull is kept like any other. It comes back by itself, within a minute
  or two of someone looking, when the missing characters are linked or added to
  the roster (pulls of the last 30 days), or when an editor imports that night's
  Warcraft Logs report.

The rule is in `guild-cloud-server/attendance.mjs` (`guildRuns`, `runsOf`); the
answer is stored on the pull (`run`).

## Consumables & buffs

From each raider's COMBATANT_INFO line at the pull (advanced combat
logging): gear (enchants, gems, weapon oil) and every aura with its
caster. `guild-cloud-server/consumables.mjs` names the auras with Wowhead's
tooltip (cached in `<storage>/journal/spells.json`): "Well Fed" = food,
Flask/Phial or "through death" = flask, "Augment Rune"/"...Augmentation" =
augment rune, "Vantus Rune: ..." = vantus, a combat potion's name = pre-pot.
Raid buffs are known spell IDs. Combat potions possible per pull = 1 + one
per full 5 minutes. Enchant slots: head, shoulders, chest, legs, boots,
rings, weapon; gem slots: head, neck, wrist, belt, rings.

## Night summary and Progression

The buttons at the top of the page switch between **Pulls** (the reports
above), **Night summary** and **Progression**. Both are built by the server
from the reports it already has, so they need nothing extra from raiders.

- **Night summary**: pick a night. For each boss: pulls, kills, best and
  median wipe, time in combat, why pulls ended, a raider table and the list
  of pulls (Open jumps to that pull's report).
  - *Why pulls ended*: a raid-wide mechanic if one killed many at once,
    otherwise the first death's killing blow; short pulls with no deaths
    count as resets.
  - *Early deaths*: the first 2 deaths of each pull, the same rule as the
    recruiting page; later deaths are usually the wipe. Hover a raider's
    number to see what killed them. Click any column to sort.
  - *Avoidable damage*: each avoidable ability with damage taken, hits,
    raiders hit, pulls and deaths; click a row for its raiders. Progression
    has the same panel across all nights.
- **Progression** (pulls up to and including the first kill per difficulty, all recorded history) and **Reclears** (everything after; or every pull, for a boss ticked as killed before we tracked it): pick a boss. Boss health at the end of every pull, the
  best so far, where each night starts and the first kill. Hover for the
  pull, click to open it, or switch to the table. Below: totals per night,
  wipe causes per night (a cause that fades out is a solved mechanic) and
  each raider's early deaths per pull, night by night.

### Missed pulls are sent automatically

Pulls the live capture didn't send (the app was closed, signed out, or
crashed) are picked up from the saved combat logs. With "Send my Logs"
on, every raider's app checks its finished combat log files from the last
week, 2 minutes after it starts and then every 30 minutes, never during a
pull. It asks the server which pulls it still needs a log for and sends only
those, with the boss % from that raider's recordings. A file is checked once
and again only if it grows. When several raiders have the same night, the
server gives each pull to one of them (the others skip it for 5 minutes, then
check again in case that upload failed).

### Uploading a night from your combat log by hand

To send a file right away, anyone who was in the raid can use **Upload from
combat log** on the Night summary or Progression view. It lists the combat
log files in your WoW Logs folder (WoW writes one per session, e.g.
`WoWCombatLog-102126_195812.txt`). Pick the
night's file, **Scan**, tick the bosses and **Upload**. Every pull gets the
same full report as a live upload, placed at its real time, with the boss %
from your recording where there is one. Pulls the server already has a log
for are skipped, so it's safe to run twice or from two raiders' PCs.

### Importing pulls from Warcraft Logs

If a night wasn't captured (nobody had "Send my Logs" on, or it was
before the app), editors can click **Import from Warcraft Logs** on the Night
summary or Progression view and paste the report links. Boss pulls on the
tracked difficulties are added with their result, boss %, roster and deaths,
so wipe causes, early deaths and the progression curve all work. Pulls the
app already has are skipped. Imported pulls have no cooldown plan, avoidable
hits or defensives (those need the app's own log) and show "WCL" instead of
an Open button. Needs the Warcraft Logs API keys in `.env` (see
Recruiting.md).

Pulls the app saw but never got a log for also count in both views after
10 minutes, with the result, boss % and length the app reported.

### Journal view and ability cards

- **Journal** (fourth view): pick a boss and difficulty. Blizzard's
  Encounter Journal by stage, each ability with its text, spell ID, tags,
  your raid's wipes and deaths to it on that difficulty, and (for editors)
  **Add to avoidable**. Abilities from your logs that the journal doesn't
  name are listed under **Also hit your raid**.
- **Ability cards**: hover any underlined ability name (wipe causes, killing
  blows, Progression causes) for the same text, the spell ID (copy button),
  your raid's numbers and the avoidable button.
- The avoidable list is per boss (all difficulties), as in Boss settings.
- Where the data comes from: the stages, overview and ability list from
  Blizzard's Encounter Journal (free API); ability text and icon names from
  Wowhead's tooltips for the difficulty shown, because Blizzard's API has no
  text for abilities and its spell endpoints don't answer for boss spells.
  The guild server asks Wowhead once per spell per difficulty and keeps the
  answer (`<storage>/journal/spells.json`); icon images load from Blizzard's
  image server. The journal lists some abilities once per difficulty without
  saying which, so those copies are merged.
- Setup: a free client at https://develop.battle.net (API Access → Create
  Client). Put `GUILD_CLOUD_BLIZZARD_CLIENT_ID` and
  `GUILD_CLOUD_BLIZZARD_CLIENT_SECRET` in the server `.env` and restart. The
  server caches each boss's journal for a day and spells/icons for good.
- If a boss isn't found by name, paste its journal encounter ID or a journal
  link (e.g. one ending in `#encounter=2896`) in the Journal view.

### Top guilds (Progression)

Officers add up to 3 guilds that log publicly on Warcraft Logs (name, realm,
region as shown there) under **Top guilds**, then **Crawl now**. The server
fetches their Mythic pulls on every boss of the raid named there, up to and
including each first kill (farm kills are ignored), using the same Warcraft
Logs API keys as the recruiting page. The table shows each guild's pulls,
nights and kill date on the selected boss next to Room Forty's, and
**Compare with…** on the chart draws that guild's best-so-far line beside
ours (pull 1 lined up with pull 1).

The watcher starts **frozen**: no automatic crawls. At the start of a new
tier, set the raid's name, click **Unfreeze**, and it crawls every day at
6 am (server time). Reports older than a day are cached, so daily crawls
cost few points.

## Coaching: flags and sending clips

- **Flag this moment** (Watch live): click **Flag** or press **B** while
  watching. The flag is timed to what was on screen (the stream buffer is
  taken off). Tonight's flags are listed under the header; click *Add note*
  to say what happened. In Pull desk, flags raised during a pull show as
  brass ticks on its boss health line and in a list under it, with a Watch
  button (the streamer's own recording if their Discord name matches a
  raider, otherwise anyone's recording of that pull).
- **Send to Discord** (any recording or clip): the paper plane button next to
  the share link. Pick a channel, add a note, Send. The app cuts a 30 s clip
  starting 5 s before where you are in the video, re-encodes it to 720p
  H.264 (a few MB, so Discord plays it inline; whole recordings are too big
  for Discord's player), uploads it to the guild cloud (it also shows under
  Clips) and the bot posts it with your note and a preview of the moment.
  - **Officers** (`GUILD_CLOUD_COACH_OFFICER_ROLES`, default `Officer`) can
    send to any text channel. Example: Mage A's clip sent to Mage B's channel
    as "this is how to soak it".
  - **Raiders** can only send to their own personal channel.
- **Personal channels** (officers, Pull desk header): add a raider, pick
  their channel, Save. The raider list comes from Discord if the bot has the
  **Server Members Intent** (Discord Developer Portal → Bot → Privileged
  Gateway Intents); without it, the list is everyone who has signed in to
  the app.
- The bot needs **View Channel, Send Messages and Embed Links** in every
  channel it posts to (granting them on the category is easiest).

## How a pull gets to the server

1. While a raid encounter is running, every raider's app keeps a filtered
   copy of the combat log: damage on players, deaths, casts, and one sample
   per second of damage on enemies. Heals and auras are dropped. A 40 MB
   Mythic pull becomes about 0.4 MB to upload.
2. When the encounter ends, each app tells the server how many lines it
   kept. After 3 seconds the server picks the most complete log, and only
   that app uploads. If it never does, the next best uploads after about a
   minute.
3. The server analyzes the log and saves the report (and posts to Discord if
   `GUILD_CLOUD_PULLDESK_POST_PULLS` is on). Since 1.9.174 the analysis
   (unzip + reading the log) runs in a background worker thread
   (`analysis-pool.mjs`), so a long log doesn't hold up other requests or
   `/health`. Fresh uploads go ahead of re-analyses; one analysis runs at a
   time. An analysis that takes longer than
   `GUILD_CLOUD_ANALYSIS_TIMEOUT_SECONDS` (120) or crashes fails just that
   pull ("Analysis took longer than 120 s" / "Analysis worker …") and the
   next one gets a fresh worker. If the worker ever misbehaves, set
   `GUILD_CLOUD_ANALYSIS_WORKER=off` in `.env` and restart the server: it then
   analyses on the main thread as before. The server log's
   `[pulldesk] Slow analysis:` line (1 s or more) also shows how long the
   pull waited in the queue.
4. From 1.9.32 the same app also sends the pull's **full** combat log
   (every line, gzipped: about 10 MB for a 5-minute Mythic pull) for the
   **Logs** page. The server stores it under `full/` and serves it to the
   app, which reads it on your PC: Tables, Timelines, Events and Queries,
   with every filter. Full logs are pruned with the other logs after
   `GUILD_CLOUD_PULLDESK_LOG_DAYS` (30 by default), counted from the pull's
   date or from when its log last arrived, whichever is later (a log
   uploaded today for an old pull is kept for the full 30 days; pulls stored
   by an older server version count from their own date). So expect roughly
   200-300 MB of disk per raid night until then. The app caches the logs
   you open (up to 1.5 GB) in its settings folder.

### Meters and the rules version

The app works out each pull's meters (damage, healing, damage taken,
mitigation, casts, buffs) from every line and appends them to the log it
uploads as one `ROOMFORTY_METERS {json}` line. The payload has three version
fields:

- `v` (4): the shape of the payload. The server only accepts meters of the
  version it knows (`METERS_VERSION`).
- `rules`: which counting rules made the numbers
  (`METER_RULES_VERSION` in `src/parsing/MeterRules.ts`). **Bump it in any
  change that alters a number `PullMeters` produces** (a new `NOT_CASTS`
  entry, a changed absorb or damage-taken rule, a different timeline), and in
  no other change. Meters stored without it count as 0.
- `app`: the app version that counted them, so you can tell which build made
  a pull's numbers.

The apps send their `rules` in the `/backfill/check` and `/backfill` bodies and
as `?rules=` on the log upload. The server keeps the newest rules' meters for
a pull: stored meters from older rules make the pull "missing" again for an
app with newer rules, which re-sends the log once (the backfill lock gives it
to one raider). The full log is not sent again: the `/backfill` answer carries
`hasFull`. A re-upload refreshes only the log, report and meters: the pull
keeps its id, number, chosen raider, uploaders (a refreshing raider is added)
and Discord post (never a second one). A log whose meters have older rules than
the stored ones never replaces them. A refresh whose analysis fails changes
nothing and is counted (`refreshFailed`); after 3 failures on the same server
code the pull stops being asked for. `pull.metersRules` and `pull.metersApp`
are in the pull list.

The backfill remembers which log files it has checked (file size and time,
plus `METER_RULES_VERSION`), so a bump checks every file of the last week
again. `/backfill/check` answers with the `rules` it applied; an app only
writes the new marker when the server echoed rules at least as new as its
own. A server that hasn't been updated yet doesn't, so the app looks at such
files again (every few hours while it runs) and re-sends as soon as the
server is updated, whichever of the two was updated first.

Raiders can turn **Send my Logs** off in Settings → Game → Game Settings. Pulls are
only captured on retail raid difficulties, and the server only reports on
the difficulties in `GUILD_CLOUD_PULLDESK_DIFFICULTIES` (Normal, Heroic and
Mythic by default; `mythic-only` for just Mythic).

## The boss's health line (for the addon's pace bar)

Next to the coarse `bossHpCurve` on the report page (whole percents, at most one
every 5 s, the enemy with the most health), every report has `pace`:
`{ step: 3, bosses, npc, left, hp, healed? }`. `hp` is the boss's health in tenths of
a percent every 3 s, `left` what it had at the end, `healed` says it got a second health
bar (20 points or more above its lowest). `hp` then stops where the boss was last 10 points
above that lowest, as a pull that gets to the new bar sooner would read as almost a whole
bar behind. After a smaller heal it goes on. What the addon gets of it: [AddonSync.md](AddonSync.md#pace).

- **One boss.** The boss is the enemy with the most health among those hit in the
  first 10 s. `bosses` counts it and every other enemy with at least 30% of its health,
  unless there are more than 3 of that kind. Only with exactly 1 there is an `hp`.
  0: nobody clear (the boss came later, or the log has no end). Friends and
  whatever a raider controls don't count.
- **Holes.** If the boss lost more than 5 points in over 15 s without a hit in the
  log, `hp` stops there instead of making it up.
- **Older reports** get it from their logs, once. After an update the server reads the
  kept logs (30 days) again: a minute after the start with the clean-up, one pull at a
  time, first the last kill and the best wipe of each boss, and only while nothing else
  is being analyzed or uploaded. Our own sims don't stop for it. It adds `pace` and
  leaves the rest of the report as it is. A restart goes on where it stopped (`[pace]
  Reading the boss's health in N older pulls`). Pulls whose log is gone stay without.
- **Going back to an older server** is safe. It ignores `pace`; a report it makes
  anew has none, and is read again after the next update (`prepVersion` on the pull).

## Boss timelines (for cooldown plans)

`GET /api/guild/:guild/plans/timeline?encounterId=&difficultyId=[&pullId=]`
(`planView`) answers what the boss side cast and when, from one pull's full
log: `{ timeline, pull, pulls }`. Without `pullId` it is the newest kill of that
boss and difficulty that has a saved timeline or a full log (imported pulls
never count; flex Mythic counts as Mythic); `pulls` lists up to 50 pulls of the
boss (kills and wipes, newest first, resets left out) that have either, so an
officer can pick another. Resets (pulls under 10 s) are left out of `pulls`
and cannot be asked for by `pullId`. The contract's 400/404 messages apply.

- **Where it lives.** `<storage>/pulldesk/timelines/<pullId>.json`, written once
  and kept for good: the daily log clean-up deletes only `pulldesk/logs` and
  `pulldesk/full` (a test checks). A damaged file is built again if the full
  log is still there.
- **When it is built.** On first request, or in the background: when a kill's
  full log is stored (`onFullLog`), and once after start-up (30 s later) for
  every kill that has a full log and no timeline (or an older one, see "File
  versions"), newest first, one at a time
  (`[pulldesk] Built N boss timelines`). Builds run in the analysis worker
  thread (`pool.run('timeline', ...)`, `GUILD_CLOUD_ANALYSIS_WORKER=off` runs
  them inline). Requests for one pull share one build; a request's build goes
  before background ones.
- **Which enemies and casts count.** `boss-timeline-extract.mjs` is a port of
  the app's rules: the bosses are the enemy the raid hit hardest plus any enemy
  with at least 30% of the top max health that has at most 3 copies
  (`enemyInfo`); `cast` is SPELL_CAST_SUCCESS without procs (`NOT_CASTS` and
  friends, copied from `MeterRules.ts`), with a spell cast again within 1.5 s
  one mark (`bossCasts`); `begin` is SPELL_CAST_START with the same 1.5 s rule
  and no proc filter. Both kinds are kept (the app's marks are the `cast`
  ones), at most 5,000, time order. `abilities[id].count` is the number of
  `cast` entries (or `begin` for a spell only seen starting). Times are seconds
  from ENCOUNTER_START in 0.1 s steps, the same float rounding the Logs page
  uses. `BossTimelineParity.test.ts` and `boss-timeline.test.mjs` hold the same
  numbers from two real logs; change them together.
- **How long a cast lasts.** A channel or a ground effect logs its success at the
  start and then only damage, so a `cast` gets its length from the damage that
  follows: `e` (the last tick) and `ticks` (each one, the first 100). A tick is a
  spell hit on our side (raiders, pets; absorbed and immune ones too) from the
  same enemy or its summons, and hits within 0.3 s are one. Damage with the cast's
  own spell ID is tried first, then damage with the same spell name, because the
  ticking spell often has its own ID (one that is cast by itself never counts for
  another). It ends at the ability's next entry or after 3.5 s without a tick.
  Under three ticks it is a hit and gets neither. Two limits: a debuff that ticks
  counts too, for as long as anyone has it, and an ability that does no damage has
  no length (auras are not in our logs).
- **Phases.** A log has no phase markers; Time trial finds ours from Warcraft
  Logs' phase transitions of a top kill plus the enemy casts that mark each
  start (`ourPhases`). The timeline does the same with a reference kill read
  from the top-logs cache (`toplogs/rankings.json` and `toplogs/tracks`, a track
  that has phases and enemy casts, which Time trial saves). With none cached
  the timeline has one phase, "Phase 1". The reference must be of the same
  difficulty (rankings are keyed by Warcraft Logs difficulty). The file also
  keeps, privately (never sent), `_enemy` (every hostile cast time by spell) and
  `phaseSource`; when a timeline with one phase is served and a reference now
  exists, phases are found from `_enemy` once and written to the file, and stay
  (cooldowns use phase numbers, so a newer reference never moves them). A file
  saved without `_enemy` is built again once while its full log exists.
- **File versions.** `v` in the file is `SAVED_V` (2 since casts have lengths);
  the route always answers `v: 1`, because the new keys only add. The start-up
  pass and the daily clean-up read the log of an older file again (wipes too),
  while there is one. Phases found from a reference kill are kept as they were.
  Without a log the old file stays and is served as it is. A server from before
  version 2 can't read the newer files: it builds one again from the log when
  someone opens that boss in Cooldown plans, and until then the addon gets no
  timeline for it.
- **Failures and bigger logs.** A build that failed is not tried again for 10
  minutes (a request for that pull answers 500; the newest-kill search skips
  it and tries at most two builds per request, then 404). When a bigger full
  log replaces the stored one, a kill's timeline is built again in the
  background. The daily clean-up first builds any kill timeline still missing,
  then deletes old logs. A request that finds a background build queued starts
  its own high-priority one.

## Boss debuffs

`GET /api/guild/:guild/plans/debuffs?encounterId=&difficultyId=` (`planView`)
lists the debuffs a boss put on our raiders, merged over the recent pulls:
`{ encounterId, difficultyId, pulls, debuffs }`, each debuff with `id`, `name`,
`pulls` (how many it was in), `people` (most in one pull), `tanks` / `healers` /
`dps` (people, summed over pulls), `hits` (times put on someone, average per
pull), `seconds` (longest), `typical`, `stacks`, `refreshed` and `sources`. With
nothing read yet it answers 200 with an empty list. The planner's Aura sounds
view lists them ([AuraRules.md](AuraRules.md#the-page)).

- **Read from the full log**, on the server, so the app sends nothing new. Kills
  and wipes of 30 s or more; not imported pulls or personal runs; flex Mythic
  counts as Mythic. It happens when a full log arrives, in a start-up pass (45 s
  after the start, so pulls already on the server are covered) and in the daily
  clean-up before old logs are deleted. A bigger log that replaces one is read
  again. A log that can't be read is tried again after 12 hours, or after a
  restart.
- **What counts** (`boss-debuffs-extract.mjs`): a debuff on a raider from
  something that is not a player, a pet or under a player's control, or from no
  unit. A spell that our side casts or applies anywhere in the log is left out
  (reflected, mind controlled, or a guardian's); the copy of a raider's boss
  debuff on their own pet doesn't count for that. So a boss debuff that raiders
  pass to each other is missing.
- **Times.** `seconds` and `typical` leave out debuffs cut short by a death or
  the end of the pull, and ones already on at the pull. Both are 0 when nothing
  else was seen. With `refreshed`, the time may be longer than the debuff's own
  length.
- **Where it lives.** `<storage>/pulldesk/debuffs/<encounterId>-<difficultyId>.json`,
  the newest 60 pulls (150 spells each) plus the ids of older ones already read.
  No raider names or ids. Each write keeps a backup in `debuffs/backups` (at most
  one an hour). A damaged file is moved aside as `.damaged-<time>` and the newest
  backup put back; with none it is built again from the logs still there. To
  rebuild a list from the logs yourself, delete its file and its copies in
  `debuffs/backups`.
  When the disk won't give the file (locked, no access), it is left alone and
  the route answers 500.

## Server setup (one time)

1. Update the server code with `update-server.cmd` (see "Updating the
   server" in `GuildCloudServer.md`). No new npm packages are needed.
2. Add the pull desk lines from `.env.example` to the server's `.env`. At
   minimum set `GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL` to a Discord channel
   ID.
3. In Discord, give the bot **View Channel**, **Send Messages** and **Embed
   Links** in the boss channels (or in their category).
4. Restart Node. Reports are stored in `<storage>\pulldesk\`; back it up
   with `state.json`.

Who can edit notes, avoidable spells and channels in the app is set by
`GUILD_CLOUD_PULLDESK_EDITOR_ROLES` (defaults to the live viewer roles,
Raider+ and Officer). Leave it unset rather than empty: an empty value lets
everyone edit.

## Admin page and permissions

The owner (`GUILD_CLOUD_OWNER_IDS` in the server `.env`, Discord user IDs)
gets an **Admin** item under Settings:

- **Permissions by Discord role**: one row per capability (see Analysis,
  edit Analysis, top-guild watcher, watch live, send clips to their own
  channel or any channel, edit personal channels, edit anyone's flags,
  recruiting page, manage anyone's recordings, delete anyone's chat
  messages), one column per role. Someone with several roles gets
  everything any of them allows. The owner always has everything. Saved to
  `<storage>/permissions.json`. Until then each capability uses its old
  `.env` role list (`GUILD_CLOUD_LIVE_VIEWER_ROLES`,
  `GUILD_CLOUD_PULLDESK_EDITOR_ROLES`, `GUILD_CLOUD_COACH_OFFICER_ROLES`,
  `GUILD_CLOUD_RECRUIT_ROLES`). Who can sign in at all stays
  `GUILD_CLOUD_DISCORD_ALLOWED_ROLES`, checked again on every request (roles
  are cached 5 minutes).
- **View as role**: the app sends `X-View-As-Role` and the server answers
  as that role (owner only; the Admin routes ignore it). A pill in the title
  bar shows it, with Exit. A restart always comes back as yourself.
- **Members**: everyone who has signed in, newest first, with a **Sign out**
  button (after a confirmation). It ends that person's sessions on every PC,
  like `POST /api/admin/revoke`; they can sign in again while they keep a
  Room Forty role. The owner can't be signed out here.
- **Combat potions**: the names counted as combat potions.

## Where the plan check gets its assignments

When a pull is analysed (`runAnalysis` in `pulldesk.mjs`), the server looks for
the cooldown plan `<encounterId>-<difficultyId>-<week of the pull's start>`
(`createPlanLookup` in `plans.mjs`, reading through collab so unsaved edits
count; flex Mythic uses the Mythic plan). If it has at least one cooldown on a
raider (row) that is not `inactive`, the check uses it instead of the boss's
pasted note: one assignment per cooldown, `{ name: row.name, spellId, t }`.
Cooldowns timed from their phase (`timer: 'phase'`, or no timer on a plan with
phases) in phase 2 or later are skipped and counted in `plan.phaseSkipped`,
because a combat log has no phases. Without a plan, with an empty one, or with
only inactive raiders, the note is used as before.

The report says which: `plan.source` (`'plan'` or `'note'`; missing on older
reports means the note), and with a plan `plan.planId` and `plan.planVersion`.
The Cooldown plan section shows "Checked against this week's cooldown plan" or
"Checked against the boss note".

A change to a plan rechecks that boss and difficulty's pulls of the plan's
week (last 24 hours, ready, not imported: the limits of a note change), once,
30 seconds after the last change (`collab.onCommit` tells the pull desk). The
recheck runs in the background queue.

## Per-boss settings (in the app)

Open a pull for the boss, then **Boss settings**:

- **Cooldown note**: paste the same note you Send in NSRT. MRT style
  (`{time:1:30}Name {spell:31821}`) and NSRT style
  (`time:90;tag:Name;spellid:31821;`) lines are both read. Lines timed by
  phase (`{time:0:30,p2}`) are skipped for now. Saving re-checks the last 24
  hours of pulls for that boss. A cooldown plan for the pull's week, when it
has cooldowns, is used instead of this note (see "Where the plan check gets its
assignments").
- **Avoidable spells**: spell IDs, comma-separated (or add them from an
  ability's hover card or the Journal, which also records the name so every
  spell ID it hits as counts). Saving re-checks recent pulls now and older
  ones in the background.
- **Discord channel**: the channel ID for this boss's reports. Empty uses
  the server default.

## Test guide

Do steps 1-4 before a raid night; 5-8 happen during it.

1. **Server.** Run `update-server.cmd`. Normal, Heroic and Mythic pulls all count.
2. **App.** Install the build on your PC and at least one raider's PC, and
   sign in with Discord.
3. **Pull desk page.** Open it from the sidebar. It should say "No pulls
   yet", with no error.
4. **Channel.** Set `GUILD_CLOUD_PULLDESK_DEFAULT_CHANNEL`, or set the
   channel per boss once the first report exists.
5. **First pull.** Pull a tracked boss and wipe or kill. Within about 10 s
   of the encounter ending:
   - the pull appears at the top of the Pull desk list,
   - a summary is posted in the boss's Discord channel,
   - the server console shows no `[pulldesk]` warnings.
6. **Watch.** In the report, click **Watch** on a death of a raider whose
   recording you have. Their recording should open about 10 s before the
   death.
7. **Note.** Paste your NSRT note into Boss settings and save. The open
   report should refresh with a Cooldown plan section. Check one assignment
   you know was missed.
8. **Two PCs.** With several raiders running the app, each pull should still
   appear once, uploaded by one raider ("log from …" in the report header).

### If something doesn't work

| Symptom | Check |
| --- | --- |
| Page says the pull desk isn't set up | The server is still running the old `server.mjs`. Copy all three files and restart Node. |
| No pulls appear | The difficulty isn't in `GUILD_CLOUD_PULLDESK_DIFFICULTIES`, nobody has Send my Logs on, or nobody is signed in. The app log shows `[PullDesk]` lines for each pull. |
| Pull appears but no Discord post | No channel set, or the bot lacks Send Messages or Embed Links there. The server console shows the Discord error. |
| Watch is greyed out | You don't have that raider's recording of that pull (not uploaded, or not recorded). |
| Plan check shows "named nobody in the pull" | The names in the note don't match character names. Names are matched without realm and ignoring case. |
