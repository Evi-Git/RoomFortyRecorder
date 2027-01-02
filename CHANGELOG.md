# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.9.203] - 2027-01-02
**Guild server update needed:** after publishing, press **Update server** on the Updates page, or run `update-server.cmd` on the server PC. Pace and debuff pictures need it. The server then reads the pulls of the last 30 days once more in the background, so Pace can take a while to show up.

**Addon users:** restart WoW once after this update (addon `v0.2.15`). A `/reload` is not enough, because there are new files.
### Added
- **Pace (off until you switch it on in `/tk` > Fight counters):** a bar in the fight that shows if we are ahead of our last kill, or of our best pull. Only for fights with one boss. `/tk pace test` shows it.
- **Auras for healers (off until you switch them on in `/tk` > Auras):** raid frames glow when someone has a debuff you can dispel, in the color of its type, and a list shows the debuffs of the whole raid.
- **Pictures for debuffs:** in Cooldown plans, where officers pick aura sounds, a debuff can now also show an icon, a bar, big text or a ring, or a glow on raid frames. The page says which other debuffs the picture can show for. Everyone with Auras on sees them and can hide any of them in `/tk` > Auras.
- **Our own sims know tier pieces:** tokens and the catalyst count with the real tier piece of each class.
- **Test versions:** the owner can switch on "Offer me test versions" on the Updates page and try a version before the guild gets it. Nobody else is offered them.
### Changed
- **The addon's windows look better:** buttons fit their text, switches are round, nothing shines through lists and windows, and the text in the timeline, loot and boss windows is one size bigger. **Outfit** is the new font, with **Urbanist** as another choice in `/tk` > Fonts and look. A font you picked yourself stays.
### Fixed
- **Loot:** if the loot leader is already saved to a boss, the leader is warned, and the raid no longer passes on that boss's drops at once. An answer or award made in the raid is never sent to a party afterwards.
- **In a fight** the addon does less work in the background. With "Highlight the last 3 seconds" off, nothing turns red or amber any more.
- A combat log that can't be read is tried again after 12 hours, not after every upload.

## [1.9.202] - 2026-12-31
**Guild server update needed:** after publishing, press **Update server** on the Updates page, or run `update-server.cmd` on the server PC. Aura sounds and the marks on old sims need it.

**Addon users:** restart WoW once after this update (addon `v0.2.14`). A `/reload` is not enough, because there are new files.
### Added
- **Auras in the game (off until you switch them on in `/tk` > Auras):** boss debuffs on you, on your co-tank, and your own defensives, as icons or bars. Each has its own place, size and look.
- **Aura sounds:** a new tab in Cooldown plans. Officers pick a boss, a debuff our pulls have seen and a sound, and who hears it. It plays in the game for everyone who has Auras on; you can mute any of them for yourself in `/tk` > Auras. The game plays them, so a sound doesn't know the phase and stops after 5 seconds.
- **Ready for patch 12.2 and The Worldcore:** the addon isn't called out of date on patch day, the Dashboard moves to the new raid when it opens, and the new season's Mythic+ dungeons are in. Their timers are from the test realm and can still change.
- **Loot, new season:** sims from last season are marked "sim again" and no longer count. **My wishlist** lists old ranks with a button to clear them.
- **Our own sims, for officers (off for now):** the guild server can sim the raid for the Mythic loot table by itself, never around raid time. It needs SimulationCraft on the server PC; the steps are in `docs/GuildCloudServer.md`.
- **Home button** beside the search box.
### Changed
- **The addon never goes back a version by itself.** Only Repair or your own click on Install does that.
- **"Replace this week's setup" can't be undone any more:** an undo much later took away what other officers had filled in. The dialog says so.
### Fixed
- **Flex Mythic raids (Kith'ix):** Mythic plans, timers, the combat log and loot rolls work there now.
- **A Mythic+ key in a dungeon the app doesn't know** is recorded too, only without the number of chests.
- **The guild server** doesn't start on permissions it can't read, and never overwrites a damaged file it couldn't set aside first.
- Many small things in cooldown plans, Members, the calendar and the pull list.

## [1.9.201] - 2026-12-29
**Guild server update needed:** after publishing, press **Update server** on the Updates page, or run `update-server.cmd` on the server PC. The rest of this update works without it.

**Addon users:** restart WoW once after this update (addon `v0.2.10` and the new sounds). A `/reload` is not enough, because there are new files.
### Added
- **Our own sounds:** countdowns use a recorded voice, with a short sound at zero, and 175 new alert sounds are in every sound list. Callouts still use Windows speech unless you pick the Toolkit voice in `/tk`. The Toolkit installs the sounds with the addon.
- **Boss timers in the game (off until you switch them on):** bars, big text and warnings, in place of BigWigs or DBM. `/tk timers on` starts them, `/tk timers test` shows them and `/tk timers bosses` sets what each ability does. Keep BigWigs or DBM installed for now; while one of them runs, reminders and Blizzard's own timers work as before.
- **The combat log starts by itself** in Heroic and Mythic raids and stops when you leave. In `/tk`, under QoL > Combat Log, you choose where: other raids, dungeons, delves or PvP. A log you started yourself is never stopped.
- **`/pull` and `/break`** work without BigWigs or DBM.
- **Boss timers learn from our raids.** The game hides which ability a timer is, but not how long it is. The addon notes the lengths, and the server compares them with the combat log. No names are saved.

## [1.9.200] - 2026-12-28
**Guild server update needed:** after publishing, press **Update server** on the Updates page, or run `update-server.cmd` on the server PC. The rest of this update works without it.

**Addon users:** a `/reload` is enough after this update (addon `v0.2.9`). If you haven't restarted WoW since addon `v0.2.8`, restart it once.
### Added
- **`/tk timeline` shows how long a boss ability lasts.** A channel or an effect on the ground is a lighter bar after the cast, with a line for each tick when you zoom in. Hover it to read the length and the number of ticks. It shows once the guild server is updated and has read the fight's log again. Older fights whose full log is gone stay as they were.
### Changed
- **The app is called Toolkit now** (by Room Forty): in the window, the tray, the installer and the shortcut. Your settings, recordings and sign-in stay, and the old shortcut is replaced. In the game the commands are `/tk`; `/rf` still works.

## [1.9.199] - 2026-12-27
**Guild server update needed:** right after publishing, press **Update server** on the Updates page, or run `update-server.cmd` on the server PC. Do it before anyone edits reminders with the new version: the old server drops some of the new settings.

**Addon users:** restart WoW once after this update (addon `v0.2.6`). A `/reload` is not enough, because there are new addon folders.
### Added
- **`/rf timeline`:** the boss, your cooldowns and your reminders on one timeline in the game. Drag a line to move it, add your own reminders with the game's color wheel, a spell or an item, and press **Simulate** to see and hear it before the pull. Your edits are yours only and sync to the Toolkit.
- **Cooldown plans, for officers:** set how a line looks and sounds for the whole raid: style, text, icon, color, voice, countdown, sound and whose raid frame glows. Select several lines and change them together. Potions, healthstones and on-use items can be planned too. A raider's own edit of a line still wins.
- **Normal and Heroic raids count.** They show on the Dashboard and in Logs and count for attendance, like Mythic. A run counts as the guild's when at least 10 people of our roster are in it; split groups add up. **Members' own pickup runs stay out.**
- **Loot council in the game (off for now):** our replacement for RCLootCouncil. `/rf loot test` shows the windows with made-up loot, to you only. Keep using RCLootCouncil until we say otherwise.
- **Quality of life** in `/rf`, each off until you switch it on: auto-repair, a battle res tracker and a combat timer.
- **Admin › Members** shows which addon version each person has, and who has none.
### Changed
- **Big Text + Icon** is the new default look for reminders. If you picked another style, it stays.
- An award undone in the game also leaves the loot ledger.
### Fixed
- **Reminders after an intermission** played in the wrong phase, or not at all, with BigWigs or DBM running. They also go on after a `/reload` in the middle of a fight.
- **Apply & Push** arrives whole, also with six bosses at once or when a pull interrupts it.
- **Editing together:** changing something another officer just removed no longer ends in an error page, and edits made while the server is away are kept and tried again.
- **Cooldown plans** follow the new week when a tab stays open over the reset, and clicking into a field no longer changes its time.
- **Setups:** "Start this week" can't be undone much later, which wiped everyone's work since.
- **Loot:** a damaged or locked file can no longer empty the ledger. A new raid's drops are filled in as Blizzard adds them.
- **Addon updates** no longer leave old and new files mixed when a file is locked, and "restart WoW" stays until you did.
- **"Sign in to sync"** and "add your character" no longer show while the app is still connecting.
- **Server updates:** when an update has to be undone, the server is always started again.

## [1.9.198] - 2026-12-23
**Guild server update needed:** after publishing, run `update-server.cmd` on the server PC **twice**. The first run installs the new updater, the second adds the task behind the new button. After that, updates can be started from the app.

**Addon users:** restart WoW once after this update. It carries groundwork for the coming `/rf timeline`; nothing in the addon looks or works differently yet.
### Added
- **Update the guild server from the app** (guild owner only). Updates › **Guild server** has an **Update server** button when the server is behind. It first shows who is live, uploading or having a pull analyzed, then shows progress and the result, also if the app was closed in between. If an update fails, the old version comes back and the card says why.
- **Admin › Activity** lists server updates.
### Changed
- The server updater never runs twice at once, and refuses to start when it couldn't start the server again afterwards.

## [1.9.197] - 2026-12-22
**Guild server update needed:** run `update-server.cmd` on the server PC after publishing. It brings the new recruiting page; the rest of this update works without it.

**Addon users:** nothing to do if you already did a `/reload` for addon `v0.2.5`.
### Added
- **Updates page.** The arrow at the bottom of the sidebar is now always there and opens a page with the app's, the addon's and the guild server's version, and what to do next. The arrow **pulses** when an app update is ready, or when an addon update needs a `/reload` or a WoW restart. It no longer restarts the app by itself: use **Restart to update** on the page.
- **"Waiting for WoW", "Ready to record" and the recording timer** are at the top of **Scene, Raids, Mythic+ and Manual**. Hover for details, the last pull, and Force Stop while recording.
- **Recruiting: pick any mix of classes and specs** instead of one spec, and sort on a phone too.
### Changed
- **More room in the sidebar.** The status card is gone. A single line appears only while you record or when something needs you, worst first. Click it for the details and the fix: sign in, try an upload again, or go to the right setting.
- **Settings › Game › Addon updates** moved to the Updates page. Installing for the first time, uninstalling, auto-sync and the WoW folder stay in Settings.
- **Recruiting lists each player once**, with every spec they play and a parse per spec on each boss. Before, a player was filed under one spec and lost their other bosses. The page also has the app's look, in all 8 colorways. Players show their other specs after the next crawl.
### Fixed
- Home no longer says "All set" for a moment while the guild server can't be reached.
- The Scene preview no longer covers open menus when you switch to the page with one open.

## [1.9.196] - 2026-12-22
**Guild server update needed:** run `update-server.cmd` on the server PC after publishing. Attendance changes, and start dates for new members, begin with that update.

**Addon users:** nothing to do if you already restarted WoW for addon `v0.2.4`.
### Added
- **Post out in the app.** Home › **Next raid** and every night on the **Calendar** have **I'm out** and **I'll be late**, with an optional reason. **I can make it** takes it back. You can also post out for several nights at once, or add time away. You can post until the raid starts; after that, ask an officer.
- **See who's out:** Home lists who is out or late for the next raid and why, the calendar names who is out on each night, and Roster › **Setups** shows the week night by night.
- **Officers** can post for anyone, mark a **No-show**, and see who had no pulls and didn't post out after a raid.
- **Force Stop for the recording test**, in the flask button's menu.
### Changed
- **No more signups.** Everyone is expected at every raid night, so there is nothing to answer when you're coming. Old answers of "Can't make it" and "Late" still count; the others read as In.
- **Attendance:** everyone counts as there, playing or on the bench, unless they posted out or an officer marked a no-show. Posting out lowers the rate, and no-shows are listed separately.
- **New members' attendance starts at their first sign-in to the app.** Everyone who had signed in before this update keeps their full history.
### Fixed
- The recording test no longer cuts off a real pull that starts while it runs.

## [1.9.195] - 2026-12-21
**Guild server update needed:** run `update-server.cmd` on the server PC after publishing. Until then the app works as before, but personal edits don't sync.

**Addon users:** the Toolkit updates the addons to `v0.2.3`. It adds a new file, so **restart WoW** once instead of a `/reload`.
### Added
- **Your personal edits follow you.** Your pasted notes and your changes to your own reminders (mute, hide, retime) are now saved to the guild server when you `/reload` or log out. They come back after a reinstall or on another PC. Only you see them, and the guild plan never changes. If you changed the same boss on two PCs, the newest change wins. The in-game editor for those changes comes in a later update; for now `/rf personal test` makes sample ones.
- **Cooldown plans › My personal edits:** lists your edits boss by boss. **Dismiss** one, **Clear boss**, or clear all your pasted notes; the change reaches the game after your next `/reload`.
- **Edits to removed lines are kept.** If an officer removes a line you had changed, your edit stays, marked "Your edit to a removed line", until you dismiss it.
- **`/rf personal`** lists your edits in chat. `/rf personal test` mutes one of your cooldowns and moves another 2 seconds earlier. `/rf personal clear <encounter ID>` clears one boss.
- **Room Forty QoL** (new addon module): auto-invite on a whispered keyword, consumable drop notices, and spell and item IDs in tooltips. Find it in `/rf` › **QoL**. Auto-invite is off by default. This was released as addon `0.2.2`, which 1.9.194 couldn't install.
### Fixed
- **Addon updates install by themselves now.** In 1.9.194 every check for a new addon failed with "coerce is not a function", so addon `0.2.2` never arrived. Toolkit 1.9.195 fixes the check and brings the newest addon with it.

## [1.9.194] - 2026-12-18
No guild server update needed if the server already runs 1.9.192.

**Addon users:** the Toolkit updates the addons to `v0.2.1`. A `/reload` is enough.
### Added
- **Addon updates without a Toolkit update:** from now on, addon fixes can ship on their own. The Toolkit checks for a new addon at startup and every 30 minutes, installs it when auto-sync is on, and tells you to `/reload` (or to restart WoW, only when that's really needed). **Settings › Game › Addon updates › Check now** checks right away.
- **Warning Style:** before each of your reminders, hear either the spoken countdown (default, unchanged) or **one sound** at the warning time. Pick the sound under **Settings › Core › Audio & Muter › Warning Sound**: built-in WoW sounds, or any sound from BigWigs, DBM or a media pack. "Spoken Countdown" is now "Warn Before Reminders" and "Countdown Start" is now "Warning Time"; your settings carry over.
### Fixed
- **"Font not set" Lua errors are gone:** `/rf preview` no longer throws, and neither do Big Text reminders or the settings sidebar.
- **Uninstalling the addons always sticks**, even if an update was downloading at the same moment.
- Installing or repairing the addons shows one clear message about `/reload` or restarting WoW, not two.

## [1.9.193] - 2026-12-16
No guild server update needed if the server already runs 1.9.192.

**Addon users:** after the Toolkit updates the addons (now `v0.2.0`), **restart WoW fully**. `/reload` alone may not load the new files.
### Added
- **Preview Mode (`/rf preview`):** shows every reminder group and the raid note with sample data, so you can drag them into place and adjust each one from its own gear panel.
- **Break timer:** `/rf break <minutes>` (leader or assistant; `cancel` ends it) shows a movable break bar. It works both ways with BigWigs and DBM. Turn ours off in **Profiles & Ready Check** if your boss mod already shows one.
- **Raid-frame glow and ready-check assignments from raid notes:** `glowunit:` glows the named raiders' frames while your reminder is up, `assign:` lines show your assignments on the ready check, and `colors:` now colors your reminders.
- **Profiles:** create, switch and delete profiles in the addon settings.
### Changed
- **New look for the addon:** settings, the mover, the paste window, reminders and the raid note all use Atmospheric Glass. The WoW-native skin is gone.
- **Separate positions** for bars, icons, big text and circles. The raid note is hidden outside raid unless you turn it on, and can show everyone's lines, only yours, or just the text.
- **Version check (`/rf ver`)** is now a table of the whole group, including who didn't answer, and can track other addons.
- **Pasted notes add to the guild plan** instead of replacing it. Repeated lines are dropped, the note shows how old the paste is, and `/rf paste clear` removes it.
### Fixed
- **Spoken countdowns stay on time.** Numbers no longer fall behind or push spell names to the end. A number that would talk over a callout is skipped, and "Prefer Spoken Voice Over Sound Pack" now applies to countdowns too.
- **`/rf pull cancel` cancels the pull timer** (so do `stop`, `off` and `0`) instead of starting a 10-second one, and a typo no longer starts a timer. In a raid, `/rf pull` needs leader or assistant.
- Reminders create far less memory garbage during a pull.
- `/rf test` puts back what was loaded before, can't start during a pull, and now runs 25 seconds.
- If the guild server is too old to sync plans, the addon now says so, and the Toolkit syncs by itself after the server is updated.
- The addon manager lists a leftover `RoomForty_Probe` developer addon with a Remove button.

## [1.9.192] - 2026-12-14
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Room Forty WoW addon suite (`RoomForty` + `RoomForty_Reminders` + `RoomForty_Data`), bundled right in the Toolkit (Wave 6.1a).** Replaces NSRT / TimelineReminders for cooldown plans and reminders, synced automatically from the guild server.
  - **Guild server addon sync (`GET /addon/bundle`):** builds a per-caller bundle with this week's and next week's cooldown plans, boss timelines, roster alt aliases, and permission-scoped loot data (raiders only ever receive their own wishlist/sims/ledger; officers receive the full roster). Live `addonBundle` updates, reconnect catch-up, and ETag/304 caching keep `RoomForty_Data/Data.lua` fresh without re-downloading unchanged data. Officers' Toolkit also watches `SavedVariables/RoomForty.lua` (read-only) for future addon loot awards.
  - **Bundled Addon Manager (Settings → Game):** finds your WoW `_retail_` folder automatically (from Retail combat logs, Battle.net `product.db`, or a manual folder override) and lets you install, update, repair, or safely uninstall only `RoomForty*` folders with per-file SHA-256 verification. Uninstalling pauses auto-sync and keeps your `SavedVariables` settings and other addons untouched; installing again from an uninstalled state re-enables auto-sync and syncs raid data right away. Pending updates and file repairs also surface in the sidebar.
  - **Plan Editor & My Assignments sync status:** shows when a boss plan is synced to WoW (`/reload` for raiders, `/reload` or Ready Check to push for officers) and flags weeks outside the synced bundle.
  - **In-game `RoomForty` Core & `RoomForty_Reminders` (`v0.1.0`, Interface `120107`):**
    - Four reminder display modes (Text, Bars, Timeline Strip, and Icon Row) plus a scrollable Note panel, `/rf unlock` draggable anchors, Atmospheric Glass and Native Blizzard skins, and 3-tier settings provenance (Guild Default → Personal Override → Guild Updated with one-click reset).
    - Sequential TTS queue (no overlapping speech on Midnight 12.1.7, `OGG > TTS > Sound` pipeline, and optional combat Dialogue/SFX muter using per-file `MuteSoundFile` with crash-safe CVar recovery).
    - BigWigs and DBM phase hooks with automatic static timeline phase fallback when a boss mod is absent or silent, plus Ready Check checks (consumables, runes, Warlock gateway) and `/rf ver` version checks.
    - Officer live plan pushes over chunked `RF40` addon comms (queued across combat/encounter lockdown, officer-authorized, monotonic `planRev`, raid-gated Ready Check auto-push, `/rf push clear`) and `/rf paste` NSRT note fallback.

## [1.9.191] - 2026-12-13
No guild server update needed.
### Changed
- **A new look for the whole app (Atmospheric Glass).** Every page moves off the old brass-on-walnut style onto one shared visual language, and the app has a new icon.
  - **8 colorways** in **Settings → Application → Appearance**: Champagne Titanium (the new default), Pure Obsidian, Void Spire, Abyssal Astral, Forge Ember, Forest Dusk, and two light ones, Alabaster Glass and Warm Linen. Each PC saves its own choice.
  - **Glass** (Rich, Subtle or Solid) sets how much the sidebar, top bar, menus and popovers blur what's behind them. Solid turns blur off, which can help on slower PCs. Tables, cards and data never blur.
  - **Motion** (System, On or Reduced): System follows Windows' animation setting. Reduced stops every animation and shows still versions of spinners and progress bars.
  - **New layout:** the sidebar now runs the full height of the window and folds to a slim icon rail, with an always-visible button to unfold it. Upload progress shows in the sidebar as a bar, or as a ring when the sidebar is folded. Scrollbars and sticky headers no longer hide behind the window buttons.
  - **Calmer loading:** new spinners, progress bars and loading placeholders shaped like the content they're waiting for, with no more pulsing text. Recording shows a red REC dot.
  - **Every page restyled:** Home, Dashboard, Recordings and the video player (glass controls over the video), Logs, Top Logs, Plans, Roster, Calendar, Loot, Watch Live, Settings, Scene Editor and Admin all use the same cards, tables, buttons, tabs and status pills. Dropdowns, pickers, tooltips and chart hovers float on glass.
  - **Easier to read:** text, class colours, chart colours and status colours are checked to stay readable in every colorway, including the light ones. Numbers line up in columns.
  - **New app icon:** a champagne-gold 40 keyhole on an obsidian tile, in the taskbar, tray and installer.

## [1.9.190] - 2026-12-06
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Loot (Raid → Loot): wishlists, sim imports, loot ledger and council overview, replacing WoWUtils.**
  - **My wishlist:** pick any character on your Roster card, browse the season's raid loot by boss or by slot (with an approximate spec usability filter), rank items (BiS, Major, Side, Catalyst, Do not want), add notes, cross off drops you already have, and mark per-boss Want in preferences.
  - **Raidbots & QE Live sims:** paste a Raidbots Droptimizer or QE Live report link to preview and import upgrade gains right onto your wishlist, with target-count switching, catalyst and Great Vault labels, "M+ covers it" hints, an Other / tier group for unmapped drops, and re-sim hints when your armory item level moves.
  - **Ledger:** import RCLootCouncil exports (with preview and duplicate/deleted-row protection) or add, edit and delete drops by hand. View by table, player or boss with season filters and council vs bonus/personal counts. Raiders see their own drops; officers see the full team.
  - **Team overview (officers):** see who wants each boss's drops (rank, sim gain, already got), a per-player summary grid (sim ages, ranked counts, loot by kind), and a Boss × Raider matrix with live updates.
  - **Loot settings (officers):** configure tracked content types, seasons and raid instances, and how RCLootCouncil responses map to loot kinds.
  - **Outside the Loot page:** **Home** adds a **My loot** card showing your sim ages and top 3 upgrades for the next raid; **Roster → Setups** shows display-only sim gain chips per seat and a seated boss total (officers); **Roster → Report** adds a **Sim age** column (officers).
  - New permissions **See loot** and **Manage loot**, seeded from the ranks that can view and edit the roster.

## [1.9.189] - 2026-12-06
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Calendar (Raid → Calendar): raid nights, signups and attendance, in place of WoWUtils.** There is no Discord posting or reminders yet.
  - **Calendar:** a month view of our raid nights. Open a night to see everyone by answer (Present, Late, Tentative, Absent, Standby, or Pending if they haven't answered) and give your own answer with a note. Answer several nights at once, and add time away: you read Absent on those nights unless you answer one yourself.
  - **Home:** a Next raid card to answer in one click.
  - **Roster → Setups:** badges on each row show the week's answers, and "Bench everyone Absent" seats out everyone who is Absent all week.
  - **Schedule (officers):** set the weekly raid nights in the guild's time zone, add one-off nights, and cancel or restore a night. A change applies from a date you pick, so past nights keep their time and their answers.
  - **Attendance:** everyone sees the whole team's attendance, worked out from our logs: attended, benched, excused, no-show, no answer or no logs, per night and as a rate over the last 4 or 8 weeks, this season or a custom range. Officers can mark someone Benched or Excused on a night. Names in our logs that don't match a roster card are listed, never guessed.
  - New permissions **See the calendar** and **Run the calendar**, given to the ranks that can view and edit the roster.

## [1.9.188] - 2026-12-05
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Changed
- **Names instead of ids, across the app.**
  - Admin → Activity keeps the names of characters and people in link, unlink and claim entries, so an unlinked character no longer shows as its lower-case key and a removed member's history still names them. Entries from before this update keep the old wording.
  - The Cooldown planner, Home and the NSRT copy use a boss's name from any difficulty before "Boss <id>". A plan that won't load names its boss. Flex Mythic reads Mythic.
  - Plans spell out classes ("Death Knight") and name specs ("Restoration Shaman") on assignments.
  - On the Dashboard, a note saved under the wrong boss names both bosses, a missed cooldown in the Discord post shows the spell's name, and Boss settings shows the default channel as #channel-name.
  - "Viewing as" shows the rank's name, never its id.
  - Logs tooltips drop talent node, item and enchant ids, and a mob's id shows only when two mobs share a name.

## [1.9.187] - 2026-12-05
### Changed
- **Admin → Activity names what was edited.** Plan edits read "on Kith'ix (Mythic, week of Dec 1)" instead of the plan's raw id, setup edits "(Mythic, week of Dec 1)", and roster edits "roster edits". A week from another year names the year. If the boss names can't be read, a plan shows as "boss <id>" until Refresh reads them again.

## [1.9.186] - 2026-12-05
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Admin → Members: Remove from list.** Once someone is signed out, their panel offers Remove from list. They leave the Members list and lose any permissions set for them by hand; their characters stay linked to them, and their recordings and pulls aren't touched. It isn't a ban: if they still have a Discord role that can sign in and sign in again, they come back. Sign-outs and removals show in Activity with the person's name.
### Fixed
- **"Ranks unknown" in Admin → Members, and failed role checks when apps connect.** The guild server asked Discord about everyone's roles at once and Discord turned most of the calls away. It now asks Discord's member list once for everyone (this needs the bot's Server Members intent; without it, one person at a time), waits when Discord asks it to slow down, and keeps the whole wait under 8 seconds.

## [1.9.185] - 2026-12-05
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Roster, "Add a character": the guild's members in game.** Besides characters seen in our pulls, the list now offers Room Forty's members from Blizzard's guild roster (Zul'jin), with their realm, class and level. Nobody is added by themselves: you still pick your own characters. If Blizzard is slow or can't be reached, the other dialogs don't wait for it, the pulls still suggest, the dialog says why, and it asks again the next time you open it.
### Fixed
- **Roster Report: characters with no realm** take it from the guild's member list when one member has that name, so they're looked up instead of showing "Add the realm…".

## [1.9.184] - 2026-12-05
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Changed
- **Cooldown planner: casts timed from a phase keep their phase time.** A cast set to "From phase" (P2 + 0:20) now stays 20 seconds into phase 2 when the plan's reference kill changes, in the timeline, the grid and the Northern Sky Raid Tools note, as WoWUtils does. Casts set to "From pull" keep their time from the pull. Switching a cast between the two no longer moves it.
- **Damage Prevented is worked out again for older pulls.** Mitigation that stacks or replaces another buff is now counted correctly, so the app re-sends its pulls' meters to the guild server once after the update.
- **Top logs:** fetching rankings that aren't cached yet counts toward your hourly limit, like other Warcraft Logs requests.
### Fixed
- **Guild server reliability:** clean-up runs never overlap or lose track of a recording whose cloud delete failed; uploads, re-analyses and settings changes to the same pull no longer race; icon, item and encounter caches save safely and recover from a failed lookup; bad requests get a clear error instead of filling the log; shutdown saves coaching notes too; recruiting and Time trial crawls stop promptly when the server stops. After the update, the first recruiting crawl asks Warcraft Logs once more for reports it had already cached.
- **Spell icons and tooltips on Cooldown plans and Recordings** now load for every signed-in member, not only those who can see analysis.
- **Recordings and disk space:** the size limit never deletes a recording because its details couldn't be read for a moment, frees only as much as it needs, and saves recording details, the backfill list and the icon cache safely.
- **Main app:** fewer silent failures in uploads, kill videos, live viewing and the updater; hotkey capture can't get stuck; combat log fixes for unknown difficulties, end-of-month dates, Mythic+ upgrade levels and death times.
- **Logs, Dashboard, Live and Admin:** spell names and icons update as soon as they arrive, filter expressions reject invalid operators, "Try again" reloads straight away, "Re-run" is only offered to those who can edit, Admin edits can't get stuck, and loading and error states show on Trends, Meters and the boss journal.
- **Settings and recordings:** several video players and windows no longer turn off each other's listeners, the game preview stays hidden while any menu over it is open, hotkey and setting changes save when you leave the page, and tags save when you close the dialog.
- **Polish:** error text uses the readable error colour everywhere, "Run update-server.cmd" wording is only shown to the owner (not while viewing as a role), the server version check picks up a reconnect, hardware encoders sort first, ability icons recover after a server outage, and Kill video can't start with no recordings.

## [1.9.183] - 2026-12-04
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Roster.** A new page in the Raid group (or Ctrl+K "roster", "setups", "team report") replaces WoWUtils' Raid Team, Roster Setups and Raid Team Report. This is a first version of each part; we'll go over them one by one.
  - **Raid team:** players by role, each with characters marked Main, Alt or Inactive, and an overview of roles, classes, armor types, missing raid buffs, Bloodlust, battle res, movement and immunities, item level and who is under the gear floor. Officers start it from the guild's members and add, rename, reorder or remove players; raiders add their own card and keep its note and characters (up to 8) up to date.
  - **Setups:** who plays which boss, one sheet per difficulty and raid week, with pinned players, the character each one brings, counts and warnings per boss and a link to that boss's cooldown plan. **AutoComp** fills the week from role targets, raid buffs, Bloodlust and battle res, keeps pins and rotates the bench fairly. Lock the comp, start this week fresh or from last week. The cooldown planner's roster dialog can use the week's setup.
  - **Team report:** item level, gear, enchants and gems, raid progress and Mythic+ for every character, with chips for what needs attention. Data comes from the Blizzard armory, Raider.io and our own logs (gear from logs when the armory has none, this week's kills, a Great Vault estimate). Officers can refresh the whole roster or one character.
- **Roster permissions:** "See the roster" (which also lets you edit your own card) and "Edit the roster and setups". Ranks that can see cooldown plans get the first, and ranks that can edit every plan get the second, the first time the new server starts.

## [1.9.182] - 2026-12-04
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Changed
- **Claimed characters stay locked to your account.** Once a character is claimed on a Discord account, only an officer can reassign it from Admin → Members; refused claims are logged in Admin → Activity.
### Fixed
- **Guild server reliability & permissions:** "View as" is now enforced on shared documents, reading a plan no longer makes extra server backup copies, shutdown flushes and PullDesk saves write safely without losing data, and live connections close immediately when an owner's rank or role-map save removes someone's sign-in.
- **Cooldown planner:** Carrying last week's plan forward no longer races with edits, live edits drain and recover cleanly if the connection drops, exported phase times follow the reference pull, timeline sticky columns and interrupted drags behave cleanly, and the Dashboard plan check handles on-time casts and dead players accurately.
- **Permissions, View as & UI:** Live permission updates reflect immediately across every page, the "View as" banner no longer overlaps the tab strip, Ranks & permissions tracks unsaved edits and retries cleanly, Admin keeps its state when switching tabs, Home cards keep cached data across sign-in reconnects, Ctrl+K Command Palette modal focus is fixed, and Analyze edge cases are fixed.
- **Live connection & sign-in:** Live reconnects back off with jitter and recover cleanly after sleep/wake or quiet periods, signing out clears auth cooldowns right away, "View as" verifies with the server before applying, sign-in/401 races and PullDesk session resets are fixed, upload/server health reports accurately before sign-in, and LiveEvents state is included in diagnostic bundles.

## [1.9.181] - 2026-12-01
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps.
### Added
- **Cooldown plans.** A new page in the Raid group (or Ctrl+K "cooldowns") replaces WoWUtils' planner. One plan per boss, difficulty and raid week, and several people can edit it at once: changes show up for everyone within a moment and save as you go. Ctrl+Z / Ctrl+Shift+Z undo and redo your own changes. Everyone sees every plan and can move their own cooldowns; officers change everything.
  - **Timeline:** the boss's abilities from our newest kill (officers mark each as raid damage, tank hit, soak, debuff or movement, or hide it), phases, and each raider's cooldowns with how long they last and when they're ready again. Casts placed while still on cooldown are marked red. Click a row to place, drag to move, right-click to remove, Ctrl+C / Ctrl+V to copy, arrows to nudge.
  - **Grid:** raiders down the side, boss casts across the top, with a spell palette and stamp mode for quick placing, and a coverage row that shows how many healing and raid cooldowns cover each boss cast.
  - **Per cast:** the boss cast it covers, a timer from the phase or from the pull, a countdown, and reminder text.
  - **General assignments:** text reminders for everyone, a role, melee or ranged, a group, a class, a spec or one raider.
  - **Roster:** add the raiders seen on the boss lately, or by hand; mark someone absent and they're left out of the note.
  - **Copy for Northern Sky Raid Tools:** this boss's note, just your own reminders, or every boss this week at this difficulty.
  - **Raid weeks:** this week, next week and earlier weeks; carry last week's plan forward.
  - **My assignments** lists your cooldowns and reminders in order, and **Versions** shows who changed what.
- **Your cooldowns this week** on Home.
### Changed
- **The Dashboard's cooldown plan check uses this week's plan from the Toolkit** when it has cooldowns, and the pasted boss note otherwise. Changing the plan re-checks that week's pulls of the boss.

## [1.9.180] - 2026-12-01
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps. This is the groundwork for the cooldown planner; the planner itself comes in the next update.
### Added
- **Cooldown plans on the guild server.** One plan per boss, difficulty and raid week, edited live by several people at once. Everyone can see plans and move their own cooldowns; officers can change everything and start new plans. Every change is checked by the server.
- **Boss timelines from our own kills.** The server reads what the boss cast and when from the newest kill's full log (an officer can pick another pull), and keeps each timeline for good, so it outlives the 30-day log clean-up. New kills get theirs as soon as their full log arrives. Phases come from the boss's Warcraft Logs top kill once Time trial has fetched one.
### Changed
- **Your characters on Home finds you by your Discord account**, not your display name, so two members with the same name no longer hide the card.
- **Server updates save open work first.** From this version's updater on, `update-server.cmd` asks the server to write shared plans, the activity log and who's online before stopping it. (The update that installs 1.9.180 still runs the old updater.)

## [1.9.179] - 2026-12-01
No guild server update needed.
### Added
- **Home.** The app now opens on "Your week". A reload (Ctrl+R) still returns to the page you were on.
  - Chips at the top for anything that needs you: recorder not ready, guild server or app update, failed uploads. They use the same wording as the status card, and some link straight to the setting that fixes them.
  - Cards for your last raid night (pulls, kills, wipes, best pull per boss, new pulls since you last looked), bosses this tier with links to their pulls and top logs, who is live, your characters, and this week's recordings.
- **Ctrl+K to jump anywhere.** Press Ctrl+K on any page, even in a text box, to search or jump to:
  - a page or a recordings category;
  - a boss's pulls on the Dashboard, its top logs, or its last pull in Logs (Kith'ix, kithix and kith all work);
  - a setting, by the words you'd type ("combat log", "mic", "upload", "hotkey");
  - Go live or Check for updates.
  - Enter opens, Ctrl+Enter opens in a new tab, Esc puts you back. Recently opened items come first.
### Changed
- **A new sidebar.** Search box on top, then Home, then the Review group (Dashboard, Logs, Top logs) and the Media group (Raids, Mythic+, Clips, Manual, Instant replay, Watch live). Groups fold.
  - The recorder status and Go live sit at the bottom, and only the page list scrolls.
  - Settings and Scene moved to the icon row at the bottom.
  - One page is highlighted across the whole sidebar.
  - Folded to icons, the sidebar shows more pages at small window sizes and keeps the current page in view.
- **Status hover cards open to the right of the sidebar**, so they're never cut off.
### Fixed
- **Arrow keys and Ctrl+A typed in a text box no longer move the recording selection** in the list behind it.

## [1.9.178] - 2026-11-30
**Needs the guild server update (`update-server.cmd`).** Update the server first, then the apps. Nobody's access changes on update: your current permission table (or the `.env` role lists) becomes ranks automatically, and nothing is saved until you press Save. Includes 1.9.177 if that draft wasn't published.
### Added
- **Ranks and per-person permissions.** Permissions now belong to ranks (such as Trial, Raider, Officer). Each Discord role either lets its members sign in with a rank, adds a rank to people who can already sign in, or does nothing. When someone's Discord role changes, their rank follows. You can still allow or deny any single permission for one person.
- **The Admin page has Members, Ranks & permissions and Activity tabs.**
  - Members shows who is online, each person's app version (with an "Out of date" flag), when they were last seen and their characters. Open a person to allow or deny single permissions, link or unlink their characters, or sign them out.
  - Ranks & permissions is a ranks × permissions grid (add, rename, reorder, delete) with each Discord role's choice, a warning when a change would take access away from people signed in, and Reset.
  - Activity shows who changed what (kept 13 months).
  - "View as" now picks a rank.
- **Live connection to the guild server.** Each signed-in app keeps one light connection open, so permission changes reach that person's app within a second or two and the Members list updates as people come and go. If the connection drops, the app reconnects and catches up.
- **Characters are linked to people.** After a pull is sent, the app tells the guild server which character you played; officers can link characters by hand.
- **New permissions for the coming cooldown planner:** See cooldown plans, Edit their own plan rows (everyone by default), Edit everyone's plan rows and Link characters to people (officers by default).
- **The guild server can hold shared, live-edited documents** (the groundwork for the cooldown planner).
### Changed
- **Someone with no role that can sign in has no access at all**, including per-person permissions, the recruiting web page and watching live streams.
- **The server warns when a Discord role in the sign-in list no longer exists** (renamed or deleted), and won't save a list where none of them do.
- **Reset to defaults lasts across a server restart.**
- **Signing someone out closes their live connection at once**, also from the server's admin revoke routes.

## [1.9.177] - Unreleased
No guild server update needed. Includes 1.9.176 (never published).
### Added
- **Analyze has a hand-picked starting layout for every spec**, modelled on WoWAnalyzer's guide and checked on 54 of the guild's own Mythic and Heroic pulls. Each spec now gets 8–17 widgets under headings (Core, Rotation, Procs, Cooldowns, Defensives, Breakdown) instead of 4–7: DoT and buff uptimes, procs used, cooldown windows, and cast efficiency where the cooldown really is fixed. Spells whose cooldown is reset or shortened in play show how many times they were cast instead. Your own layout and the guild preset still come first.
- **Buff uptime can follow your DoTs on enemies, and your HoTs or shields on others** (Moonfire, Agony, Lifebloom, Earth Shield), and can show how many targets had it on average (Atonement, Renewing Mist, Riptide, Ebon Might, Prescience).
- **Uptime and proc widgets can have a target** and turn green or amber against it, like Cast efficiency. An uptime with no target isn't coloured.
- **Section headings** over widgets, and a Section field in the widget builder.
- **Active time shows how many casts were cancelled.**
### Fixed
- **Procs that stack are counted per stack** (Killing Machine, Clearcasting, Demonic Core, Fingers of Frost): each stack is a proc, a proc gained at the cap is lost, and a cast that takes every stack spends them all. A channel that starts as the proc drops (Power of the Dark Side into Penance) counts as using it, and each cast spends one proc.
- **Cast efficiency counts both forms of a spell on one cooldown** (Blade Dance and Death Sweep, Solar and Lunar Eclipse), and uses the cooldown that matches your talents (Divine Toll with Quickened Invocation, Anti-Magic Shell with Anti-Magic Barrier).
- **A cooldown that only shows up as a buff** (Doom Winds) opens its window.
- **Resource waste only counts your own gains**: someone else's Mana Spring landing on your full mana bar was counted as your waste.
- **Switching a widget's kind in the builder** no longer keeps settings from the old kind that could change what the new one counts.

## [1.9.176] - Unreleased
No guild server update needed.
### Fixed
- **Cooldown plan shows the spell's name for missed assignments.** A spell nobody cast in the pull has no name in the log, so the row showed "Spell 383013"; it now looks the name up (e.g. Poison Cleansing Totem) and still opens Wowhead when clicked.
- **"Who was missing something" is only green when nobody was.** One raider missing out of 20 showed in green and read as fine; any missing raider now shows amber (~) or, past a quarter of the raid, red (!). Nobody missing shows "✓ None".
- **Changelog:** the 1.9.173 note on Top logs clean-up now says it also runs a few minutes after the server starts, not only after each daily crawl (as `docs/TopLogs.md` already said).

## [1.9.175] - Unreleased
**Needs the guild server update (`update-server.cmd`)** for the Top logs boss check. The app still works with the older server until then.
### Changed
- **The Dashboard's report sections match the rest of the app.** Defensives, Cooldown plan, Avoidable hits and Consumables & buffs now share one look with the Deaths list: one card per section with its summary line on top, the same column labels, rows and expand arrows. Times show as m:ss in the app's own font. Green means on time, yellow late or early, red missed or died. The blue "Personal" and "External" tags are now plain tags. "Who was missing something" is a table like the other sections.
- **The sidebar has a "Live" heading** above Instant replay and Watch live, and **the Admin page moved to the icon row at the bottom of the sidebar** (brass icon, owner only), so the whole sidebar fits on a 900-pixel-tall window again.
### Fixed
- **The "update available" notice follows the app's language**, and a cloud video that arrives unchanged no longer kicks you out of full screen.
- **Video player keyboard shortcuts act on the video you're looking at**, also with several tabs open.
- **Live chat keeps working in every open tab.** Changing video or closing a tab no longer stops new chat messages and deletes from reaching the other tabs.
- **Top logs won't start a Warcraft Logs query for a boss outside this season** ("Unknown boss for this season"). Rankings it already has are still shown, so an app left open across a new tier keeps working.

## [1.9.174] - Unreleased
**Needs the guild server update (`update-server.cmd`).** The app still works with the older server until then.
### Fixed
- **The guild server no longer freezes while it analyses a pull.** Reading a pull's log now happens in a background thread, so the Dashboard, uploads, Watch live and the server's health check keep answering during a long or very large log.
  - Raiders' fresh uploads are analysed before background re-analysis.
  - An analysis that hangs or crashes now fails just that pull, after 120 seconds at most, and the next one starts fresh.
  - If it ever misbehaves, set `GUILD_CLOUD_ANALYSIS_WORKER=off` in the server's `.env` and restart the server to go back to the old way (see `docs/PullDesk.md`).

## [1.9.173] - Unreleased
**Needs the guild server update (`update-server.cmd`)** for the Top logs limits, the recruiting and live-streaming fixes and log retention. The app still works with the older server until then.
### Changed
- **Top logs can't be run dry by one raider, and its storage stays small.** Each raider can start up to 150 new Warcraft Logs fetches an hour (about 6 specs; Race me counts as 4); officers aren't limited, and rows already fetched never count. Rows past the limit, the progress line and Time trial's Race me say "Your hourly Top logs limit is used up; more at …". Top logs tracks that aren't in today's rankings and haven't been used for 30 days are cleaned up after each daily crawl and a few minutes after each server start, and the server's memory use for Top logs is capped. Settings: `GUILD_CLOUD_TOPLOGS_MEMBER_FETCHES`, `GUILD_CLOUD_TOPLOGS_TRACK_DAYS` (see `docs/TopLogs.md`).
- **Pull logs are kept for 30 days from when they arrive**, not from the pull's own date. A log uploaded today for an old pull (a manual upload, a late backfill, refreshed meters) used to be deleted at the next clean-up. Pulls stored before this update still count from their own date.
### Fixed
- **Live streams: remote viewers can no longer get in as "home network".** A viewer coming through the server PC's web proxy looked like the PC itself and could watch without signing in. Now only real home-network addresses (192.168.x, 10.x, 172.16–31.x) skip sign-in, and `GUILD_CLOUD_LIVE_HOME_NETWORK=off` turns that off. The server log says why each viewer was let in, and the server guide explains MediaMTX's `webrtcTrustedProxies`. Watch live in the app always signs in, so it's unaffected; someone watching in a browser from outside needs the viewer password.
- **Recruiting crawls can no longer overlap.** Pressing Stop and then starting again right away could run two crawls at once. Starting while the stopped crawl is still finishing now says "Still stopping the last crawl, try again in a moment", and Run is greyed out until it ends. A crawl stopped during its last step no longer saves partial results.
- **Saved preferences can no longer break a page.** A corrupt saved preference, or full or blocked storage, now falls back to the default. The raiders left out of Night summary keep only the newest 60 nights, and Progression filters the newest 100 entries, so they stop growing forever. A damaged saved volume in Watch live no longer breaks the player.

## [1.9.172] - Unreleased
**Needs the guild server update (`update-server.cmd`)** for the meter refresh and the role-name check. The app still works with the older server until then; it checks again after the server is updated.
### Changed
- **Each pull's meters now record which counting rules produced them, and newer rules replace older ones.** The app version that counted them is stored as well. Before, a pull kept whatever numbers the first app to send it had worked out, even after the counting improved. After this update, the app re-sends last week's pulls once wherever the server holds older numbers. Only the filtered log is sent, not the full log again. Each pull is sent by one raider and keeps its number, notes and Discord post; only its report and meters are refreshed. This works whichever is updated first, the app or the guild server. An older app can no longer overwrite newer numbers, and the server gives up on a log it can't analyse after 3 tries instead of being sent it again and again.
- **The guild server warns at start-up about role names that match no Discord role.** A typo in the server settings (for example "Raider +" for "Raider+") used to lock people out with no error. The check runs after the server is up and never delays or stops start-up.
### Fixed
- **Settings pages show what was actually saved.** If a value is out of range or can't be used (for example Min encounter duration above 10000), the field now changes to the value the app kept, and a short note says so.
- **Clearing the Raid overrun, Dungeon overrun or Min encounter duration box no longer saves a bad value.** An emptied box is simply left unsaved until you type a number.
- **The sidebar says when the combat log folder can't be watched.** If the folder is renamed, deleted or goes offline, the status card shows "Can't see the combat log folder, retrying…" with a yellow dot until the app is watching it again. Hover over it for the folder and the reason.
- **The guild server no longer analyses the same pull twice** when a retried upload arrives just after the first one finished.
- **Old settings backups are cleaned up by file name**, so an unrelated unreadable file in the settings folder can no longer stop the clean-up.

## [1.9.171] - Unreleased
App only; no guild server update needed. The first time this version starts it saves a copy of your settings beside the settings file (`config-v3.backup-1.9.171.json` in the app's data folder; the newest three copies are kept, without your Discord sign-in).
### Fixed
- **A bad saved setting can no longer break the app.** Settings are checked when the app starts, whenever they're read and whenever they're saved. A number saved as text is converted and an out-of-range number is set to the nearest allowed value. At start, anything unusable is cleared so the default applies; a save with an unusable value is refused and the old value kept. Each change is logged with the old and new value (the Discord sign-in is never shown). Before, nothing was checked at all.
- **The monitor setting counts from 0, as the recorder does.** The rules said 1 to 4, so the default (the first monitor) broke them. The frame-rate rules now allow 10 fps, which the settings page offers.
### Changed
- **Settings can be renamed without being lost.** Settings now carry a version number and the app runs one-time migrations that move a value to its new name. Before, any saved setting the app didn't recognise was deleted at start, so renaming one would have reset it for everyone. Unrecognised settings are now kept unless they're listed as retired.
- **The app saves a copy of your settings before it changes them at start** (once per version). If the copy or the change can't be saved, the app leaves the file as it is and still starts, using safe values.

## [1.9.170] - Unreleased
**Needs the guild server update (`update-server.cmd`)** to install the new updater. This first update is still done by the old one; every update after it is checked. Nothing changes in the app itself.
### Changed
- **The guild server updater checks every file before installing it.** Each release now carries a checksum list made by the Release workflow. The updater (including the daily 06:00 task, which runs as SYSTEM) refuses a release if the list is missing or wasn't uploaded by the workflow, if the release's tag was moved to another commit, or if any downloaded file doesn't match. It downloads from the release's exact commit instead of the tag name. A refused update changes nothing and says why in `update-server.log`.
- **The daily server update never goes back to an older release on its own**, even if an older release gets marked "latest" by mistake. `update-server.ps1 -Tag vX.Y.Z` still installs an older one on purpose.
- **The release build keeps its GitHub write token away from the npm install and build steps**, and the test and build workflows only get read access.
- **The updater warns if other accounts on the server PC can change the server's files.** Those files run with full rights, so it prints a one-line command that lets only administrators change them.
### Fixed
- **Re-running the Release workflow for an existing draft now moves the draft to the newest commit.** Before, the installer was rebuilt from the new commit but the tag (and the server files) would still have been made at the commit from the first run.

## [1.9.169] - Unreleased
**Needs the guild server update (`update-server.cmd`)** for the Top logs fixes. The app still works with the older server until then (Top logs just can't retry).
### Fixed
- **Top logs no longer leaves rows stuck on "Fetching casts…".** Every log now ends as done or failed within a bounded time. A failed fetch is tried again up to three times, then says why (report private or deleted, Warcraft Logs too slow, hourly limit). The casts you open on the page are fetched ahead of the daily rankings crawl, the newest page you opened goes first, and the page keeps asking if the guild server restarts or is slow instead of giving up.
- **The recorder recovers if the combat log folder disappears** or a network drive drops; before, it silently stopped hearing new pulls until the app restarted. It keeps trying until the folder is back, and it doesn't replay old logs when the folder shows up late.
- **Checking saved combat logs no longer freezes the app for long stretches.** It waits until you're not recording, uploading or live, and gives way to everything else while it reads (the longest pause on a 300 MB log went from about 0.2 s to under 0.05 s).
- **The Logs Casts table shows one sort arrow** instead of two.
- **The Journal lists difficulties as Mythic, Heroic, Normal, LFR**, like the rest of the app.
- **Time trial cast labels no longer print on top of each other** when casts are close together. Hover a cast for its time.
### Changed
- **Failures you used to miss are now shown:**
  - If a spell timeline can't be uploaded, you're told. The video is still up, and Try again sends just the timeline.
  - If the automatic check of your saved combat logs fails, Send my logs says why (for example the guild server couldn't be reached) and has a Try now button.
  - Under Send my logs, "No pulls sent" now says why: Send my logs is off, you're signed out, your sign-in expired, the guild cloud is off, the guild server can't be reached, or no combat log folder is set.
  - Failed update checks and downloads are retried automatically (after 2, 10 and 30 minutes), and the update card says when.
- **Top logs shows its progress.** A line above the list says how many logs are still coming ("Fetching casts for 4 more of 12 logs…"); when Warcraft Logs' hourly limit pauses the work, it says when it goes on. Failed rows have Retry (hidden when retrying can't help), and there's a Retry failed button. The pull desk always keeps 5% of the Warcraft Logs hourly points ahead of Top logs page requests; the daily crawl still stops at 85%.
- **The Top logs list can be sorted** by rank, player, item level, date, DPS or HPS, and time (rank stays the default). Each row has one main button, Race me; Open log is a small icon button.
- **The Analyze widget builder says what to pick** when Add widget is greyed out.
- **Keyboard and screen readers:** talent trees and the Buffs/Debuffs uptime bars are one Tab stop each (arrow keys move inside, Home and End jump, Tab leaves). Buttons are announced by what they do ("Delete", "Lock", "Download"), with any "you don't have permission" reason read as a description. The Time trial timeline's rows are readable by screen readers.
- **Extra protection: the app's page now has a strict Content-Security-Policy.** Anything it blocks is written to the app log as `[CSP] blocked`.

## [1.9.168] - Unreleased
**Needs the guild server update (`update-server.cmd`).** Update the app too: an older app's Stop sharing button doesn't say that it now also stops clips.
### Changed
- **Stop sharing now also stops clips sent to Discord.** One press takes down the recording's public link and every clip of that recording you may stop: the clips you sent, or all of them if you uploaded the recording or are an officer. Until now clips already posted kept working. The button's hover text says what it will stop, and the message afterwards says what was stopped.
### Fixed
- **Stop sharing only shows for people who can use it.** Before, every member saw the button on a shared recording and was refused when it wasn't theirs. Now it shows when you made the link, sent a clip, uploaded the recording or are an officer, and only counts what you can stop (a raider who sent one clip sees "1 clip sent to Discord stops working"). It disappears as soon as you press it. With an older guild server it shows as before.
- **A clip Discord refused no longer leaves a live link.** If Discord turned the post down (for example the bot can't write in that channel), the clip's link and preview picture are removed, since nobody received it. If Discord didn't answer, or answered with a server error, the link stays, because the message may have gone out.

## [1.9.167] - Unreleased
App only; no guild server update needed.
### Fixed
- **The Dashboard no longer says "Still analyzing this pull…" when there's no pull to show.** With no pulls yet, while signed out, or while the guild server couldn't be reached, the right side of the Pulls view showed that message and an empty grey box for good, next to the real explanation. It now stays empty, so only the explanation (or the sign-in or connection message) shows.

## [1.9.166] - Unreleased
App only; no guild server update needed.
### Changed
- **The app can be used from the keyboard.** Tab now reaches the recordings table and its sortable column headers, the pull, death and event tables, the ability and talent cards, the page tabs along the top, and the Top logs timeline. Enter does what a click does (so does Space on buttons and cards), Escape closes a card, the arrow keys move through recordings and between page tabs, and Delete closes a page tab. After a mouse click, Space still plays and pauses and the arrows still seek, as before. Icon-only buttons now have names for screen readers, and the focused control shows a brass outline.
### Fixed
- **Tab no longer gets stuck** in the video's seek and volume sliders or in the search box.
- **Space on a button reached with Tab** now presses that button instead of playing or pausing the video (inside the player's own controls it still plays and pauses).
- **The character filter's "x"** in Cloud settings works anywhere on the button, not only on the icon.

## [1.9.165] - Unreleased
App only; no guild server update needed.
### Changed
- **Russian and Greek text uses the app's own fonts.** The Toolkit's fonts (Inter for text, Source Serif 4 for headings) now include Cyrillic and Greek, so Russian character and guild names, and the Russian translation, no longer fall back to a different system font. The extra letters only load when such text is on screen, so nothing changes for English pages.

## [1.9.164] - Unreleased
App only; no guild server update needed.
### Fixed
- **A slow answer no longer overwrites a newer one.** Switching boss, difficulty or pull quickly could leave a page showing the previous one when its answer came back last. The Top logs time trial, the new-pulls count, permissions after "view as", the ability card, the video source and encoder lists, and the sidebar's upload, update and Go live status now keep only the newest answer.
- **Avoidable hits agree.** On the Dashboard report the "Avoidable hits" tab badge counted raiders while the tile counted hits. The badge now shows total hits like the tile, and the section starts with a line such as "152 hits on 8 raiders".
### Changed
- **The Admin page marks ticks that need See Analysis.** "Edit Analysis" and "Manage top-guild watcher" only work for members who also have "See Analysis" (from that role or another one). A role ticked for one of them without See Analysis now shows the tick in grey with a small warning icon; hover the icon to read why. Nothing is unticked for you and nothing saved changes.

## [1.9.163] - Unreleased
App only; no guild server update needed.
### Fixed
- **Go live reconnects by itself.** If the connection to the live server drops, the Go live button now says "Reconnecting…" with which try it's on, and tries again after 2, 5, 10, 15 and then every 30 seconds for up to 5 minutes, checking your sign-in with the guild server before each try. Pressing the button while it's reconnecting stops trying, and it stops by itself once WoW closes. A stream has to stay up for 30 seconds before the count starts over, so one that keeps dropping still gives up. The recording engine's own quiet retrying, which could leave the button saying LIVE at 0 Mbps, is switched off so the app does it in view.
- **Go live says why it stopped.** A sign-in that expired while you were live now says to sign in again instead of "sign-in or name not allowed", and a role you no longer have shows the guild server's reason. When it gives up, it says how many times it tried. If the live server (rather than the guild server) can't be reached on the first press, it tries 3 more times; a try that gets no answer within 45 seconds counts as failed instead of waiting forever.

## [1.9.162] - Unreleased
App only; no guild server update needed.
### Added
- **Cancel for Discord sign-in.** While the app waits for Discord, a Cancel button sits next to "Waiting for Discord..." (in Cloud settings and on the status card), so a lost browser tab no longer leaves sign-in stuck for 5 minutes. Starting sign-in from the other place (settings or the card) also starts over. Once Discord has answered, Cancel no longer stops the last step (saving the sign-in), which takes a few seconds.
### Changed
- **Sign-in failures say what went wrong.** Instead of one "sign-in failed" message, the app and the browser tab now say which it was: cancelled in Discord, not in the Room Forty Discord, no Room Forty role yet, guild server unreachable, too many attempts, timed out, and so on. The browser tab waits until the app has finished signing in, so "Signed in as …" means it really worked.
### Security
- **The sign-in's return address on this PC now needs a one-time secret.** A web page that guessed the port could otherwise have handed the app someone else's sign-in. Requests without the secret are ignored and don't end the sign-in, and only Discord's own sign-in page is opened in the browser.

## [1.9.161] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Added
- **You can stop sharing a recording.** Once a recording has a public link, a small broken-link button appears next to the link button in the player. It switches the link off for good. Whoever shared it, whoever uploaded the recording, and officers can use it; anyone else is told why not. Pressing the link button again afterwards makes a new link.
### Changed
- **A recording has one share link.** Pressing the link button again gives the same link instead of making another one. Clips sent to Discord still get their own link each time.
- **Download addresses stop working sooner.** The address the app plays a recording from now lasts a day instead of a month (and always at least 8 hours from when you open the recording), and the address behind a public share link lasts 2 hours, so a stopped share or a removed member loses access within a day at most. Discord can keep its own copy of a posted clip for a while.
- **Clips in Discord play through the share link.** The embedded video now goes through the link's own address, so a posted clip keeps playing for as long as its link exists instead of breaking after a month. Old coaching clip links stay clip links: stopping a recording's share doesn't end clips already posted.
- **The guild server tidies up after itself.** Once a day it deletes pull logs past their retention time even if nobody uploads a pull, share links to recordings that no longer exist (with their preview pictures), and empty chats. Opening a chat no longer creates an empty one.
- Shared videos and their preview pictures get a request limit of their own (600 at once, then 10 a second, per address), since Discord plays posted clips from only a few addresses.

## [1.9.160] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Changed
- **The guild server limits how fast one address can call it.** Each internet address gets a generous burst and then a steady rate: sign-in 20 a minute, the share page's Like 10 a minute, share pages and other public pages 120 at once then 2 a second, and the app's own calls 600 at once then 10 a second (enough for the Logs page loading hundreds of spell icons). Past that the server answers "Too many requests" with how long to wait: uploads and the sign-in check wait and try again by themselves, other screens show the message, and spell icons fall back to the usual websites. Requests from the server PC itself (MediaMTX, the updater) are never limited, and `GUILD_CLOUD_RATE_LIMIT=off` in the server's `.env` turns the limits off.
- **A share page's Like counts once per address a day** (as well as once per browser, as before), and likes are saved together a few seconds later instead of rewriting the server's state file on every press. A second like from the same network says so instead of thanking again.

## [1.9.159] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Changed
- **Edit Analysis now also needs See Analysis.** A role that's ticked for Edit but not See on the Admin page can't change boss settings, the avoidable list, imports or Re-run any more, instead of editing pages it can't see. Owners keep everything.
- **Flagged moments follow the Admin table.** Seeing them needs See Analysis or Watch live streams (they show on the Dashboard and on Watch live), and making one needs Watch live streams. Before, anyone signed in could read every flag and its note.
- **The top-guild watcher needs See Analysis,** like the rest of the Progression view: both seeing its results and, for officers, changing its guilds or running a crawl.
- **The storage clean-up the app asks for after an upload runs at most once a minute.** The server already cleans up after every upload by itself, so nothing changes in practice; a misbehaving app can no longer make it list the whole recordings bucket over and over.
- The guild server unzips pull logs without pausing other requests (and only once per upload), and its log notes any pull whose analysis takes more than a second.

## [1.9.158] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Changed
- **Every guild server route now has a declared access rule.** The server checks one list of its routes, and who may use each one, before it runs any request. A route that isn't on the list can't be reached, and the tests check every route's rule in one place.
- The checks inside each route are all still there as a second layer, so nothing the app does today changes.
- Requests the app never makes get a clear answer: an unknown path gets "Unknown API route" and a wrong method gets "Method not allowed". The M+ timer lookup no longer makes the app recheck its sign-in at the start of every key.

## [1.9.157] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Changed
- **One Warcraft Logs connection for the guild server.** Recruiting, the top-guild watcher, Top logs and the pull desk now share one sign-in and one count of the hour's Warcraft Logs points, instead of four that couldn't see each other's spend.
- The background crawls (recruiting, watcher, Top logs) pause at 85% of the hour's points, and the pull desk (imports, Compare, spell icons) can use up to 95%, so a click on Compare or an import still works while a crawl is waiting for the hour to reset.
- A crawl waiting for the hour to reset now stops within a second when you press Stop.
- A whole-tier import counts as a background job too (85%), so it can't use up the room left for clicks.

## [1.9.156] - Unreleased
### Changed
- Under the hood only, nothing you'd notice: every change to the app is now type-checked and linted automatically before it can be merged, so mistakes are caught before they reach a release. A few loose types were tightened and some unused code was removed along the way.

## [1.9.155] - Unreleased
### Changed
- **One look for every dialog:** Delete, Protect, Tag, Kill video, Character filter, Go live quality, Coaching and the rest share the walnut panel, serif title and outline Cancel/Close buttons.
- **The last drop-downs** on the Logs, Dashboard and Consumables pages look and behave like the ones in Settings.
- **The fonts ship with the app,** so the Toolkit looks the same offline and no longer contacts Google Fonts at start-up.
- Status messages and help lines say "Room Forty Toolkit"; the Patreon text and the warcraftrecorder.com link are gone, and the chat-name note explains that your chat name comes from Discord.
- The Add character filter dialog explains the realm format in plain text instead of an (i) icon.
- Under the hood: about 950 lines of unused styles and 12 unused files removed.

## [1.9.154] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Fixed
- **One analysis and one Discord post per pull.** A retried upload no longer makes the guild server analyse the same pull twice or post it to Discord twice. Older pulls count as already posted. A post that clearly failed (rate limit, server unreachable) is tried again; one that timed out isn't, since it may have gone out.
- **Discord can't hang the guild server:** sign-in and bug reports give up after 10 seconds, and a bug report says so when Discord doesn't answer. Two bug reports sent at the same moment only go once.
- **Opening a pull's full log:** two opens at the same time share one download; a cached log cut short by a crash is spotted and downloaded again; saving to the cache is best effort, so a busy file on Windows never stops the log from opening.
- A pull can no longer get stuck as "analyzing" after the guild server restarts at the wrong moment.
- Pull reports open faster on the guild server when they're viewed again.

## [1.9.153] - Unreleased
### Changed
- **One number style everywhere.** Big numbers read the same on every page (`612.0k`, `1.23m`, `1.50b`) instead of switching between `612K`, `1.23M` and full digits.
- Fight clocks, pull lengths and video times use one style: `4:52`, and `1:05:00` once past an hour (no more `65:00` or `00:60`). Presses before the pull show as `-0:03`.
- Boss percents are whole numbers from 10% up and keep one decimal below ("0.4%"), so a near-kill wipe never reads "0%"; every page shows the same value for the same pull.
- Dates are always English (US) and show the year when it isn't this year ("Wed, Oct 21", "Oct 21, 2025"). Thousands separators are always commas.
- Watch live's "live for" reads `1 h 5 min`; long video times and the YouTube description timeline pad the hour (`01:01:40`).

## [1.9.152] - Unreleased
### Changed
- **The Admin page in the Brass & Walnut look:** header, cards, and permission and member tables in the Logs style. If the guild server or Discord roles can't be loaded you get a clear message, and Try again retries what failed without losing unsaved changes. Locked boxes and disabled Sign-out buttons say why when you hover them.
- **Dropdowns** on Coaching, Time trial, the NSRT copy panel, the top-guild watcher, the Journal and Timelines look and behave like the ones in Settings.
- **"Update available"** looks like the "guild server needs an update" card, with Install now and Remind me later. Installing still asks before it quits if a pull, stream or upload is running.
- **Report a bug** is now a window like Diagnostics, and both use the same style. Closing it puts the Scene preview back the way it was.

## [1.9.151] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Changed
- **The rest of the Dashboard in the Brass & Walnut look.** Defensives, Cooldown plan, Avoidable hits and Consumables & buffs are cards with column headings, like the Logs tables.
- **Night summary, Progression and Reclears show raider names in their class colour** instead of role colours (the guild server now sends each raider's spec; until it's updated, names stay plain).
- Every raider and wipe-cause switch has a visible "Counted" label, and the Plan columns hide when no cooldown note was checked.
- Left-out raiders are struck through instead of faded, and info text on these pages is no longer faded, so it's readable everywhere.
- Failed or empty loads on these views show the standard message with Try again instead of a raw error line.
- "Upload from combat log" marks bosses that aren't tracked as "(not tracked)".

## [1.9.150] - Unreleased
### Changed
- **Scene, Watch live and Instant replay in the Brass & Walnut look.** Scene has a page title, the preview in its own card, and Source, Video, Audio and Overlay as tabs; every setting is a row with a one-line explanation instead of an (i) icon, and the capture mode, monitor and frame rate are one-click choices.
- When World of Warcraft isn't running, Scene says to start it to see the preview.
- The Scene preview now stays in place when you fold the sidebar or resize the window.
- Watch live shows who is live as cards. With nobody live it says "Nobody is live right now. Raiders appear here when they press Go live."
- Instant replay has a title and a short explanation, and a clear message when there's nothing to replay.
- Labels use sentence case ("Capture mode", "Push to talk", "Instant replay").

## [1.9.149] - Unreleased
### Changed
- **The sidebar in the Brass & Walnut look, with a status card that says if you're ready.** The card at the top tells you at a glance: "Ready to record" (green), "Waiting for WoW" (grey, until the game is detected), "Recording" with the timer, or "Not ready" and why.
- Under it: the guild server's version and who you're signed in as, or the sign-in state ("Guild server: Offline, retrying", "Sign-in expired", …). If the server is out of date it says so there, with the right wording for the owner and for raiders.
- If your last pull is still sending, waiting for the server, or failed to send, a short line says so.
- A calmer menu: sentence-case headings, a brass bar on the page you're on, counts and "2 live" on the right. Menu items can be reached with the keyboard.
- When the window is short, only the menu list scrolls; the card, Go live and the bottom buttons stay in place.
- With the sidebar folded, the card is one dot (green, grey, brass or red); hover it for the details. A second small dot shows when the guild server, an upload or your last pull needs a look.
- German, Korean and Chinese keep their translated status words.

## [1.9.148] - Unreleased
**Needs the guild server update (`update-server.cmd`).**
### Changed
- **Resets no longer count as pulls.** Pulls under 10 seconds are resets: the guild server no longer numbers them or counts them in pulls, Night summary, Progression, Trends, "Why pulls ended", consumables or the top-guild comparison (that one updates on its next daily crawl). The first real pull is #1, and older nights are renumbered automatically.
- With "Show resets" on, resets show as "Reset" instead of a pull number, in the right order, and the Night summary pull table hides them unless the switch is on. A boss pulled only as resets is left out of the boss strip unless the switch is on.
- **"Why pulls ended" shows one row per ability:** "Venom Roar" and "Venom Roar (raid-wide)" are now one row, with how many of those pulls were raid-wide. Saved filters that excluded the "(raid-wide)" row are converted.
- Resets are never posted to Discord.
- A 10–19 second wipe with no deaths now counts as a pull ("Wipe with no player deaths") instead of "Reset".

## [1.9.147] - Unreleased
### Fixed
- **Queries, Deaths:** the ready-made Deaths query now counts only raiders' deaths, like the Deaths tab (it was counting enemy deaths too). New filter fields `source.raider` and `target.raider` (true or false) are in the "?" help.
- **Analyze, resource lost at the cap:** shows the spec's main resource when the pull logged it (Insanity, Fury, Arcane Charges, Chi, Essence, Holy Power and so on), and otherwise the resource wasted most (Mana and Energy regen isn't in the combat log). The widget editor has both choices. A negative gain (Void Metamorphosis) no longer makes the percentage negative.
- **Buffs:** one row per buff name. Versions of a buff with different spell IDs (talent variants, ranks) used to show as separate rows with counts that didn't add up; uses are now added together and uptime counts overlapping time once. Hover the name to see the spell IDs; opening the row shows all of them, across every picked pull.
- **Trends:** a progression night with no kill is labelled "Progression", not "First kill".

## [1.9.146] - Unreleased
### Changed
- **Failed uploads now tell you why, and nothing hangs.** A recording that fails to upload is no longer shown as finished. You get a notice with Try again, and the Cloud line in the sidebar shows a warning: hover it to see each failed upload with its reason, Try again and Dismiss.
- Reasons in plain English: someone else's recording is already there, the guild's storage is full or the file is too big, your sign-in can't upload, the guild server can't be reached, the upload link expired, or the upload stalled.
- Uploads that stall or lose the connection are retried a couple of times, each with a fresh upload link, before giving up.
- Several failures in a row share one notice that counts them, instead of stacking up.
- Every request to the guild server now has a time limit, and uploads and downloads give up if no data moves for a minute, so one stuck upload no longer blocks the rest.
- A download that fails now says so and leaves no half-downloaded file. A recording you already have is never touched.

## [1.9.145] - Unreleased
### Changed
- **Recordings in the Brass & Walnut look.** Raids, Mythic+, Clips and Manual now match Logs, the Dashboard and Settings.
- A serif page title with "N recordings · X of Y GB on this PC" (the same count as the sidebar), and the upload, download, protect, delete and player-mode buttons in the header.
- The player sits in its own card, with one filter row under it: search ("Search boss or player"), a date button that reads "Any date" or "Nov 17 – Nov 19" (no more DD/MM/YY; pick dates in the calendar, clear them with the X), deaths (All deaths | Mine | None) and storage (All | This PC | Cloud).
- A cleaner table: plain headers, a green pill for a kill, a small bar plus the percentage for a wipe (readable on selected rows), Mythic+ results as pills, player names in readable class colours, and a brass lock on protected recordings. The tag and clip-source buttons moved to the end of each row.
- The table header stays in view while you scroll, and the selected row has a brass edge.
- A tall player no longer pushes the filters and table off a small window.
- An empty category now says what will fill it, with no link to the old website.

## [1.9.144] - Unreleased
### Changed
- **Pull uploads keep trying.** If a pull's report or full log fails to send, the app retries for several minutes (after 5, 15 and 45 seconds, then 2 and 5 minutes) instead of waiting for the next automatic check.
- **A pull that ends while the guild server can't be reached waits and is sent when it's back,** checked every couple of minutes for up to 2 hours. Older ones are caught by the automatic check, as before. If your sign-in has expired, it still says so.
- **Under "Send my Logs", "sent" now means the report is in, and the full log has its own line:** "Sending the full log…", "The full log will be sent by the automatic check", or that it wasn't sent and is tried again later.
- Two pulls close together no longer overwrite each other's status: the line always shows the newest pull.
- "Quit when it's done" also waits for a pull log that's being sent.
- A full log the guild server keeps failing on is given up on after a few automatic checks, instead of being sent every half hour for a week; the automatic check also stops waiting between retries as soon as a pull starts.
- A pull report that timed out is no longer sent twice (which could post it to Discord twice); the automatic check sends it later if the server didn't keep it.

## [1.9.143] - Unreleased
### Changed
- **Safer sign-in and links.** Your Discord sign-in now stays inside the app's background process and is stored encrypted on your PC (Windows' own protection). You stay signed in after updating.
- **"Show in folder" and links only open what they should:** folders and files in normal places, and normal web addresses. Show in folder also works for recordings on a network share (for example a NAS), as long as it's one of the folders set in Settings.
- If you go back to an older Toolkit version after this update, it signs you out once; sign in again.

## [1.9.142] - Unreleased
### Changed
- **The sidebar says why the guild server isn't connected,** instead of "Cloud: Login Failed" for everything:
  - **Offline, retrying:** the server or your internet can't be reached. The app keeps trying by itself (after 5, 15, 30 and 60 seconds, then every 2 minutes, and again when your PC wakes from sleep) and connects as soon as it can. Click the status (or **Try now**) to try straight away.
  - **Sign-in expired:** with the reason from the server, and **Sign in again**.
  - **Not allowed:** for example when you no longer have a raider role, with the reason and **Sign in again**.
  - **Not signed in:** with **Sign in**.
- Hover the status for the details; the status itself is a button when there's something for you to do, so it also works from the keyboard.
- A storage hiccup on the guild server no longer looks like being signed out: the Dashboard, Logs and pull uploads keep working.
- Pull uploads wait up to 30 seconds while the app re-checks your sign-in, instead of being skipped.

## [1.9.141] - Unreleased
### Changed
- **The window has a minimum size** (1024 x 640, or your screen if it's smaller), so pages no longer squash into overlapping text.
- **The sidebar folds to icons on narrower windows** (under about 1200 pixels wide). Unfold it and the app remembers that for narrow windows, separately from your choice on a wide window. When the sidebar is open in a short window, the menu scrolls below a line instead of sliding under Go live, and the folded title bar shows just the 40 mark.
- **Recordings tables keep their columns readable:** they fit a 1024-wide window with the sidebar folded and scroll sideways when they don't fit, instead of cutting columns off. Headers that don't fit end in "…".
- **In short windows the video player shrinks** so the recordings list stays visible, and grows back when the window does. A height you set by dragging is kept.
- The Dashboard header fits on one line on wide windows (the night picker no longer drops to a second line).

## [1.9.140] - Unreleased
### Changed
- **Settings has the new look** (design A, "Brass & Walnut everywhere"): a serif title with Application, Game and Cloud as brass-underlined tabs, and settings grouped into cards (Storage, Windows, Language, Combat logs, Raids, Mythic+, Manual recording, Upload …).
- **A short plain-English line under each setting** says what it does, instead of the (i) tooltips. Labels are in sentence case, and difficulty reads "LFR" everywhere (it said "Lfr").
- Each folder setting has a **Browse** button, and the space for recordings shows how much is used ("18 of 50 GB"), also while recording.
- Error messages in Settings are easier to read.

## [1.9.139] - Unreleased
### Changed
- **Quitting or updating mid-pull now asks first.** If a pull or Mythic+ run is being recorded, a recording is still being saved or uploaded, or you're live, Quit and "Install update" show what's running and let you **Quit when it's done** (the default), **Quit now** or **Cancel**. While it waits, the tray icon says so, and clicking Quit again lets you quit now, keep waiting or not quit after all. The few seconds after a kill, while the recording is finished, count too.
- **Updates no longer download in the background during a pull or stream.** The app waits until you're idle; "Check for updates" still downloads straight away when you ask.

## [1.9.138] - Unreleased
### Changed
- **The Dashboard has the new look** (design A, "Brass & Walnut everywhere"). The page title is a serif heading with Pulls, Night summary, Progression, Reclears, Compare and Journal as tabs; the night picker, refresh and the officer buttons sit beside them.
- **Pull cards:** boss, Kill or the boss health left, then the time, length, deaths, avoidable hits and missed cooldowns, with a small bar for how far the boss got. **Resets (pulls under 10 seconds) are hidden** unless "Show resets" is on (the same switch as on the Logs page), and the Dashboard opens on the newest real pull, not a reset.
- **A pull at a glance:** the report starts with "Pull 34 · Kith'ix", Kill or wipe and length, with **Watch pull** and **Open in Logs** (opens the Logs page at that pull). Four tiles show raid DPS, deaths (and when the first one happened), avoidable hits (and which ability hit most) and consumables (who had flask and food).
- **Boss health chart:** a larger chart with a percent and time axis. Each death is a red dot on it; click one to watch that moment. Several deaths within two seconds share one dot that says how many.
- **Deaths are rows** with the time, the raider in their class colour, what killed them, which defensives were still ready, and Watch. Expand a row (the arrow at its start, also with the keyboard) for the last hits.
- **Class colours instead of role colours** for raider names on the Dashboard, as on the Logs page.
- A pull that's still being analyzed now says so instead of showing an error, and a failed list or report shows a clear message with Try again.

## [1.9.137] - Unreleased
### Changed
- **The Logs page has the new look** (design A, "Brass & Walnut everywhere"). The page title is a serif heading with Pulls and Trends as tabs, and Compare side by side sits at the top right. The night picker, boss portraits and Heroic | Mythic share one row.
- **Pull list:** each wipe shows a small bar for how far the boss got, next to the boss health left; kills are green. **Resets are hidden:** pulls shorter than 10 seconds (a 0:00 reset, an accidental pull) no longer clutter the list. "Show resets" brings them back and says how many there are; the same switch works on the Dashboard. The pull you're looking at is never hidden, and when a boss only has resets they're all shown. The page opens on the newest real pull, not a reset.
- **One compact filter bar:** Friendlies | Enemies, enemy, ability, "done by" and the filter box are always there; the rarely used ones (include pets, ignore events after deaths, what the filter box adds) are under **More filters**, which shows how many of them are changed so a hidden filter is never a surprise.
- **Tabs and views:** the table tabs (Summary, Damage done …) are brass-underlined tabs, and Tables | Timelines | Events | Queries is one switch at the right.
- **Charts are labelled:** each chart has a title (Damage per second, Healing per second …), the pull it shows, the y axis unit, times as 0:00, and the Bloodlust window is marked "Bloodlust". A raider's own chart (click a name) has the same header.
- **Tables:** the header row stays in view while you scroll, and so does the Total row. A raider's ability table fits the page again (the DPS column was cut off). Raider names show their spec.
- **Compare side by side** puts each side's pull list above its logs, so both sides get much more room.
- The Logs page can now be opened at a given pull from another page (the Dashboard's "Open in Logs", next release).

## [1.9.136] - Unreleased
### Changed
- **Tabs are brass everywhere.** The Settings and Scene tabs had a red underline left over from Warcraft Recorder; they now use the same brass underline as the Dashboard and Logs.
- **Class colours are easier to read.** A few of Blizzard's class colours are too dark for the app's background (Death Knight, Demon Hunter, Shaman, Warlock, Evoker), so names and bars in those colours were hard to make out, especially on a selected row. They're now a lighter shade of the same colour, and every class reads clearly. This applies everywhere class colours are used: Logs, Top logs, Time trial, recordings and the viewpoint picker.
- Behind the scenes: a shared page header, tab strip, boss health bar and a "Show resets" switch, which the next releases use to give the Logs page and the Dashboard their new look.

## [1.9.135] - Unreleased
### Fixed
- **A pull could fail to record because a combat log line was cut in half.** WoW writes the combat log in pieces, and the app read whatever had arrived, so a line still being written was read as two broken halves. When that line was the boss pull starting or ending, the app missed the pull and the recording. The app now waits for the rest of a line before reading it, also when it starts while WoW is halfway through a line, and handles names with accents that fall across two reads. One unreadable line no longer stops the lines after it.

## [1.9.134] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **The server now keeps a log file.** It runs under Task Scheduler, where everything it prints was lost, so when something went wrong on raid night there was nothing to look at. It now writes one file a day, `server-YYYY-MM-DD.log`, into a `logs` folder inside the storage folder (`GUILD_CLOUD_LOG_DIR` picks another place), with the time and a level on every line, including crashes. Files older than 14 days are deleted (`GUILD_CLOUD_LOG_DAYS` changes that). Passwords, tokens and the signature part of upload links are never written. If the folder can't be written the server carries on without the file.
- **The log can't fill the disk:** one day's file stops growing at 50 MB (`GUILD_CLOUD_LOG_MAX_MB`), and a malformed web address is answered with a plain 400 instead of an error in the log. Anything that looks like a secret in `.env` (including the bug-report webhook) is kept out of the file.
- **`/health` now checks that the server is really working.** It used to say "ok" whatever state the server was in. It now checks that the storage folder can be written to and that the guild's data loaded and is being saved, and answers with an error (503) if not (a single failed save is only a warning; saving failing for over 10 minutes is an error). A log file that can't be written is only a warning. It still tells you the version and doesn't need a sign-in, and it makes no calls to Discord or R2, so it answers instantly.
- **The server updater only accepts the new version when it is really up.** `update-server.cmd` now waits until `/health` says ok *and* reports the version it just installed. A server that started half-broken, or the old one still running, makes it put the previous files back, as it does when the server doesn't answer at all. What it saw is written to `update-server.log`.

## [1.9.133] - Unreleased
### Fixed
- **The minimize, maximize and close buttons are back** in the top right corner of the window. The tab strip and the pages are drawn from the very top of the window and had been covering them. They also use the same icon set as the rest of the app now.

## [1.9.132] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **An upload link only accepts a file of exactly the size the app said it would send.** The link the server hands out for a recording is good for an hour, and until now it took a file of any size, as many times as you liked in that hour, so the size check made when the recording is added to the library could be sidestepped afterwards. The size is now part of the link's signature, so storage itself refuses anything else. The app already sends the right size and needs no update. If uploads ever start failing with a signature error after this release, add `GUILD_CLOUD_SIGN_UPLOAD_SIZE=off` to the server's `.env` and restart it.

## [1.9.131] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **A pull's log is only accepted from a raider the server asked for it.** After a pull the server picks one raider's app to send the log, and a backfill asks before it sends. Until now the server took a log for any pull from any signed-in member, asked or not. It now answers "Another raider is sending this pull's log." to anyone it didn't ask. A raider who was picked and then replaced by another (a slow upload, a backfill that ran long) can still finish theirs. The app needs no update.
- **A full log is checked before it replaces the stored one.** It has to unpack and be a log of that pull's boss. Before, any bigger file with the right first two bytes replaced the good log.
- **The log that comes with a pull has to be for that pull's boss** too.
- **A full log that unpacks to more than 1.5 GB is refused** (the app never sends more than 1 GB), so a small file made to unpack into a huge one can't tie up the server.

## [1.9.130] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **A recording can only be added to the library by the member who started its upload.** Until now the server accepted any file that happened to be in storage, so someone could claim another member's upload while it was still arriving, or a leftover file, and have it listed as theirs. When the app asks for an upload link, the server now notes who asked; only that member can add the recording afterwards, and nobody else can get an upload link for the same file name ("Another member is uploading a file with this name."). Replacing a recording you already own works as before. The app needs no update.
- **The size of the uploaded file is checked when the recording is added to the library,** against what the app said it would be. A file that turns out bigger is deleted and refused. Files over 5 GB are refused up front, as the app can't upload them anyway.
- **Uploads that were started but never finished or added are cleaned up.** Their files used to stay in paid storage for good; the server now removes them a day and a few hours after the upload link was given out (and never after a restore from backup, or if the recording is in the library).
- **When storage is full, the oldest upload goes first.** This used the date the app wrote on the recording, which can be wrong; it now uses when the file actually reached storage.

## [1.9.129] - Unreleased
### Added (guild server: run `update-server.cmd` after this release)
- **Sign someone out from the Admin page.** A new "Members" section under the permissions table lists everyone who has signed in, newest first, with when they last did. "Sign out" next to a name (after you confirm) ends their sign-in on every PC right away; the row then says "Signed out" until they sign in again. Sign-ins last 30 days, so use this when a PC is lost or someone should be locked out now. They can still sign in again while they have a Room Forty role, so to keep someone out, remove their Discord role first. You can't sign yourself out here. Until the server is updated the section stays hidden. Does the same as the `/api/admin/revoke` call with the admin secret, without needing the server PC.

## [1.9.128] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **Anyone signed in could delete, protect, tag or overwrite any recording, and delete anyone's chat messages.** Now you can do that to your own, and officers to anyone's. Recordings uploaded before this update have no owner on record, so until they age out only officers can delete, protect or tag them; new uploads are marked with who uploaded them. Chat messages are matched to their writer; older ones are matched by name where only one person has had that name, otherwise only officers can delete them.
- **If part of a selection isn't yours,** the rest still goes through and the app says how many were left alone. If none are yours the app shows "You can only delete your own recordings. Ask an officer to remove the others."
- **Two new rows on the Admin page,** under Recordings: "Manage anyone's recordings" and "Delete anyone's chat messages". Both start as Officer only (the same role list as flags); the owner can give them to other roles.
- **Roles are checked again as you go,** not only when you sign in. Someone who loses their Room Forty role is locked out within 5 minutes instead of when their 30-day sign-in runs out, and can no longer go live. If Discord can't be reached, nobody is signed out.

## [1.9.127] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **The server keeps its own backups of the four files it can't rebuild:** `state.json` (video list, chat, share links), `pulldesk\index.json` (every pull), `coach.json` (flags) and `permissions.json` (the Admin table). A copy goes into a `backups` folder next to each file whenever the server starts (so also right before an update takes effect) and at most once an hour while the file changes. It keeps the newest 24 copies, then one a day for 14 days. Until now nothing backed these up; the updater only backed up the code.
- **A damaged or missing file is put back from the newest copy that reads**, instead of the server refusing to start (or, for a missing `state.json`, starting with an empty video list). The damaged file is kept as `<name>.damaged-<time>` and the server window says which copy was used. If no copy reads, the server stops with a line saying so.
- **After `state.json` was restored, "delete orphans" refuses to run** until told to: videos uploaded after the backup aren't in the list and would have been deleted from R2 for good.
- **One failed save of coaching flags no longer blocks every later save** until a restart.
- **Every JSON file is saved the same safe way** (written in full to a file of its own, flushed to disk, then swapped in), including the Top logs, journal, season, watcher and recruiting caches, which shared one temp-file name between saves that could overlap.

## [1.9.126] - Unreleased
### Fixed (guild server: run `update-server.cmd` after this release)
- **The server won't start without a real `GUILD_CLOUD_SECRET`.** That value signs every app session and video link. If it was ever missing from `.env`, the server quietly used the guild's name plus the Discord app's ID instead, which anyone could work out and then sign in as any raider, the owner included. Now a missing value, or the example one from `.env.example`, stops the server with a line saying what to set (the updater then puts the previous version back). A value that's set keeps working unchanged; nobody is signed out. A short one (under 32 characters) gets a reminder in the server window.
- **A failed background task no longer stops the server.** A save or a crawl step that failed with nothing waiting on it used to end the whole process (uploads and Watch live with it). It's now written to the server window and the server carries on.
- **A file that can't be read mid-download ends that one download**, not the server: a pull's full log or a shared clip's preview that was deleted or locked while being sent.
- A second copy of the server started by mistake says the port is taken and exits, instead of a stack trace.

## [1.9.125] - Unreleased
### Fixed
- **Versatility in Damage Prevented follows what was really up.** The log gives one versatility number per raider, taken at the pull. A potion drunk just before the pull (Liquid Luster, 3 stacks = 1,260 rating) was in that number and was counted for the whole fight: a paladin showed 24.87m prevented by Versatility where Warcraft Logs shows 7.19m. The potion is now taken out of the pull's number and counted only while it's up, stack by stack (the same for a pre-pull Potion of Recklessness, which lowers versatility).
- **Vantus Runes count** (162 rating, about 3%) for every raider who has the rune of the boss being fought. The rune's buff stays all week and names its boss, so it adds nothing on other bosses.
- **Versatility procs and buffs count while they're up:** Liquid Luster and Potion of Recklessness drunk mid-fight, Versatile Ritual, Brittle Torga Totem, Golden Luster, Nature's Tenacity, Rune of the Versatile Warrior, 50-Lb Midnight Salmon and Rotting Voidfin, the Venomcursed procs (which lower it), Shifting Sands and Ox Stance. Buffs that give a random stat can't be read from the log and aren't counted.
- **Mark of the Wild has its own row, credited to the druid who cast it** (as Warcraft Logs lists it), instead of sitting inside every raider's Versatility.

## [1.9.124] - Unreleased
### Fixed
- **Logs → Enemies → Healing only lists enemies.** With **Mitigations** left switched on from the Friendlies side, the raid's damage-reduction rows were added to the enemies' table, so a boss that never heals (Kith'ix) showed twenty-odd raiders. Mitigations now only counts, and its switch only shows, under Friendlies; the "leave out healing to" picks don't carry over to Enemies either.
- **A boss that doesn't heal says so:** "No enemy healed or shielded anything in this pull." instead of "Nothing here with these filters." (that line is now kept for when a filter really is hiding things).
- **An add's abilities are listed once.** Adds the boss summoned (Blightscale Spawn on Ula'tek) had each ability twice in their own row, once plain and once as "by Blightscale Spawn", in Healing and in Damage Done.
- An enemy whose heals all landed at full health keeps its row (0, all overheal) instead of vanishing.
- Under Healing → Done to target, clicking a name no longer sets the enemy filter (it's who was healed, not an enemy to filter by).

## [1.9.123] - Unreleased
### Changed
- **Sidebar polish (option A from the mockups).** The page you're on gets a brass tint, a brass bar at its left edge and brass text; section headings (Analysis, Recordings, Settings) are small brass capitals; Go live has a soft brass outline.
- **Brass now means "new":** recording counts are quiet grey pills, and **Dashboard shows "2 new"** when pulls came in since you last had it open (checked every minute and right after you send a pull).
- **Watch live** shows a green dot and "3 live" when raiders are streaming.

## [1.9.122] - Unreleased
### Changed
- **Behind the scenes: the walnut and panel colours are named theme colours** instead of hand-typed values on Analyze, Time trial, the ghost overlay, Where the time went and Copy for NSRT. Nothing looks different; it keeps every page in step for the polish to come.

## [1.9.121] - Unreleased
### Fixed
- **Dashboard: the pull list can no longer jump back to an older state.** The every-30-seconds refresh and "a pull was just sent" could both ask at once; if the older answer came back last it replaced the newer one (a pull you'd just seen would vanish until the next refresh). Only the newest answer is used now.

## [1.9.120] - Unreleased
### Fixed
- **Logs → Analyze: the widgets no longer jump a moment after opening.** For a spec without its own layout on this PC, Analyze waits for the guild's preset (placeholders show meanwhile) and no longer flashes the starting widgets first.
- **Logs → Analyze says when the guild's presets couldn't be loaded**, with Try again, instead of quietly showing the starting widgets. Share as guild preset waits until the presets have loaded.

## [1.9.119] - Unreleased
### Added
- **Try again where things can fail.** Logs (a night or the nights list that won't load, pulls left out of an added-up view), and Time trial (their log, our log, our pulls) now offer **Try again** instead of a dead end.
- **Plainer errors.** Common guild server and network errors read as something you can act on ("Couldn't reach the guild server. It may be restarting…", "it needs update-server.cmd"), with **Copy details** for the original text when you report a bug.
### Fixed
- **Time trial no longer waits on Warcraft Logs forever.** After about two minutes it says it's still waiting, with Try again.

## [1.9.118] - Unreleased
### Fixed
- **Logs: a pull's progress bar no longer sits on "Waiting" when that pull is already being read elsewhere** (Compare side by side on the same pull, Time trial and Logs at once, or picking a pull again quickly). Every place showing it now follows the same progress.

## [1.9.117] - Unreleased
### Fixed
- **Server: a pull left "analyzing" by a restart is finished when the server starts.** If Node restarted while it was analyzing a pull (for example `update-server.cmd` during raid), the Dashboard showed that pull as pending until a raider's app happened to send it again. The log is already on the server, so it's now analyzed again at startup.
- **Server: a pull whose analysis keeps failing is no longer asked for forever.** After 3 failed tries on the same server code, raiders' apps stop re-sending it every half hour; a server update with new analysis code tries again.
- **Needs `update-server.cmd`** (the app's "guild server needs an update" card will say so).

## [1.9.116] - Unreleased
### Added
- **Settings → Game → Send my Logs now says what happened to your last pull**: asking the guild server, sending, "your log was used", "another raider's log was used", not tracked, not signed in, or couldn't send (with the reason; it's sent again automatically later). Under it, when your saved combat logs were last checked and how many missing pulls were sent.
### Fixed
- When the guild server was still collecting raiders' logs after every retry, the app logged "Another raider is uploading this pull". It now says the server was still deciding (the automatic check sends it later if needed).

## [1.9.115] - Unreleased
### Added
- **"The guild server needs an update" card.** When the guild server is older than the last release that changed it, a small card at the bottom right says so. The owner sees "Run update-server.cmd on the server PC"; everyone else that some newer features may not work until it's updated. It goes away on its own once the server is updated (checked every 10 minutes), and × hides it until the next server change.
- The app reads the version from the server's `/health` (the release tag `update-server.cmd` writes). A server installed some other way shows no card.

## [1.9.114] - Unreleased
### Fixed
- **Go live: a stop now always wins.** If WoW closed or the recording settings changed while Go live was still connecting, the stream could start anyway a few seconds later. Now it doesn't start, and if the engine starts a stream after you stopped, the app stops it again rather than showing LIVE.

## [1.9.113] - Unreleased
### Fixed
- **Logs: switching nights no longer shows the previous night for a moment.** While a night loads you see "Loading this night's pulls…", and the page no longer starts reading the old night's newest pull (a full-log download) on the way.
- **Logs: a night that won't load says so**, with **Try again**, instead of quietly showing the night you were on. The same goes for the list of nights.
### Added
- **Logs: new pulls show up while you're on the page.** Every minute (and right after this PC sends a pull), the night's pulls are fetched again. What you're looking at stays put; a "Pull 14 just came in" chip opens the new pull when you want it.

## [1.9.112] - Unreleased
### Added
- **Logs → Analyze: guild presets.** Officers (Analysis edit) get **Share as guild preset**: the layout you're looking at becomes that spec's layout for everyone in the guild who hasn't changed theirs. **Remove guild preset** goes back to the starting widgets.
  - Everyone else sees "the guild's Holy Paladin preset, shared by …" above the widgets. A raider who changed their own layout keeps it, with a note that the guild has one; **Reset layout** goes back to the guild's preset (or the starting widgets if there's none).
- Server: `GET /analyze-presets` and `PUT`/`DELETE /analyze-presets/:specId` (Analysis edit), saved with the pull desk settings. **Needs `update-server.cmd`.**

## [1.9.111] - Unreleased
### Added
- **Logs → Analyze: starting widgets for every spec, from WoWAnalyzer.** Reset layout (or a spec you haven't set up yet) now gives you Active time, the healing or damage breakdown, resource waste (DPS and tanks), and a **Cast efficiency** widget for each cooldown WoWAnalyzer grades for that spec, with its cooldown, charges and the efficiency it aims for ("aim for 90%"; the colour follows it). 37 of 40 specs; Frost DK, Brewmaster and Resto Shaman keep the basic three for now.
- **Talent-aware:** a widget about a talent is hidden for a raider who doesn't have it (read from the pull's talents), and listed under the widgets as hidden.
- Under the widgets, the other things WoWAnalyzer's guide looks at for the spec, as ideas for widgets to add.
- Layouts you already changed are kept; Reset layout picks up the new starting widgets.

## [1.9.110] - Unreleased
### Added
- **Logs → Compare side by side.** A button at the right of the Logs top row opens a second pane next to the first, with its own night, boss, pulls and tabs, so you can look at any pull from any night next to another (a wipe against the kill, last week's kill against tonight's). It starts on the same night and boss; Close puts it away. Both panes come back after a reload.
- The night picker opens to the left when it would run off the window.

## [1.9.109] - Unreleased
### Changed
- **12-hour clock everywhere** ("9:05 PM", dates as "Nov 7"), in the PC's own time zone (the Windows setting). Covers the Recordings tables, chat, coaching flags, crash reports, last-saved notes, Top logs and the Dashboard.
- **Pull start times:** each pull in the Logs pull list and the Dashboard's pull list now shows when it was pulled, and a pull's report header shows its date and time.

## [1.9.108] - Unreleased
### Added
- **Logs → Analyze** (a new Tables tab): widgets after WoWAnalyzer for one raider in the pull. Pick the raider; each spec has its own layout on this PC, starting with Active time, a healing or damage breakdown and resource waste. **+ Add widget** opens the builder; each widget can be edited, moved or removed, and Reset layout goes back to the starting ones.
  - **Cast efficiency:** casts vs possible from the cooldown (and charges), with the stretches it sat ready but unused. The cooldown is estimated from the casts if you don't set it.
  - **Cooldown window:** what was cast while a cooldown (or its buff) was up, e.g. what Stasis held; graded Good when it holds enough of the spells you list. As a table, a timeline or a number.
  - **Proc consumption:** each proc spent on the best spell, on another, or wasted (ran out or overwritten).
  - **Buff uptime:** % up, its windows, and how many had a wanted cast in them.
  - **Resource waste:** resource lost at the cap (the one wasted most, or one you pick).
  - **Count:** casts, hits and heals, dispels or interrupts, of everything or of chosen spells, per minute.
  - **Healing (or damage) breakdown** by spell, and **Active time**.
  - Clicking a time or strip opens our VoD there. Presets per spec shared with the guild come next.

## [1.9.107] - Unreleased
### Added
- **Ghost on your VoD.** When the Time trial opens our recording (the VoD button, or a click on the timeline or a finding's Watch), the top player rides along:
  - **A card over the video:** how far behind or ahead you are at the playhead, both rates (5 s average), our phase, and what they press next ("them in 4 s · yours ready", or when yours will be back).
  - **Under the video:** their cooldowns above ours, our boss phases, and the gap, with the playhead. Click a mark to go there.
  - Hide it with the × on the card, or the button under the video. It follows the line-up you picked in the Time trial (pull start or each phase) and lasts until the app closes.

## [1.9.106] - Unreleased
### Fixed
- **Logs: pets summoned before the pull have their names.** The game writes "Unknown" for a pet it hasn't named yet; the name seen on any later line now wins, so a warlock's demon is one row instead of "Ghaazhem" plus "Unknown". A pet never named in the pull takes the name of the same creature of the same owner, else what summoned it (as Warcraft Logs does).

### Changed
- **Logs: pets nest the way Warcraft Logs nests them.**
  - Pets of one name stay apart by what summoned them (Wild Imps from Hand of Gul'dan and from Inner Demons are two rows).
  - A pet whose only spell is named like its summon sits under the pet's own name (Blood Beast → The Blood is Life).
  - A pet's lone spell nests under the pet (Mirror Image → Frostbolt).

## [1.9.105] - Unreleased
### Changed
- **Night summary: Why pulls ended skips raiders left out of the night.** A pull a left-out raider (a buyer, say) died first in now counts the next raider's death, and a pull where only they died counts as "No deaths". The server works the causes out again when you switch a raider off or on; the other widgets stay up meanwhile. Run `update-server.cmd` after publishing.

## [1.9.104] - Unreleased
### Added
- **Time trial: Copy for NSRT.** Turns the main cooldowns into a Northern Sky Raid Tools reminder string (in game: /ns → Reminders → Import), so a raider gets "press it now" at the top player's timings. Pick **their timings or ours**, times **by phase** (Warcraft Logs' phases) or **from the pull**, who it's for (a character name or an NSRT tag), a countdown, and which cooldowns. Each reminder shows our raider's own spell ID for the cooldown when they have one. If a phase doesn't line up with your boss mod in game, use "From the pull".
- Copy for wowutils waits for wowutils' own spell IDs (our test string didn't import).

## [1.9.103] - Unreleased
### Changed
- **Time trial: "Where the time went" is ranked by cost** (option A). It shows how far behind (or ahead) you were at the end, a bar of where it went by kind (Late, Missed, Fewer casts, Lull), then one row per finding, biggest first: the cooldown with its kind, what happened and why, the estimated cost (their damage or healing minus yours over the finding's window, with its share and a bar), and when it started.
  - **Late:** a cooldown pressed 3 s or more after theirs; the cost is the delay. A run of late casts that each pushed the next one back is one finding ("One late Pillar of Frost pushed every later one back").
  - **Missed / Fewer casts:** they pressed it and you didn't (once / more than once). The why says when your previous one was late enough that this one wasn't ready.
  - **Lull:** 15 s or more with no main cooldown pressed by either of you, while they did more.
  - Only cooldowns that raise their output are listed (a late defensive costs no damage), and seconds that several findings cover are split between them so the costs add up.
- **Show** highlights a finding's windows on the timeline (and its cooldown's row); **Watch** opens our VoD there.

## [1.9.102] - Unreleased
### Changed
- **Time trial is one timeline** (option A). Our boss's casts and phases, phase pacing, DPS (or HPS) as a 5 s average, the gap so far, and the main cooldowns now share one time axis. Hover anywhere for one line across every row with the numbers there (phase, both rates, the gap, a late or missed cooldown nearby); click to open our VoD at that moment.
- **Cooldown lanes pair your casts with theirs:** their cast on top, yours below labelled with the time and **+N s** (green on time, orange a little late, red late), **missed** as a dashed ghost where they pressed it, and **extra** where you pressed one they didn't. Each row shows the counts and your average drift.
- **Main cooldowns merge by name** (Frostwyrm's Fury has two spell IDs and was two rows, which also made a wrong "where the time went" line). On Top logs too. The server merges by name when it works out a spec's cooldowns, so a spell split over two IDs is no longer missed.

### Added
- **Boss track from our own log:** our boss's casts as marks (named where there's room), with our phases.
- **Phase pacing:** their phases above, ours below, with how much later (or earlier) each of ours started. Our phases are found in our log from the enemy ability that marks each of their phase starts.
- **Line up by: Pull start / Each phase.** "Each phase" shifts their timeline so each phase starts when ours did, so a slow phase doesn't push every later cooldown out of line. Remembered on this PC.
- Server: Top logs tracks keep spell names and the enemies' casts of their fight (fetched once for tracks saved before). Run `update-server.cmd` after publishing.

## [1.9.101] - Unreleased
### Changed
- **Dashboard → Pulls: pick nights from the calendar** instead of Tonight / 7 days / 30 days. It opens on the newest raid night and follows a new one when it starts. Click picks one night, **Shift-click** every raid night from the last one clicked, **Ctrl-click** adds or removes one. The calendar keeps quick buttons for the last raid night, last 7 days and last 30 days. Up to 120 days back.

## [1.9.100] - Unreleased
### Changed
- **Dashboard → Night summary: the Logs page's calendar and boss strip** replace the Night and Boss dropdowns. Pick the night from the pop-out month (or the full calendar), and the boss from its portrait with the Heroic | Mythic switch.

### Added
- **Night summary: leave a raider out**, e.g. a buyer who dies at the start of every pull. Each raider in the Raiders table has a switch. Switching it off leaves them out of the raiders, avoidable damage and consumables widgets for that night; they stay in the table, greyed at the bottom, to switch back on. Remembered per night on this PC. Why pulls ended still counts their deaths.

## [1.9.99] - Unreleased
### Added
- **Race me: watch our VoD.** The Time trial has a "Watch <raider>'s VoD" button that opens our raider's recording of the compared pull (in this tab's watch tab). **Click the race chart** to start the recording at that moment. If the raider didn't record the pull, it opens someone else's recording and the tooltip says whose. If nobody recorded it, the button is greyed out and the tooltip says so.

## [1.9.98] - Unreleased
### Fixed
- **Time trial: the top player's line was flat at zero** (only your line showed, and the gap was just your damage). The server now asks Warcraft Logs for their damage (or healing) one actor at a time, the player and then each pet. An empty answer is reported as an error instead of being saved, and tracks already saved with all zeros are fetched again. Run `update-server.cmd` after publishing. The server's Top logs log (`GET pulldesk/toplogs`) shows how many hits each fetch got.

## [1.9.97] - Unreleased
### Fixed
- **Logs boss strip:** shows only the current raid's bosses. Bosses from other raids (Belo'ren, L'ura) appear only on a night they were pulled, at the end of the strip.

## [1.9.96] - Unreleased
### Added
- **Top logs** (Analysis → Top logs): Warcraft Logs' top 25 kills for any boss, Heroic or Mythic, and spec, in the style of Lorrgs. Each row shows DPS (HPS for healers), fight length and the spec's **main cooldowns on the fight clock**, with boss phase marks. Pick the boss from its portrait, the spec from a grid of spec icons, and World / US / EU when the server crawls more than one region.
  - **Main cooldowns come from the data**, not a hand-made list: abilities most of the top 25 press, at least ~45 s apart. Click one to hide or show it.
  - **Open log** opens that kill on Warcraft Logs.
- **Race me (Time trial):** race a top log with any raider's pull of the same boss and difficulty (kills first). The raider you pick is remembered on your PC.
  - Race chart: both players' damage (or healing) adding up over the fight, with the **gap** below (green when you're ahead).
  - Main cooldown lanes, you vs them.
  - **Where the time went:** the stretches where they pulled ahead, cooldowns pressed later, fewer times or not at all, and the overall pace. Click a line to mark that moment on the charts.
- **Server:** fetches the rankings once a day with the Warcraft Logs API keys the recruiting page uses (at most 85% of the hourly points), and each top player's casts and damage the first time someone opens them, kept for good. Settings in `.env`: `GUILD_CLOUD_TOPLOGS_DIFFICULTIES` (default mythic,heroic), `GUILD_CLOUD_TOPLOGS_REGIONS` (default world), `GUILD_CLOUD_TOPLOGS_HOUR` (default 5). Run `update-server.cmd` after publishing.

## [1.9.95] - Unreleased
### Added
- **Logs: pick the boss from a strip of boss portraits** instead of the dropdown. Every boss of the raid is shown in raid order; bosses not pulled that night are greyed out, and a green check marks a kill. Hover a boss for its result (Kill or best %) and pull count.
  - A **Heroic | Mythic** switch next to it changes difficulty and keeps the same boss when it was pulled there. LFR and Normal show up only on nights that have them.
- **Server:** `/season` lists the raid's bosses in order (from Warcraft Logs, refreshed daily; set the raid with `GUILD_CLOUD_RAID_ZONE`, default The Venomous Abyss), and boss portraits are cached like spell icons (Warcraft Logs' boss icons, else the boss's portrait from Blizzard's journal). Run `update-server.cmd` after publishing; until then the strip shows only that night's bosses, with their initials.

## [1.9.94] - Unreleased
### Added
- **Logs: a calendar to pick the night.** The Night button shows the night and a short summary (e.g. "Thu, Oct 29 · Mythic 9/10 · Heroic 6/6"); ‹ › step to the previous or next raid night.
  - Clicking it opens a month calendar. Each raid night has a square per boss, colored by difficulty: filled = killed, outline = wipes only. Hover or arrow-key over a day to see its bosses on the right with pulls and the result (Kill or best %); click a boss to open it, or a day to open that night. Chips filter by difficulty. Esc or a click outside closes it.
  - ⤢ grows it into a full-page calendar: each day lists its bosses with a difficulty dot and result. Week, Month and Season zoom, Tonight, and ⤡ to shrink back. Which one opens is remembered on your PC.
- **Server:** the nights list now includes each boss's best wipe % that night. Run `update-server.cmd` after publishing; until then the calendar shows the pull count instead.

## [1.9.93] - Unreleased
### Added
- **Dashboard: filter pulls by difficulty.** When a night has more than one difficulty (e.g. a heroic group raiding alongside the mythic re-clear), chips above the pull list pick All, Mythic, Heroic, Normal or LFR, with a count on each. Under All, each pull shows an M/H/N/L badge. The choice is remembered.

## [1.9.92] - Unreleased
### Added
- **Tabs, like a browser**, in the title bar. Each tab keeps its place: a recording keeps its position and the Logs page keeps its pulls, tab and drill-down while you look at something else.
  - Click to watch (Logs, Dashboard) opens the recording in a tab next to the log and switches to it. Watching another moment reuses that tab, so flipping between the log and the VoD is one click.
  - Ctrl+click or middle-click a sidebar item to open it in a new tab. + (Ctrl+T) opens a new tab; × or middle-click closes one (Ctrl+W).
  - Ctrl+Tab and Ctrl+Shift+Tab flip between tabs; Ctrl+1–9 jumps. Drag tabs to reorder.
  - Logs tabs are named after the pull shown (e.g. "Ula'tek #3"), recordings after the boss.
  - Up to 10 tabs. A hidden tab's recording pauses. Settings, Scene, Instant replay, Watch live and Admin have one tab each.

## [1.9.91] - Unreleased
### Fixed
- **Clipping in Recordings:** the clip bar no longer runs off the edge. The time, Done and Cancel stay on screen, and the Start, End and playhead labels aren't cut off.

## [1.9.90] - Unreleased
### Changed
- **Lower Go live delay:** NVIDIA streams now use the faster encoder preset with ultra-low-latency tuning, and AMD streams use the speed preset instead of quality. Expected to cut roughly 30–60 ms from the ~200 ms delay.

## [1.9.89] - Unreleased
### Added
- **Deaths tab on the Logs page**, like Warcraft Logs, for one pull or several picked:
  - Every raider death with its killing blow, overkill and how many defensives they still had ready. A wipe (4+ deaths to one ability within 2 s) folds into one row.
  - Killing blows by ability, and deaths by raider (click a name to see only theirs).
  - **Death recap** for the death picked: the last 5–30 s of hits, heals, shields, their own casts, defensives going on and off, and debuffs, with health after each, plus what was up when they died, what they pressed this pull and what was still ready (the Dashboard's defensive list, base cooldowns).
  - Click any row, or Watch, to open the recording there.
  - Events → Deaths lists raiders' deaths (not their pets').
### Fixed
- **Feign Death** no longer counts as a death on the Logs page (it threw off "Ignore events after death N").

## [1.9.88] - Unreleased
### Changed
- **Trends count like the Logs page** (and Warcraft Logs): support damage goes to the supporter, Refractive Images and Stretch Time are neither healing nor damage taken, Spirit Link and Tempered in Battle aren't damage taken (and count against the shaman's and paladin's healing), Guardian Spirit and Purgatory saves aren't healing, healers' healing on other raiders' pets doesn't count, and procs aren't casts. On the test logs every raider's damage, healing and taken now equal the Logs page's.
- Apps with **Send my Logs** on re-send last week's pulls with the new meters automatically. Older nights keep their old numbers (healing a little higher, taken slightly higher), so a Trends line can step at the week boundary.

## [1.9.87] - Unreleased
### Fixed
- **Lightspire Core** no longer shows up as casts. It has no on-use: its beam of light is a proc, so it's left out of Casts like other procs (it stays in Events).

## [1.9.86] - Unreleased
### Changed
- **"Send my pull logs" is now "Send my Logs"** and lives in Settings → Game → Game Settings instead of the Dashboard's top bar. It's the same setting, so it stays as you had it.

## [1.9.85] - Unreleased
### Fixed
- **Healing showed only shields** in 1.9.84 (about a fifth of the real total). Reading pre-pull buffs made raiders before their first event without "friendly" flags, so heals on them were dropped. Raiders are always friendly now; the Kith'ix kill's raid healing matches Warcraft Logs exactly again.
- A pet's copy of a spell under its own name (Dancing Rune Weapon's Vampiric Strike) stays in the pet's row instead of the death knight's, as on Warcraft Logs.

## [1.9.84] - Unreleased
### Fixed
- **Buffs from before the pull** (flask, food, augment rune, vantus, raid buffs) now show on the Buffs tab, up the whole fight. The log only lists them by spell ID at the pull, so their names come from the spell lookup.
- **Buff uses count like Warcraft Logs:** every stack gained and every refresh that didn't come with a stack change, not just each time the buff went on (Twist of Fate 5 → 127, matching WCL).
- **Compare with Warcraft Logs:** buffs pair by spell ID (same-named buffs no longer add up past 100%), same-named rows of ours add up instead of replacing each other, a 1-use difference no longer counts as a difference, and Compare everything skips whole-raid buffs (WCL adds uptime over everyone who had a buff).

## [1.9.83] - Unreleased
### Fixed
Checked against Warcraft Logs on the Mythic Kith'ix kill: raid healing now matches to the point, damage taken within 0.01%, and every raider's damage within 0.5% (most exact).
- **Support damage goes to the supporter.** Bombardments (and other `*_SUPPORT` damage such as Ebon Might) now counts for the evoker who gave it, not the raider whose hit it rode on.
- **Refractive Images and Stretch Time** shields are no longer healing, and what they soak is taken off damage taken (the images take it, or it comes later as Stretch Time ticks).
- **Spirit Link and Tempered in Battle** aren't damage taken (health moved between raiders).
- **Guardian Spirit's and Purgatory's saves** aren't healing.
- **Healers' healing on other raiders' pets and guardians** doesn't count, as on Warcraft Logs.
- **Casts no longer count procs**: Throw Glaive's and Reaver's Glaive's extra throws, Infliction of Sorrow, Twin Flame, Dream Breath's heal over time, Divine Hymn's ticks, Charge's impact. Alter Time's return always counts.
- **Abilities nest like Warcraft Logs** (Coup de Grace, Dominion of Argus, Diabolic Ritual, trinkets under their item, talents under the ability they come from), and a spell's heal and shield of the same name are one row.

## [1.9.82] - Unreleased
### Added
- **The sidebar folds.** The button at the bottom right of the sidebar folds it down to a strip of icons (names on hover) and the page next to it widens to fill the space; the same button brings it back. The app remembers which way you left it.
- **Sidebar sections fold.** Click a section heading (Analysis, Recordings, Settings) to fold it away; click again to open it.
- **The Logs page's pull list folds** to a thin strip (showing the pull or how many are picked), giving the logs the whole width. The arrows above the list fold it; click the strip to open it again.

## [1.9.81] - Unreleased
### Changed
- **Bug button** replaces the Discord button at the bottom of the sidebar (which only linked to another server). It opens a small box; what you write goes to the bug channel in our Discord with your name, the app version and the page you were on. Ctrl+Enter sends.
### Server
- New `bug-report.mjs` (added to the files `update-server.cmd` installs) and `POST /api/bug-report`. Set `GUILD_CLOUD_BUG_WEBHOOK` (a webhook on #toolkitbugs) or `GUILD_CLOUD_BUG_CHANNEL_ID` in `.env`. One report per raider every 20 seconds; mentions never ping.

## [1.9.80] - Unreleased
### Changed
- **Sidebar reorganized.** Instant replay and Watch live sit right under the Go live button. The "Raid night" section is now **Analysis**, holding **Dashboard** (the old Analysis page) and Logs. Manual moved below Clips in Recordings.

## [1.9.79] - Unreleased
### Changed
- **Picking pulls on the Logs page works like Excel.** The tick boxes are gone: click a pull to open it, Ctrl-click to add or remove pulls, Shift-click to pick every pull between the last one you clicked and this one (Ctrl+Shift adds the range). Two or more picked pulls are added up as before.

## [1.9.78] - Unreleased
### Fixed
- **Apex talents** show all their points (up to 4) in the Talents widget. Blizzard's tree lists fewer ranks for them, so they were capped and showed no rank badge.

## [1.9.77] - Unreleased
### Added
- **Compare everything** in Compare with Warcraft Logs. One click goes through every tab and puts all the differences in one text, so you don't have to click through each tab and raider.
  - Covers Damage Done, Healing, Damage Taken, Casts, Buffs and Debuffs for the whole raid, enemies' damage done and taken, and Damage Done, Healing, Damage Taken, Casts and Buffs for each raider.
  - It compares the whole fight with no filters, whatever the page is set to.
  - Only rows that differ by more than 2% are kept (buffs: more than 2 points of uptime, or a different number of uses), with each section's totals.
  - **Copy all** puts it on the clipboard; **Save as file** saves it as a .txt to attach to a chat.

## [1.9.76] - Unreleased
### Fixed
- **Talents widget drew trees wrongly.** Blizzard's class and spec lists also carry both hero trees' nodes and the empty node where the hero tree is picked, so they showed up as stray nodes inside the class and spec trees. Each tree now keeps only its own talents.
- A node far away from the rest no longer stretches a tree across the page (the Flameshaper tree's long line).
- The raider list no longer takes the picked raider's class colour; each name is in its own class colour.
### Added
- **Copy tree data** beside the raider list copies the tree and the raider's talents, for checking a tree that still looks wrong.

## [1.9.75] - Unreleased
### Added
- **Summary: talents widget.** Pick a raider to see their talents drawn like the game's talent page (and Wowhead's calculator).
  - It shows the class tree, the hero tree they picked and the spec tree, with every node.
  - What they took is bright (brass when maxed, green when partly ranked, with ranks such as 1/2). What they didn't take is dimmed.
  - Hover a node for its name, rank, which choice was picked, and its description.
  - The tree's layout comes from Blizzard through the guild server, so it needs the server update. The server fetches each spec's tree again once to get the layout.

## [1.9.74] - Unreleased
### Added
- **Summary: item level widget.** Every raider's equipped item level (worked out the way the game does), how many enchants they're missing, and how many gems they have, with the raid average.
  - Click a raider to see their gear: each slot's item, item level, whether it's enchanted ("No enchant" in yellow where one is expected) and its gems.
  - Item names, quality colours and icons come from Blizzard through the guild server, so it needs the server update.
  - It uses what each raider wore at the start of the pull.

## [1.9.73] - Unreleased
### Added
- **Compare with Warcraft Logs (owner only).** A panel above the tables on the Logs page puts our numbers next to Warcraft Logs' for the same fight.
  - Paste a report link and click **Load fights**. The fight that matches the pull (same boss, closest start) is picked for you.
  - It follows the tab you're on (Damage Done, Healing, Damage Taken, Casts, Buffs, Debuffs) and the raider you've clicked, and Enemies too.
  - Each row shows ours, theirs and the difference; gaps over 5% are highlighted. For a raider's abilities it shows what each side nests under the row.
  - On Buffs, each buff shows the section we put it in and why.
  - **Copy for Claude** copies the whole comparison as text to paste into a chat.
  - Warcraft Logs is asked through the guild server, so it needs the server update (new file `pulldesk-wcl-compare.mjs`). Answers are kept for 30 minutes.

## [1.9.72] - Unreleased
### Changed
- **Casts only counts what raiders actually cast.** Procs, passives and things picked up no longer count: Soul Fragment, Shattered Souls, Shadowy Apparition, Reclamation, a hunter pet's Frenzy, Fatebound Coin, Scornful Haste, Abomination Limb's pulls and the like.
  - A spell's extra parts count once with the cast: Fracture's extra hits, Felblade's charge, The Hunt's impact, Mutilate's second hand, Divine Hymn's ticks.
  - This applies to the Casts tab, the Casts column in Damage Done and Healing, active time, and the cast lanes.
  - They still show in Events, labelled Proc.

## [1.9.71] - Unreleased
### Changed
- **Done by ability nests like a raider's own abilities.** The same ability under several spell IDs is now one row (Fracture, Rampage, Death Sweep, Immolation Aura...), procs sit under what sets them off (Light of the Titans under Word of Glory), items' effects under the item, and pets' and guardians' spells under what summoned them. Click the arrow to open a row.

## [1.9.70] - Unreleased
### Added
- **Done to enemy:** on Damage Done, Damage Taken and Healing, the Group by list now has a third choice beside Done by source (still the default) and Done by ability.
  - Damage Done: **Done to enemy**. Healing: **Done to target**. Damage Taken: **By enemy**.
  - Each row is one enemy (or raider) by name, with how many of them there were, hits, crit %, who did it, and the rate.
  - Click an enemy's name to show only that enemy. The view goes back to Done by source.

## [1.9.69] - Unreleased
### Changed
- **Trends:** the Mitigations option is gone. Damage done, Healing and Damage taken stay.

## [1.9.68] - Unreleased
### Changed
- **Buff sections named and split like Warcraft Logs':** Major Group Cooldowns, Major Individual Cooldowns, Damage Buffs, Defensive Buffs, Healing Buffs, Movement Buffs, Raid Buffs, "Stances, Forms and Seals", Toy Buffs, and Uncategorized.
  - Cooldowns and raid buffs are worked out from the log, as before.
  - Stances, forms and seals go by name.
  - The rest go by each buff's description from the guild server: what it does to damage taken, damage or stats, healing, or movement speed.
  - Buffs with no description yet go under Uncategorized until it arrives.
- Sections now go by the whole raid even with one raider picked. One raider's Rallying Cry is still a group cooldown.
- Charts of a few raiders or stacks have whole-number ticks (0, 1, 2) instead of repeated ones.

## [1.9.67] - Unreleased
### Added
- **Casts: open up a spell.** In a raider's casts, click a spell to see when it was cast: a lane per caster with a mark for each cast (click one to watch it), under a chart of casts over the fight. It slices and zooms like the other charts, and the lanes follow it.
  - The table gives casts, casts a minute and the average gap between casts, for the slice in view.
  - Click ✖ to see everyone who cast it, or click a name to see just that caster.
  - From the casts overview, click a spell under "Most cast" to open it for everyone.
### Changed
- Stacked charts drawn as steps are now flat bars instead of slopes.

## [1.9.66] - Unreleased
### Changed
- **Drag to zoom in, like Warcraft Logs.** Dragging across any chart on the Logs page now zooms in: the slice fills the chart's full width, and everything else on the page follows it. That covers the buff and debuff lanes, the uptime bars, the casts' "When" bars and the cast lanes. Drag again to zoom in further.
  - **Zoom out** beside the slice shows the slice inside the whole fight again. **Whole fight** clears it, and so does right-clicking a chart.
  - The app remembers whether you were zoomed in or out.
  - Zoomed-in charts are smoothed less, so short spikes show.
- **Timelines can zoom too.** On Cooldowns and Buffs & debuffs, drag across any track to zoom in on that part of the pull, and click **Whole pull** to go back. A plain click still opens the recording at that moment.

## [1.9.65] - Unreleased
### Added
- **Buffs and debuffs: open up one raider.** With a buff or debuff opened, click a raider's name to see only theirs, as on WCL. Their name shows with an ✖ to go back to everyone.
- **Jump to another buff or debuff** from the dropdown beside the name. It lists what the raider in view had (or everyone, with no raider picked), by section, with a search box that takes a name or a spell ID.

## [1.9.64] - Unreleased
### Changed
- **Casts: pets are left out by default.** Pet and guardian casts no longer count for their owner, which made warlocks (thousands of Wild Imp casts) look far busier than they were. Turn **Pets** on to see the pets as rows of their own.
- **Stasis shows as Stasis (Store) and Stasis (Release)** everywhere on the Logs page, instead of two "Stasis" casts.

## [1.9.63] - Unreleased
### Changed
- **Protection paladin mitigations closer to Warcraft Logs:**
  - **Gift of the Golden Val'kyr** now has its own row. It credits the short Guardian of Ancient Kings it gives when health runs low, and that window no longer also counts as a Guardian of Ancient Kings cast.
  - **Sentinel** is now counted, at 1% per stack as its stacks wear off (15 to start).
- **Tempered in Battle (Damage)**: the health Tempered in Battle takes from the paladin to share out is a negative healing row, as on WCL. Like Spirit Link's damage, it isn't counted as damage that mitigations prevented.
- **Nesting:** Light of the Titans sits under Word of Glory. Leech from Sacred Weapon sits under Blessing of the Forge, the spell that summoned it.

## [1.9.62] - Unreleased
### Changed
- **Abilities nest like Warcraft Logs.** In a raider's ability table (and the chart above it), related spells now sit under one row you can open with ▸ (closed to start with):
  - Totems' copies of a spell go in with the shaman's own (Chain Heal from Surging, Healing Stream, Stormstream, Wind Rush and Spirit Link totems under Chain Heal).
  - A pet's or guardian's spells sit under what summoned it: Stormstream Totem (with Stormswell), Time of Need (the evoker's Past Self: Verdant Embrace, Living Flame).
  - Procs and talents under the ability behind them: Condensation and Tidewaters under Healing Rain; Golden Hour, the echo Reversion and Merithra's Blessing under Reversion; Fluttering Seedlings under Emerald Blossom; Overflowing Light under Holy Shock; Greater Judgment and Truth Prevails under Judgment.
  - Item effects under the item: Soulcoil Barrier under Soulcoiler Ritual Vessel, the runes under Omnium Folio.
  - Same-named spells still group as before (Dawnlight, Sun's Avatar), except Beacon of the Savior's two, which WCL keeps apart.
- **Negative healing rows** like WCL's: Spirit Link (Damage) for the shaman (health Spirit Link Totem took off raiders) and Light of the Martyr for the paladin (healing their own Light of the Martyr absorbed). Checked on the Mythic Kith'ix kill: -1.58m and -3.01m, as on WCL.
- Spell IDs next to a nested spell only show when two in the group share a name.

## [1.9.61] - Unreleased
### Added
- **Open up a buff or debuff.** On the Buffs and Debuffs tabs (and the raid's debuffs on enemies), click a name to see who had it: a lane per raider (or enemy) showing when it was on them, darker with more stacks and the stack count written on, plus count, uptime and highest stacks. Above it, a chart of how many had it and their stacks added up (a single raider's stacks when only one had it). Drag a slice and press **Zoom to slice**: the chart and every lane zoom together, and the counts and uptimes follow the slice. Hover a lane piece for its times and stacks; click a lane to watch that moment.

## [1.9.60] - Unreleased
### Changed
- **Mitigations now match Warcraft Logs much more closely** (checked against Puzzlebox on the Mythic Kith'ix kill; every row within about 4% of WCL):
  - **Elemental Warding** (and every other mitigation) no longer counts a killing blow's overkill. That one hit was why Elemental Warding came out ~14% high; it's now 2.35m against WCL's 2.33m.
  - **Versatility** is now its own row, worked out from each raider's versatility rating in the log (54 rating per 1%, with the diminishing-returns brackets above 1620 rating) plus Mark of the Wild while it's up; half of versatility comes off damage taken. 1.59m against WCL's 1.64m. It replaces the old "Versatility & other passives (estimate)" row.
  - Cooldowns and buffs are credited against the damage before every reduction (versatility included), talents before everything but versatility, and versatility on its own, which is how WCL's numbers come out.
- The meters the app uploads for Trends leave out overkill the same way, for pulls recorded from now on.

## [1.9.59] - Unreleased
### Added
- **Resources as graphs.** The Resources tab now opens on a chart of one resource (Mana first; pick Rage, Insanity, Holy Power and so on from the dropdown) for every raider who has it, as % of max or as the amount. For Mana it starts with just the healers; click names under the chart to show or hide lines. Click a raider in the table for each of their resources on its own chart (amount, scaled to the resource's maximum, drawn as steps), with the gained/wasted table under each.
- Resources the log only reads out now and then (holy power, combo points, soul shards...) are followed between readings from what was gained and what each cast cost, so the line moves with every change.
- **Zoom to slice** on Logs page charts (damage, healing, taken and resources): drag a slice, then press Zoom to slice in the chart's corner to see just that stretch; "Show the whole fight" or a right-click goes back.

## [1.9.58] - Unreleased
### Added
- **Healing: leave out healing to chosen raiders.** A new dropdown next to the ability picker ("Healing to everyone") lets you tick as many raiders as you like; healing they received is left out of the table, the chart, the per-ability numbers and the Pull by pull table. Handy for "how much did this healer put on others, not themselves or the tank". It also applies to Mitigations when that's on, and only on the Healing tab (other tabs ignore it).

## [1.9.57] - Unreleased
### Changed
- **Icon troubleshooting removed** now that icons work: the app no longer writes a summary of icon lookups to its log every minute, and spell tooltips no longer show where the icon came from (they still show the spell ID). The Diagnostics dialog's button is now **Copy log lines**: it copies recent Analysis, Logs page, updater and live-stream lines, plus warnings and errors, for pasting into a chat.

## [1.9.56] - Unreleased
### Changed
- **Updates no longer look like a crash:** after the brief "Updating" screen, the installer's progress window now stays on screen while the update installs and until it reopens the app. Before, the install ran hidden, so nothing was on screen for several seconds.

## [1.9.55] - Unreleased
### Changed
- **Mitigations show up straight away:** Elemental Resistance and other buff-based mitigations used to take a minute or two to appear, because the guild server looked up hundreds of buff descriptions on Wowhead (a few a second) the first time anyone opened the pull. The server now does those lookups as soon as a pull's full log arrives, and at start-up for the last three days' pulls, so the Logs page finds them ready. The app also starts reading them when the pull opens, before Mitigations is switched on, and shows "Looking up buffs and talents…" if they aren't in yet.

Needs the server update (`update-server.cmd`).

## [1.9.54] - Unreleased
### Fixed
- **Mitigation numbers now match Warcraft Logs much more closely** (checked against a Mythic Kith'ix kill):
  - Each damage reduction is now credited against the damage before *all* the reductions known to be on that hit, the way Warcraft Logs does it, instead of as if it came last. Before, a cooldown counted for less whenever something else was up at the same time. Elemental Resistance went from 3.17m to 3.53m (Warcraft Logs: 3.57m), and Astral Shift from 1.33m to 1.67m (1.66m).
  - **Spirit Link Totem's 10% damage reduction is counted** (it was looked up under the wrong spell ID). 1.29m against Warcraft Logs' 1.26m.
  - **Spirit Link's health sharing no longer counts as damage that reductions cut**, so hit counts match Warcraft Logs exactly (Elemental Resistance 382 hits, Spirit Link Totem 93).
  - **A shared Obsidian Scales counts for the evoker who shared it**, not the raider wearing it (it was showing up on a shaman).

## [1.9.53] - Unreleased
### Fixed
- **Hover cards no longer run off the bottom of the window:** the "who it came from / who it hit" card on the Logs page and the spell tooltips now open above the row when there isn't room below, and stay inside the window at the edges.
- **Mitigation rows show who they protected:** hovering Elemental Resistance, Devotion Aura and other mitigations (Healing with Mitigations on, or the Damage Prevented tab) now lists the caster and the raiders the damage was kept off, instead of an empty card.
- Hovering a grouped ability (several spells with one name) now counts all of its spells, not just the first.

## [1.9.52] - Unreleased
### Changed
- **Ctrl+R keeps your place:** reloading the window comes back to the page you were on (Analysis, Logs, Live, Settings...) instead of the raid recordings. On the Logs page it also keeps the night, boss and the pulls you had open. A fresh start of the app still opens on the recordings.

## [1.9.51] - Unreleased
### Fixed
- **Blank spell icons and "No description." on the Logs page (root cause):** the app's build tool caches parts of each screen to save work, and it cached the first, empty answer for each spell's icon and description. Rows drawn before the answer arrived kept showing nothing, while rows drawn later (collapsing and reopening a group) were fine. The icon and tooltip code now always reads the latest answer.

## [1.9.50] - Unreleased
### Fixed
- **Icons that appeared only after reopening a row:** an icon drawn before its spell's icon name was known never picked the name up when it arrived, while icons drawn afterwards worked (which is why collapsing and reopening a group showed its children's icons). Each icon now starts fresh as soon as its name arrives.

### Added
- **Copy icon log lines** also lists what every icon on screen is doing (name, whether the app has its picture, which source, drawn or blank), to pin down any icon that still stays blank.

## [1.9.49] - Unreleased
### Fixed
- **Blank spell icons (for real this time):** the icon pictures were downloaded and saved fine (they're in the app's `icons-v2` folder), but the page loaded them through the app's own `rficon://` address, and those requests got stuck inside the browser engine, blocking every icon after the first few. The page now gets each picture from the app directly and only falls back to Blizzard's and Wowhead's servers when the app has none.

## [1.9.48] - Unreleased
### Fixed
- **Invisible spell icons from the HD icon pack:** many game TGA files carry a fourth byte that isn't real transparency (the file says it has none, or it's 0 for every pixel). The server took it literally and turned those icons into fully transparent PNGs, which loaded fine but showed as empty boxes. Those icons are now opaque. The server's converted-pack cache and the app's icon cache start fresh so the invisible copies are not reused. **Update the server too.**
- The app log no longer says an icon image "timed out" when it had actually loaded.

## [1.9.47] - Unreleased
### Fixed
- **Blank spell icons on the Logs page:** the icon name was found, but the picture never loaded, and once every image source had failed (or one stalled) the box stayed blank until the page was reopened. Each source now gets 6 seconds, and after all fail the icon tries them again twice, with a short pause. The app's own icon fetch also gives up after 30 seconds instead of possibly hanging.

### Added
- The app log notes icon pictures that took over 3 seconds or weren't found (`[SpellIcons] Image ...`).

## [1.9.46] - Unreleased
### Changed
- **On-brand updates:** installing an update now shows a Room Forty "Updating" screen in the app, then installs silently (no Windows installer window) and reopens the app by itself. Updates also skip re-installing the Visual C++ runtime, which first installs still do.

## [1.9.45] - Unreleased
### Added
- **Icon call counts in the app log:** while the Logs page asks for spell icons and tooltip text, the app logs the first call and then, once a minute, how many calls it made, how many came back empty, the slowest, and any still running (with how long). This shows whether icon lookups are never asked, stuck, or answered empty.

## [1.9.44] - Unreleased
### Fixed
- **Open Log Folder works again:** the diagnostics dialog's button now opens the log folder directly (creating it if needed) instead of asking Explorer to highlight it, which did nothing on some PCs.

### Added
- **Copy icon log lines** in the diagnostics dialog (page icon at the bottom of the sidebar): copies the recent spell icon and Logs page lines from the newest app logs to the clipboard, ready to paste. The dialog also shows the log folder's path.

## [1.9.43] - Unreleased
### Fixed
- **Spell lookups no longer wait on Warcraft Logs' hourly limit:** when the guild's Warcraft Logs points ran low, its client paused for up to an hour, and spell icon and name lookups that reached it waited with it. They now give up after 8 seconds and try again later.

### Added
- Logging for spell icon lookups, so missing icons can be traced: the app's log says how long the guild server and Wowhead took and how many spells are still without an icon, and the server window notes journal requests that take over 3 seconds.

## [1.9.42] - Unreleased
### Fixed
- **Spell icons on the Logs page** now come from the same lookup as the video timeline (which already showed them): the app's own icon list, kept on disk, filled from the guild server and then Wowhead. Icons appear on their own as they're found, missing ones are asked again while they're on screen, and they're there straight away after a restart. Hovering an icon shows its icon name, or whether it's still being looked up.
- An icon that failed to load once no longer stays blank when the right icon arrives later.
- With an icon pack set, the server read the pack folder once per icon request at first (tens of thousands of files each time), which made icons slow; it reads it once now.

## [1.9.41] - Unreleased
### Changed
- **Abilities that share a name are one row** in a raider's breakdown, like Warcraft Logs: the total of every spell named Eviscerate, with an arrow to open each one. They're named the way Warcraft Logs names them where it can ("Eviscerate (Ancient Arts)"), otherwise with their spell ID. The chart's legend merges them too.

### Fixed
- **Spell icons fill in on their own** instead of after leaving and reopening a breakdown, and show straight away after restarting the app. The guild server answers with the icons it already has at once instead of waiting on new lookups, stops asking Wowhead for a while when it refuses, and remembers spells nobody knows for a few hours.

## [1.9.40] - Unreleased
### Fixed
- **Spell icons on the Logs page:** the guild server now also asks Warcraft Logs for a spell's icon when Wowhead and Blizzard have none (Wowhead's tooltips may be blocked from the server). Spells cached earlier without an icon are looked up again, once a day. The server log says when Wowhead refuses.

## [1.9.39] - Unreleased
### Fixed
- The server updater didn't install `icon-pack.mjs`, so updating the server to 1.9.38 failed and rolled back. It's in the updater's file list now, and a test checks that every file the server needs is on that list.

## [1.9.38] - Unreleased
### Added
- **HD icon packs on the guild server:** point `GUILD_CLOUD_ICON_DIR` at an unzipped icon pack, such as Clean Icons - Mechagnome Edition, and every raider's app shows those icons. The server reads the game's own formats (BLP and TGA) and turns each icon into a PNG the first time it's asked for. The folder can be laid out any way, and a pack added later is picked up without a restart.
- Icons the app saved earlier are checked with the server once a day, so a pack added later replaces them.

## [1.9.37] - Unreleased
### Added
- **Buffs that cut damage taken count as mitigations**, credited to whoever cast them: Elemental Resistance (from Healing Stream Totem) and any other raider buff whose description says it reduces damage taken. The percentage and damage schools come from the buff's description, or from the caster's talent of the same name; it counts only while the buff is up. Talents already counted as always-on passives aren't counted twice.
- **Spell icons are cached:** the app keeps every icon it loads on disk, and the guild server keeps a shared copy (`journal/icons/`), so icons load from your own server instead of Blizzard's or Wowhead's each time. The server can serve an icon pack first (an upscaled HD set, say): set `GUILD_CLOUD_ICON_DIR` to a folder of `<icon>.png` files on the server, or `GUILD_CLOUD_ICON_PACK_URL` to a link template with `{name}`.
- The app also looks up icon names on Wowhead itself, so icons show even when the guild server can't reach Wowhead.

### Changed
- "Damage prevented" is now **Mitigations** (Healing tab switch, bar key, trends and meters), and turning it on also turns on "+ passives".

## [1.9.36] - Unreleased
### Added
- **Passive reduction talents in damage prevented** (Healing, with "Damage prevented" and "+ passives" on): each raider's talents are read from the combat log and looked up in Blizzard's talent data (by the guild server, once per spec, kept for a week). Talents that always reduce damage taken, like Elemental Warding and Elemental Resistance, get their own rows at the percentage their description gives, for the damage schools they cover. What's left of the raider's usual cut of magic damage shows as "Versatility & other passives (estimate)".
- Talents whose reduction only applies sometimes ("for 8 sec", "while...", area damage) are left out; cooldowns are still counted from their auras.

## [1.9.35] - Unreleased
### Changed
- **Trends count kills only:** the first kill on each boss, then every reclear kill. Wipes are left out.
- **Healing bars show what kind of healing it is:** solid for heals, lighter for shields, striped for damage prevented (when switched on), with a key under the table.
- **Passive reductions are an estimate per raider now:** each raider's usual cut of magic damage when no cooldown is up, above what the whole raid gets (boss and raid-wide effects), and never more than a hit's own cut. For shamans it's labelled Elemental Resistance & other passives. The old figure counted every reduction on every hit and came out far too high.

### Fixed
- Spells first seen being absorbed by a shield had no damage school, so some magic damage was treated as physical (and the other way round) in damage prevented.
- Spell icons that didn't load the first time (the spell site was busy) are asked for again, and the server falls back to Blizzard's spell data for player spells.
- Active time can't start before the part of the fight you're looking at.

## [1.9.34] - Unreleased
### Added
- **Slicing the chart:** the slice shows its from, to and length while you drag, the drag keeps going if the mouse leaves the chart (it pins to the edge), and **right-click** goes back to the whole fight.
- **Enemy picker:** All enemies, **Bosses** or **Non-bosses**, any one kind of enemy (with its ID when names repeat), and for enemies that come in numbers, one **wave** or one **instance** of them.
- **Several abilities at once:** the ability picker has a search box and a **+** next to each ability to add it to what's shown; clicking a name shows only that one.
- **Layered expressions:** each expression you enter becomes a chip. Chips are **filters** (all must match) or **markers** (coloured lines on the charts wherever they match, like Warcraft Logs' decorators); turn them on and off, switch kind, or remove them.
- **Spell icons** next to abilities in the tables, with a tooltip (name, ID and description) on hover.
- **Sortable columns:** click a column header (name, amount, casts, hits, crit, uptime...) to sort; click again to flip.
- **Damage prevented is a Healing switch** now (the separate tab is gone): it credits damage kept off raiders to whoever cast the cooldown. "+ passives" also counts what talents and versatility took off magic damage (Elemental Resistance and the like) for the raider who has them. Devotion Aura, Guardian of Ancient Kings and Protective Light are now counted.
- **Trends include imported pulls:** pulls imported from Warcraft Logs get damage, healing and damage taken from Warcraft Logs (fetched in the background after the server update), so earlier progression and reclear kills show up.

### Fixed
- Active time could go just over 100%: the last moment of activity was counted past the end of the fight.
- Adds the boss summons count as their own enemies, not as the boss.

## [1.9.33] - Unreleased
### Fixed
- **Logs showed NaN, a flat chart, and ignored slices and the deaths filter.** Newer combat logs put a time zone after the time ("20:05:17.7771-4"), which the Logs page couldn't read, so every event lost its time. It reads both forms now.
- Dragging a slice keeps the whole fight on the chart (the slice is highlighted) while the tables update to the slice.

### Added
- **Filter expression help:** suggestions as you type (fields, operators, this pull's ability and raider names, then and/or), and a **?** cheat sheet with every field, the operators and clickable examples. Queries has the same box.
- **Raider lines on the chart:** click names under the chart to overlay their lines in class colours; raiders sharing a class colour get dashed or dotted lines. The first line you add hides the raid total (click Total to bring it back); Clear lines resets.

## [1.9.32] - Unreleased
### Added
- **Logs now works like Warcraft Logs.** Pick a pull, or tick several to add them up, then choose:
  - **Tables, Timelines, Events or Queries** (top right), and **Friendlies or Enemies**.
  - **Tabs:** Summary, Damage Done, Damage Taken, Healing, Damage Prevented, Buffs, Debuffs, Interrupts, Dispels, Resources and Casts.
  - **Filters:** an enemy, an ability, pets on their own rows, done by source or by ability, ignoring events after the first few deaths, and a filter expression (e.g. `ability.name ~ "venom" and target.name = "Dwarfix"`).
  - **Click a raider** for their abilities: casts, average cast, hits, average hit, crit %, uptime, miss % and DPS. Hover an ability to see who it came from and who it hit. The chart stacks their abilities.
  - **Buffs** are grouped into raid cooldowns, externals, personal cooldowns, raid buffs, consumables and other, each with its uptime drawn across the fight. **Debuffs** show what enemies put on the raid, or the raid's debuffs on any enemy.
  - **Events** lists every event behind the tab. **Queries** has ready-made questions (big hits, raiders below 20%, defensives pressed, potions, Bloodlust, boss casts) and saved ones of your own.
  - Several pulls are added up on one timeline, with a **Pull by pull** table underneath.
- **Trends:** a whole-raid section (raid DPS and totals per night). Progression nights count every pull up to the first kill; after that only kills count, so later weeks compare like with like.
- Apps send each pull's full combat log (about 10 MB gzipped) for the Logs page, and re-send last week's pulls on their own.

### Fixed
- **Damage taken was far too low.** Once a boss hit a hunter or warlock pet, the app treated the boss as that raider's pet and stopped counting its damage on the raid. Hits that shields soaked completely are now counted too.
- **Damage prevented was empty** for the same reason. It now also covers personal defensives (Obsidian Scales, Icebound Fortitude, Survival of the Fittest and others), and credits Anti-Magic Zone and Power Word: Barrier to whoever cast them.

### Notes
- Pulls from before 1.9.32 show their old meters until a raider's app re-sends them (pulls up to a week old, from saved combat logs).

## [1.9.31] - Unreleased
### Added
- **Casts** tab in Logs: a timeline of each raider's cooldowns, defensives and potions. Pick a raider for one row per spell.
- **Buffs & debuffs** tab: Bloodlust windows, debuff uptime on the boss, and a raider's cooldown buffs once you pick them.
- **Click to watch:** click a moment on any Logs chart or track to open the recording of that pull at that moment (yours if you have it, otherwise anyone's).
- **Deaths and Bloodlust on the charts:** red dashed lines for deaths, shaded bands for lust.
- **Logs → Trends:** how the raid and each raider did night by night on a boss, with averages and change.

### Notes
- Casts and buffs come from apps on 1.9.31, so pulls recorded by older versions show the meters but not these tabs.

## [1.9.30] - Unreleased
### Changed
- **The app is now called Room Forty Toolkit.** As with the last rename, only the name changes: settings, recordings, sign-in and updates carry on, and the old shortcuts are replaced.
- **Logs** is its own page in the side menu, under Analysis.

### Fixed
- **Meters were badly wrong.** The log the app uploads is trimmed to keep it small: no healing, and one damage line per enemy per second. The meters were built from that trimmed log. The app now works the meters out itself from every line of the pull and sends them with the upload (a small extra line), so they match the full log.
  - Pulls sent by older apps get no meters. Raiders with "Send my pull logs" on re-send last week's pulls from their saved combat logs automatically, so recent nights fill in.

### Added
- **Look at a slice of the fight:** drag across a meter's chart and every number recalculates for that window. "Whole pull" resets it.
- **Several pulls side by side:** in Logs, tick two or more pulls of a boss to see each raider's DPS, HPS, damage taken or damage prevented pull by pull, with their average and best, and the raid's rate per pull.
- **Damage prevented** (estimated): damage kept off raiders by cooldowns cast on them (Pain Suppression, Ironbark, Blessing of Sacrifice, Power Word: Barrier, Time Dilation, Zephyr, Anti-Magic Zone, Spirit Link Totem), credited to the caster. Shields already count as healing for whoever cast them.

## [1.9.29] - Unreleased
### Added
- **Meters**, built from the combat log the app already sends: **Damage done**, **Healing** (effective, with overheal and absorbs) and **Damage taken** per raider, with a rate-over-time chart (5-second steps; hover for values). Click a raider for their abilities (total, per second, casts, hits, crit %, overheal, share) and their line against the raid average. Pets and guardians count toward their owner.
  - In a pull's report: the new **Meters** section.
  - **Logs tab** in Analysis: pick a night, a boss and a pull to browse their meters.
- Pulls the server still has logs for are rechecked once in the background to add meters. Pulls imported from Warcraft Logs don't have meters yet.

## [1.9.28] - Unreleased
### Changed
- **Compare tab** in Analysis: the top-guild watcher moved here from Progression. Pick a boss to see your progression chart against a watched guild, the top guilds table, and the watcher's settings.

### Fixed
- Recordings: opening the viewpoints drawer (top-right of the player) no longer pushes the page past the window's edge. The drawer narrows on smaller windows and the player's buttons scroll sideways if they run out of room.

## [1.9.27] - Unreleased
### Fixed
- Combat potions now include Patch 12.1's **Liquid Luster** (its buff, Lustrous Gleam, counts as a pre-pot) and **Alluring Nostrum**. After `update-server.cmd`, pulls are recounted in the background: those the server still has logs for, and imported ones through Warcraft Logs.

## [1.9.26] - Unreleased
### Added
- **Imported pulls** (from Warcraft Logs) now fill the **Avoidable damage** and **Consumables & buffs** widgets. For each imported pull the server fetches:
  - gear and buffs at the pull (food, flask, augment rune, weapon oil, vantus, enchants, and raid buffs with who brought them)
  - hits from the boss's avoidable abilities, matched by spell ID or name
  - combat potion casts
- This runs in the background after `update-server.cmd` for pulls already imported, after each new import, and again for a boss when its avoidable list changes.

## [1.9.25] - Unreleased
### Changed
- **Switches** replace the checkboxes in Avoidable damage.
- **Progression and Reclears filters:**
  - In **Wipe causes over time**, switch a cause off to leave the pulls it ended out of every widget (boss health, stats, early deaths, avoidable damage, consumables, raiders). Use it for fluke wipes like Venom Rupture.
  - In **Early deaths by night**, switch a raider off to leave them out of the raider-based widgets (early deaths, avoidable damage, consumables, raiders).
  - What's left out is shown at the top with **Include everything**, and it's remembered per boss.
- **Wipe causes over time** shows the top 8 causes, with "Show all" for the rest.
- **The boss list** is in the order bosses were first killed; bosses not yet killed come last.
- **Killed before we tracked it** is removed now that past logs can be imported. The server ignores the old setting.

## [1.9.24] - Unreleased
### Changed
- **Progression and Reclears boss list:** every Mythic boss, plus only the lower-difficulty bosses you choose (starting with Coiled Altar and Ula'tek on Heroic). Editors change the list with **Choose bosses** next to the Boss dropdown.
- **Import a whole tier** is now owner-only, both on the page and on the server (and not while viewing as a role). Pasting single reports works as before.

## [1.9.23] - Unreleased
### Added
- **Import a whole tier from Warcraft Logs** (Analysis → Import from Warcraft Logs): enter the guild, realm and region once and press **Find our reports**. The server lists every report the guild posted, grouped by raid, with raids from the last 60 days ticked, and imports them in the background with a progress bar. Pulls already here are skipped, so it's safe to run again.
- Warcraft Logs calls flex Mythic plain Mythic, so imported Mythic pulls of a boss the app has as flex Mythic (Kith'ix) join those pulls.

## [1.9.22] - Unreleased
### Changed
- **Night summary:** one boss at a time. A Boss dropdown next to Night picks which boss's widgets to show (it starts on the boss pulled most that night).
- **Progression** now holds only the pulls up to and including the first kill on that difficulty, across all recorded history (Warcraft Logs imports included). Everything after is in the new **Reclears** tab, which has the same widgets apart from the top-guild comparison.
- For a boss killed before Bellhop tracked it (Ula'tek), editors can tick **Killed before we tracked it** so all its pulls count as reclears. Importing the old progression nights from Warcraft Logs and leaving it unticked shows them under Progression instead.
- Consumables & buffs: the Pre-pot column and the Gems column and strip are removed. The log lists gems but not empty sockets, so gems can't be judged reliably. A pre-pot still counts toward combat potions.

## [1.9.21] - Unreleased
### Added
- **Consumables & buffs** in Analysis, read from each raider's gear and buffs at the pull (advanced combat logging):
  - **Night summary and Progression:** raid-wide rates (food, flask, augment rune, weapon oil, vantus, pre-pot, combat potions used of possible) and a raider grid. Click a raider, or use the Show dropdown, for their own view: enchant slots, gems and a card per consumable.
  - **Pulls → Consumables & buffs:** the raid buffs at the pull and who brought them (Arcane Intellect, Fortitude, Battle Shout, Mark of the Wild, Skyfury, Blessing of the Bronze), and who was missing what.
  - Combat potions possible = a pre-pot plus one per 5 minutes of the pull. Food, flasks and runes are recognised by their buff's name and tooltip (looked up once on Wowhead and cached), so new tiers need no update.
  - Gems: the log lists gems, not sockets, so a slot without a gem shows as "No gem" rather than missing.
- Pulls whose logs the server still keeps are rechecked once in the background to fill this in; older ones show without it.

## [1.9.20] - Unreleased
### Changed
- **Avoidable damage:** each raider row has a damage bar and their damage taken (6.8M; hover for the exact number). A switch next to each raider leaves them out of that ability's totals (e.g. a tank soaking it on purpose); totals, raiders hit and pulls update, and anyone left out moves to the bottom, faded. "Include everyone" resets it.
- The Combat pots column and the Admin page's potion list are removed; a consumables and buffs view is coming instead.
- Admin: your own personal role (the one named like you) isn't a column; the "You" column covers it.

### Fixed
- An ability card showed "Add to avoidable" for an ability already added from the Journal under its other spell ID (Venom Roar). Cards now match by name, and turning it off from either removes it.

## [1.9.19] - Unreleased
### Added
- **Admin page** (owner only, under Settings): a table of what each Discord role can see and do. It covers seeing and editing Analysis, the top-guild watcher, watching live, sending clips to your own or any channel, editing personal channels, editing anyone's flags, and the recruiting page. You always have everything and aren't in the table. Add or hide role columns, Save, or reset to the .env defaults. Until you save, everything works exactly as before (the defaults come from the existing `*_ROLES` settings).
- **View as role**: see the app as a role does (menus, buttons and what the server allows). A "Viewing as …" pill in the title bar has Exit. It lasts until you exit or restart.
- **Combat potion list** editor on the Admin page.
- Menu items a role can't use are hidden (Watch live, Analysis).

### Server
- New `GUILD_CLOUD_OWNER_IDS` (your Discord user ID) in the server `.env`, then run `update-server.cmd`. Discord: Settings → Advanced → Developer Mode, then right-click your name → Copy User ID.

## [1.9.18] - Unreleased
### Changed
- **The app is now called Bellhop** (Room Forty's raid assistant). The new name shows on the window, title bar, tray, Start menu and desktop shortcuts, the installer and link pages. Nothing else changes: settings, recordings, sign-in and updates carry on as before, and the old "RoomFortyRecorder" shortcuts are replaced. A taskbar pin may keep its old label until you re-pin it.

## [1.9.17] - Unreleased
### Added
- **Avoidable damage** in Night summary and Progression: one row per avoidable ability with damage taken, hits, raiders hit, pulls and deaths it caused. Click a row to see who got hit.
- **Combat potions**: a "Combat pots" column in the raider tables, and combat potion uses in a pull's Defensives tab. Matched by name, so every quality and the cauldron version count. The list starts with Light's Potential and is stored on the server (an editor for it comes with the admin dashboard).
- The Journal and ability cards show **Hits as**: the spell IDs that actually hit your raid when they differ from the journal's (e.g. Venom Roar is 1302884 in the journal but hits as 1302914 and 1302917).

### Changed
- **Avoidable abilities match by name as well as ID**, so an ability counts under every spell ID it hits as. Adding Venom Roar from the journal now counts both its magic and physical hits. Pulls older than a day are rechecked in the background when the list changes.
- The Pull desk is now called **Analysis**.

### Fixed
- Journal abilities no longer show twice when the server had the boss saved from an older version. It now rebuilds its saved copy, with no need to clear anything.

Run `update-server.cmd` after publishing.

## [1.9.16] - Unreleased
### Fixed
- **Journal and ability cards: text and icons.** Blizzard's journal gives no text for abilities (in game it's the spell's tooltip) and its spell endpoints don't answer for boss spells, so text and icons were missing (Kith'ix looked empty). Ability text and icon names now come from Wowhead's tooltips for the difficulty you're viewing (Normal, Heroic, Mythic, flex Mythic), fetched once per spell by the guild server and cached for good; icon images load from Blizzard's image server. The Journal view fills them in over a few seconds on a boss's first visit.
- Abilities the journal lists once per difficulty (repeated "Damage Dealers", "Venomous Hulk"...) are merged into one, with every distinct line and ability kept.
- The stage list stays in view while scrolling and scrolls to a stage on click; headings with no spell (an add's name) are labels instead of empty boxes.

## [1.9.15] - Unreleased
### Added
- **Ability cards:** hover (or tab to) any boss ability name in the Pull desk (wipe causes, a pull's killing blows, Progression causes) for its card: Blizzard's journal text, spell ID with a copy button, ability tags, how many pulls it ended / raiders it killed / early deaths on that boss and difficulty, and **Add to avoidable** for that boss (editors).
- **Journal view** (Pull desk → Journal): the boss's Encounter Journal by stage, with a difficulty switch for the difficulties you've pulled, your raid's wipes and deaths on each ability, Heroic/Mythic-only abilities dimmed on lower difficulties (when Blizzard provides the tags), and an avoidable button per ability. **Also hit your raid** lists abilities from your logs the journal doesn't name (adds, sub-spells). If a boss isn't found by name, editors can paste its journal ID or link.
- Text and icons come from Blizzard's free Game Data API, cached on the guild server (a few requests per boss per patch). Needs `GUILD_CLOUD_BLIZZARD_CLIENT_ID` and `GUILD_CLOUD_BLIZZARD_CLIENT_SECRET` in the server `.env`; run `update-server.cmd`.

## [1.9.14] - Unreleased
### Changed
- Pull desk raider tables: the "Pots" and "Stones" columns are now "Health pots" and "Healthstones".

## [1.9.13] - Unreleased
### Fixed
- **Flex Mythic raids (Kith'ix)** now count in the Pull desk. WoW gives flex Mythic (10-30 players) its own difficulty ID (233), which the Pull desk didn't know, so those pulls were never captured, refused by the server and skipped by the combat log scan. They're now tracked and shown as Mythic.
- The automatic backfill checks your last week of combat logs once more after this update, so flex Mythic pulls it skipped before (e.g. last night's Kith'ix) are sent without doing anything. Run `update-server.cmd` first so the server accepts them.

## [1.9.12] - Unreleased
### Fixed
- Send to Discord failed with "Internal server error": the guild server refused the clip's preview image as too large. The server now accepts it (run `update-server.cmd`), and the preview is smaller.

## [1.9.11] - Unreleased
### Changed
- **Send to Discord sends a short clip** instead of a link to the whole recording, so Discord plays it inline. The app cuts 30 s starting **5 s before** where you are in the video (a lead-up to the moment), re-encodes it to 720p H.264 (a few MB, any recording codec), uploads it to the guild cloud and posts it with a preview of the moment. The clip also appears under Clips. Works for recordings that are only on your PC too. Needs the server update for the preview image.

## [1.9.10] - Unreleased
### Fixed
- Typing in a text box while a video is open (the Send to Discord note, tags, chat) no longer controls the player: Space, K, J, L, the arrow keys, comma and period now type as normal instead of pausing or seeking.

## [1.9.9] - Unreleased
### Added
- **Missed pulls are sent automatically** from your saved combat logs. With "Send my pull logs" on, the app checks finished combat log files from the last week (2 minutes after start, then every 30 minutes, never during a pull), asks the server which pulls it still needs, and sends only those, with the boss % from your recordings. Each file is checked once (again only if it grows). If several raiders' apps have the same night, only one sends each pull. Nights the app wasn't running for now fill in on their own the next time it is.
- Pull desk **Upload from combat log** (Night summary and Progression, for everyone): send a specific log file now, without waiting for the automatic check. Pick a combat log file from your WoW Logs folder, **Scan** it (bosses, pulls, kills, times), tick the bosses and **Upload**. Each pull gets the full report (cooldown plan, avoidable hits, defensives), placed at its real time on the right night, with the boss % from your recording where there is one. Pulls the server already has a log for are skipped; a Warcraft Logs import gets upgraded to the full report.
- Pull desk **Import from Warcraft Logs** (Night summary and Progression, for editors): paste report links to backfill pulls the app didn't capture. Tracked-difficulty boss pulls are added with result, boss %, roster with roles and deaths with killing blows, so they count in both views (wipe causes, early deaths, first kill). Pulls already here are skipped; a pull the app saw but never got a log for is filled in, keeping the app's boss %. Pull numbers are redone in time order. Imported pulls show "WCL" instead of Open (no cooldown plan, avoidable hits or defensives without the app's log). Uses the recruiting page's Warcraft Logs keys.
### Changed
- Night summary and Progression now count pulls the app saw but nobody uploaded a log for (after 10 minutes), from what the app reported: result, boss % and length.

## [1.9.8] - Unreleased
### Added
- Pull desk **Avoidable hits**: open a raider, and each spell lists every moment they were hit as a button (`0:51 ×5`). Click one to open that raider's recording 4 s before the hit. Ticks within 5 s of each other are one moment. Reports from before this version need **Re-run** (logs are kept 30 days) to get hit times. Run `update-server.cmd` for the server side.

## [1.9.7] - Unreleased
### Added
- Pull desk has three views: **Pulls** (the per-pull reports), **Night summary** and **Progression**.
  - **Night summary:** pick a raid night. Per boss: pulls, kills, best and median wipe, time in combat, why pulls ended (a raid-wide mechanic or the first death's killing blow), a sortable raider table (early deaths, first deaths, cooldown plan missed/off, avoidable hits, defensives, potions, healthstones) and every pull, each opening its report.
  - **Progression:** pick a boss. Boss health at the end of every pull with the best-so-far line, night markers and the first kill; a table view; night-by-night totals; wipe causes per night; each raider's early deaths per pull night by night.
- **Send to Discord** button on recordings and clips (next to the share link): pick a text channel, add a note, optionally "watch from" the current time. It posts a share link Discord plays inline, so there's no file-size limit. Officers can send to any channel; raiders only to their own personal channel. Needs the video in the guild cloud.
- **Personal channels** (officers, in the Pull desk header): which raider owns which Discord channel. Personal channels show first in the send dropdown, labelled with the raider.
- **Flag this moment** on Watch live: the Flag button or **B**. Tonight's flags show under the header with an editable note; in Pull desk they show on that pull's report (brass ticks on the boss health line, a list with Watch buttons that open the recording at that moment).
- **Top-guild watcher** (Pull desk → Progression → Top guilds): officers pick up to 3 guilds that log publicly; the server crawls Warcraft Logs for their Mythic pulls on every boss up to the first kill. A table compares their pulls, nights and kill dates with Room Forty's, and **Compare with…** draws their best-so-far line on the boss health chart. It starts **frozen** (no automatic crawls; **Crawl now** still works) until an officer unfreezes it for a new tier; then it crawls daily at 6 am server time. Uses the same Warcraft Logs keys as recruiting.
- Share link pages accept `?t=seconds` to start the video there.
- Guild server: `pulldesk-summary.mjs` builds both summary views from the reports it already keeps, `coach.mjs` handles flags and clip sending, and `watcher.mjs` crawls the watched guilds. Run `update-server.cmd` to install them.

## [1.9.6] - Unreleased
### Added
- Recruiting: a **Tanks** tab with every tank spec, ranked against other tanks, with the Room Forty yardstick and comparison for your own tanks. Settings saved with the DPS-only list pick up the new tab automatically.

## [1.9.5] - Unreleased
### Added
- Recruiting: **your guild** (Room Forty) is crawled the same way, progression pulls up to the first kill on the tracked bosses, for comparison:
  - A **Room Forty** tab with every raider (tanks and healers too).
  - A yardstick line on the DPS tab with your team's median parse, early deaths per pull and how many are on assigned mechanics (follows the Spec filter).
  - **Compare with Room Forty** ranks your raiders alongside the candidates, tagged R40.
  - The guild is found in Raider.IO's rankings automatically; Settings has a realm field in case it isn't.
- Recruiting page has a browser tab icon.

## [1.9.4] - Unreleased
### Changed
- Recruiting ranks **every DPS spec** by default, not just Arms Warriors and Warlocks. A **Spec** dropdown ranks one spec against itself, or all specs together. Roles come from each log's player details (spec name as fallback). Settings saved with the old Arms/Warlock list switch over automatically; spec groups can still be set to roles (`dps`, `healer`, `tank`) or class + specs.

## [1.9.3] - Unreleased
### Changed
- Recruiting: a guild whose public logs are all from other raids or Mythic+ is skipped instead of scanned report by report ("none from this raid, skipping"), saving Warcraft Logs points on guilds that don't log the current raid publicly.

## [1.9.2] - Unreleased
### Fixed
- Recruiting: a guild found on Warcraft Logs but showing "0 reports" is now checked again without the raid-zone filter. Any reports with pulls on the tracked bosses are used, and the crawl log says which zones the guild's reports are in, so a filter mismatch can't hide a guild.
- Recruiting: Raider.IO pages get more time before retrying (they timed out on the first live run).

## [1.9.1] - Unreleased
### Fixed
- Recruiting: guilds weren't found on Warcraft Logs ("No guild exists for this name/server/region"). The crawler now looks each guild up first, with the region in capitals and both realm spellings, then fetches reports by guild ID. Guilds that still can't be found are listed as skipped.
- Recruiting: "Test with 1 guild" keeps trying (up to 10 guilds) until it finds one with public logs on the tracked bosses.
- Recruiting page: no light band under the content; "1 guild" instead of "1 guilds".

## [1.9.0] - Unreleased
### Added
- **Recruiting page** on the guild server (`/recruit`, officers only, Discord sign-in). Ranks raiders of chosen specs (default Arms Warrior and any Warlock) from US guilds ranked 200-600 world, using only progression pulls up to each guild's first kill on The Coiled Altar and Ula'tek:
  - **Early deaths:** first 2 per pull, ignoring Venom Rupture and deaths after the wipe call.
  - **Mechanics vs their own raid:** Venom orbs, Wail of Terror kicks, and eggs picked up before 2:30 (assigned soak team).
  - **Parse:** median or best percentile.
  - Adjustable weights, filters, per-boss breakdown and links. It crawls Raider.IO and the Warcraft Logs API on the server, caches everything, stays within the hourly API points, and can run daily. See `docs/Recruiting.md`.

## [1.8.12] - Unreleased
### Fixed
- Releases: the draft is created only after the installer is built, with the installer, blockmap and `latest.yml` already attached. A draft published too early (1.8.11) had no files, so the app's update check said "No published release found yet".
- Windows: the app sets its app ID to match the installer's shortcuts, so the running window uses the pinned shortcut's taskbar button and icon.

## [1.8.11] - Unreleased
### Added
- Pull desk **Defensives** tab: raid cooldowns used (with who and when), then every raider with their personal and external defensives, health potions and healthstones. Externals show who they were cast on. Abilities are matched by name, using the guild's Warcraft Logs query lists.
- Pull desk deaths show **what was still ready**: each death row says how many defensives or consumables the raider had available, and opening it lists them next to the last hits (with "not used this pull" or when it was last used), plus what was on cooldown and for how long. Grouped raid deaths say how many had a defensive ready. Based on base cooldowns, so it's an estimate.

### Changed
- The Pull desk report is split into tabs (Deaths, Defensives, Cooldown plan, Avoidable hits) with counts, instead of one long page. The last tab you picked is remembered.

Server: run `update-server.cmd` (adds `pulldesk-defensives.mjs`), then Re-run older reports to fill in the new sections.

## [1.8.10] - Unreleased
### Fixed
- Server updater: "The system cannot find the file specified" when the Node scheduled task has a different name, or the server is run by hand. The updater now finds the task by name or by its action pointing at `server.mjs`; with no task, it stops any Node running `server.mjs` and starts it again in its own window.

## [1.8.9] - Unreleased
### Fixed
- Server updater: on Windows PowerShell 5.1 the window could close at once without doing anything. The script now finds its folder at runtime, `update-server.cmd` asks for administrator rights itself and runs everything in one window, and any error stays on screen and goes to `update-server.log`.

## [1.8.8] - Unreleased
### Changed
- **Timeline review panel** replaces the progress bar on raid recordings that have a spell timeline:
  - A ruler with tick marks and times, deaths (skulls) and the playhead. Click or drag on the ruler or any empty part of a row to scrub; hover shows the time under the cursor.
  - Drag the top edge to resize the panel. Rows and spell icons grow with it (up to 56 px icons), and the size is remembered. Works in full screen.
  - Ctrl + scroll zooms around the cursor (up to 48x), scroll pans, the zoom buttons keep the playhead in place, and Fit shows the whole pull. While playing, the view follows the playhead unless you've just scrolled.
  - Deaths draw a faint line through the rows; clicking a skull jumps 2 s before the death.
  - Collapsed, the panel is just the ruler, so it still works as the scrub bar.
- Clip mode still uses the classic slider for its start and end handles.

## [1.8.7] - Unreleased
### Added
- Guild server updater (`update-server.cmd` / `update-server.ps1`): installs the server files from the latest published release, checks them, backs up the old ones, restarts the Node task and rolls back if the server doesn't come back. `-InstallDaily` runs it every morning. See "Updating the server" in `docs/GuildCloudServer.md`.
- `/health` reports the server's installed release version.

## [1.8.6] - Unreleased
### Added
- Spell timeline under raid recordings shows each spell's icon instead of a lettered tile. Icons are looked up from Wowhead the first time a spell is seen and cached, so the app doesn't get bigger; offline, the old tiles come back.
- **Spells** filter on the timeline: every boss, add and own spell in the pull with its icon and cast count, a search box, and All/None per group. Hidden spells stay hidden on every recording until you show them again.

### Fixed
- Pull desk: reports built before the 1.8.5 server update no longer say "never cast" for a missed assignment. Re-run the report after updating the server to see the nearest cast.

## [1.8.5] - Unreleased
### Changed
- Pull desk, **Cooldown plan**: one collapsible row per raider, raiders with misses first. Open a row to see each assignment and how far off it was (`+3.2s`, `-6s`). For a missed one it says when the nearest cast of that spell was, or "never cast".
- Pull desk, **Avoidable hits**: one collapsible row per raider with totals and the spells they were hit by. Open a row for hits and damage per spell. Per-spell damage needs a Re-run on reports from before this version.
- Scrollbars match the brass theme.
- Deaths to environment damage no longer show "nil" as the source.
- Guild server: per-pull Discord posts are off by default. Set `GUILD_CLOUD_PULLDESK_POST_PULLS=true` to turn them back on.

## [1.8.4] - Unreleased
### Fixed
- The title bar no longer covers the top of the sidebar status card.

## [1.8.3] - Unreleased
### Added
- **Check for updates** link under the version number in the sidebar. It shows what the updater is doing (checking, up to date, downloading with a percentage), then changes to "Restart to update" once the new version has downloaded. The app still checks by itself at startup and once a day.

## [1.8.2] - Unreleased
### Changed
- **Sidebar redesigned to match the Room Forty mockup**: narrower, one compact status card (recorder status with mic and crash icons, cloud status underneath, details on hover as before), a full-width Go live button, smaller rows with one icon style, and the selected page shown as a filled row with a brass icon. Group divider lines are gone; spacing separates Raid night, Recordings and Settings.
- Title bar: the Room Forty mark and name sit at the top left, over the sidebar.

## [1.8.1] - Unreleased
### Fixed
- Recorder status card: the keyhole logo was cut off at the right edge.
- Cloud status light is brass instead of the old blue.
- Raid night items in the sidebar are spaced like the Recordings items.

## [1.8.0] - Unreleased
### Changed
- **New Room Forty look**: brass on walnut colors, a new keyhole "40" app icon, and "Room Forty Recorder" in the title bar. Headings on the Pull desk and Watch live pages use a serif face. Kills stay green. Watch live, Pull desk and Instant replay sit under a new "Raid night" heading in the sidebar.

### Added
- **Pull desk**: a report for every Mythic raid pull, about 10 s after it ends. It shows the wipe cause, deaths with killing blows and a Watch button that opens that raider's recording 10 s before they died, a check of every assignment in the boss's cooldown note, and avoidable hits. Each report is also posted to the boss's Discord channel. Open it from the new sidebar page. One raider's app uploads a small filtered copy of the pull's combat log; turn **Send my pull logs** off on the page to opt out. Needs the updated guild server (see `docs/PullDesk.md`).

## [1.7.1] - Unreleased
### Added
- **Go live quality** (gear next to Go live): resolution (720p to 1440p, or same as recording), frame rate (same as recording or half) and bitrate (3-20 Mbps). Applies the next time you go live; recordings are unaffected.
- Watch live: **Lowest delay** mode (default) shows the picture as soon as it arrives instead of holding it back to match the game audio. Click it to switch to **Audio sync**.

### Fixed
- Watch live: the controls were hidden under the title bar.
- Watch live: the buffer figure now shows the current value instead of the average since the stream started.

## [1.7.0] - Unreleased
### Added
- **Watch live** in the app: a new sidebar page lists who is live and plays their POV in the app (click a name or press 1-9; F for fullscreen, Esc to stop). Only Discord roles set on the guild server can watch (Raider+ and Officer by default); everyone can still go live.
- **Spell timeline** under raid videos: the boss's casts (cast-time abilities as bars, interrupted casts dashed), adds' casts, and your own casts. Click any marker to jump there; zoom in to read names. Recorded from the combat log for new pulls.
- **Go live**: stream your POV to the guild in 1080p with about half a second of delay. Turn it on with the new button in the sidebar; it stops by itself when WoW closes. Uses your Discord sign-in, no extra passwords.

## [1.4.0] - 2026-10-15
### Changed
- Updates are now published from the new maintainer's GitHub repository. Raiders on 1.3.1 or earlier need to install 1.4.0 manually once; after that it auto-updates as before.
- Guild cloud server and Cloudflare Worker sources (R2 storage) now live in `guild-cloud-server/`.

### Merged from Warcraft Recorder 7.13.3
- Include Kith'ix in the current raid tier for recording and automatic uploads.
- [Issue 910](https://github.com/aza547/wow-recorder/issues/910) - Prevent rapid playback controls from causing a repeating play/pause cycle.
- [Issue 863](https://github.com/aza547/wow-recorder/issues/863) - Preserve the last valid overrun setting when its input is cleared.
- [PR 907](https://github.com/aza547/wow-recorder/pull/907) - Better rotation of application logs (keeps up to 500).
- Electron 42 -> 44.

## [1.3.1] - 2026-09-16
### Fixed
- Recover the renderer automatically after a crash or failed IPC send.

## [1.3.0] - 2026-09-06
### Changed
### Added
- [Issue 730](https://github.com/aza547/wow-recorder/issues/730) - Add per-source audio track routing.

### Fixed
- Add Nymrissa "World LFR" difficulty.

## [7.13.2] - 2026-08-30
### Fixed
- Fix log path config not being applied correctly.

## [7.13.1] - 2026-08-30
### Changed
- Always show instant replay button, but disable it when not available.
### Added
- Add the `2560x720` resolution option.
- [Issue 894](https://github.com/aza547/wow-recorder/issues/894) - Displays the age of the latest combat log in settings to make it easier to spot misconfigurations.
- There is now a "open location" button for configured log paths for ease of access.
- Azra'tec recording support (delve boss, it will record as if it were a Mythic raid encounter).
### Fixed
- [Issue 879](https://github.com/aza547/wow-recorder/issues/879) - Restore clip source navigation after the React Table v9 migration.
- Better tracking of Coiled Altar fight progress.
- Fix localisation of the Instant Replay button.
- [Issue 880](https://github.com/aza547/wow-recorder/issues/880), [Issue 900](https://github.com/aza547/wow-recorder/issues/900) - Take noobs `0.0.205` which has a bunch of added mutex protection around the replay buffer. 

## [7.13.0] - 2026-08-27
### Changed
- [Issue 843](https://github.com/aza547/wow-recorder/issues/843) - Revamp the Lock, Tag and Delete dialogs to enable per-video control.
- Migrate to React Table v9.
- Tidy the shortcut indicators.

### Fixed
- [Issue 879](https://github.com/aza547/wow-recorder/issues/879) - Fix clip source navigation not scrolling to recordings on later table pages.

## [7.12.0] - 2026-08-18
### Added
- [Issue 730](https://github.com/aza547/wow-recorder/issues/730) - Add per-source audio track routing.
- Update M+ timers for Midnight season 2.

### Fixed
- [Issue 886](https://github.com/aza547/wow-recorder/issues/886) - Fix the delete dialog which had misaligned indexing.
- [Issue 891](https://github.com/aza547/wow-recorder/issues/891) - Fix a bug where opening the drawer while filtering could crash the UI.
- Disable the upload, download and source controls when storage filters are applied.
- Ctrl + clicking a selected row will no longer unselect it.
- Fixed a handful of phrases that were not getting translated.


## [7.11.1] - 2026-07-25
### Fixed
- Fix an issue where the pagination buttons were not working.

## [7.11.0] - 2026-07-25
### Added
- Add the ability to seek to a clip's source, if it is still available.
- Added some hotkey hints to the video selection table.
- [Issue 877](https://github.com/aza547/wow-recorder/pull/878) - Instant replay is now available in the overrun.
  
### Fixed
- [Issue 855](https://github.com/aza547/wow-recorder/issues/855) - Share log handler timeouts between game modes.
- Fix an issue where the progress bar on the video player would not be set correctly until it started playing.
- [Issue 876](https://github.com/aza547/wow-recorder/issues/876) - Fix tag dialog not opening on some categories.

## [7.10.1] - 2026-07-18
### Fixed
- [Issue 869](https://github.com/aza547/wow-recorder/issues/869) - Handle unrecognized encoders without an error.
- Fix an issue where blocked click events inside the kill video creator meant you could not interact with the timeline.
- Fix an issue where blocked click events inside the tag dialog meant you couldn't click to move the cursor.

## [7.10.0] - 2026-07-15
### Changed
- Toggling playback rate now descends the options rather than ascends.

### Added
- Added the instant replay feature. You can now view a recording, as it is recording, without interrupting it.
- Add the ability to filter uploads by character name and realm.

### Fixed
- [Issue 868](https://github.com/aza547/wow-recorder/issues/868) - Fixes storage toggle responsiveness.

## [7.9.0] - 2026-06-26
### Changed
- Update to Electron 42 and related packages.
### Added
- Midnight Season 2 dungeon and raid support.
### Fixed
- Accept `wow_anniversary` as a classic combat log path. Support for anniversary realms is still best effort but should just work in most cases.
- Fix a bug where classic raids did not correctly calculate the boss HP.
- Add 12.1.0 PTR flavor ('wowt') to valid retail PTR log paths.
- Accept "Wowt.exe" as a process name in addition to "WowT.exe" for PTR clients.
- Tooltips now don't close if clicked.
- Fix issue where the diagnostics dialog could be hidden behind the preview on the scene tab.

## [7.8.2] - 2026-06-17
### Fixed
- Add Rotmire to list of current encounters.

## [7.8.1] - 2026-06-17
### Added
- Add a switch to allow disabling of NTFS checks (at users own risk).

### Fixed
- Fix boss HP tracking for Alleria and Belo'ren to not rely on English unit names.
- Add new Mythic Flex difficulty ID for Rotmire.

## [7.8.0] - 2026-06-11
### Changed
- Upgrade to React 19 and enable the React compiler. In theory this improves UI performance.

### Added
- Added Lindormi's Guidance affix.
- Improve the log button to also offer a "create diagnostics bundle" function.

## [7.7.3] - 2026-06-06
### Fixed
- [Issue 767](https://github.com/aza547/wow-recorder/issues/767) - Detect if WoW is on non-NTFS filesystem during configuration. Other filesystems, in particular exFAT are known not to work correctly with the Node watch API, which is used as the mechanism for reading combat log events.
- [Issue 690](https://github.com/aza547/wow-recorder/issues/690) - Adds Holy priest guardian deaths to video metadata and video progress bar tracking.
- Improve the disk space check error message to accurately reflect the space requirement when accounting for stored videos.
- Add warning when delete selection contains locked videos.
- Fixed a bug where classic arenas were being miscut.

## [7.7.2] - 2026-05-24
### Fixed
- [Issue 799](https://github.com/aza547/wow-recorder/issues/799) - Fix audio sources sometimes not being removed and become duplicated.

## [7.7.1] - 2026-05-19
### Added
- API now provides up to date keystone timers live when computing keystone result, with hardcoded timers as a fallback.
- Add more description to the video encoder field.
- Add a warning when using H265/AV1 without hardware rendering.
- Enable the "followRedirects" flag on the guild websocket.


## [7.7.0] - 2026-05-12
### Added
- Enable H265 encoders for AMD and Nvidia.
- Add video encoder and size in bytes to metadata.

### Fixed
- [Issue 752](https://github.com/aza547/wow-recorder/issues/752) - Fix the timeline marker alignment on fullscreening.
- Update Algeth'ar Academy dungeon timer again.
- Fixed an issue where the OBS logs could scribble over themselves.
- Improve handling of boss HP percentage on wipes, specifically for Belo'ren and Alleria.
- Make the viewpoints column slightly wider.
- Fix a double delete of the pre-muxed MKV in the .temp folder causing annoying errors in the logs.

## [7.6.3] - 2026-04-13
### Fixed
- Fix the bulk download button.

## [7.6.2] - 2026-04-12
### Added
- [Issue 695](https://github.com/aza547/wow-recorder/issues/695) - Warn users when Advanced Combat Logging is disabled in WoW settings.

### Fixed
- Fix a bug introduced in the last release where deleting videos manually didn't actually delete the file.
- Update Algeth'ar Academy dungeon timer.

## [7.6.1] - 2026-04-10
### Changed
- Restyled the tag dialog box to handle multiline descriptions and be scrollable.

### Added
- [Issue 805](https://github.com/aza547/wow-recorder/issues/805) - Automatically generate YouTube compatible timeline for multiview kill videos.

### Fixed
- Fix the viewpoints counter being cut off if the player name is too long.
- Upload rendered kill videos if config specifies clip upload.
- Fix an issue where the default storage path could interacted poorly with OneDrive.
- Add some missing map IDs causing files to be named "Unknown Dungeon". 

## [7.6.0] - 2026-03-14
### Added
- [Issue 777](https://github.com/aza547/wow-recorder/issues/777) - Update M+ timers for Midnight S1.
- Cloud videos can now be directly clipped.
- Adds the kill video creator feature.


## [7.5.2] - 2026-02-26
### Added
- [Issue 797](https://github.com/aza547/wow-recorder/issues/797) - Add the new devourer spec.

### Fixed
- Validate log path shows false by default when it's meant to show true.
- Avoid shipping a duplicate copy of ffmpeg which reduces app size by about 60MB.

## [7.5.1] - 2026-01-21
### Fixed
- Update the parsing of COMBATANT_INFO events which changed in Midnight prepatch.

## [7.5.0] - 2026-01-18
### Added
- A switch to disable strict log path validation.
- Manual recording start/stop buttons on the side menu as an alternative to hotkeys.
- [Issue 788](https://github.com/aza547/wow-recorder/issues/788) - Added the app version to the video metadata and an indicator in the frontend.
- [Issue 754](https://github.com/aza547/wow-recorder/issues/754) - Add a timer for the currently recording activity.

### Fixed
- [Issue 789](https://github.com/aza547/wow-recorder/issues/789) - Fixes a bug where manual recordings could be interrupted by combat log events.
- Fix a regression where the force stop button did nothing.

## [7.4.0] - 2026-01-08
### Added
- [Issue 769](https://github.com/aza547/wow-recorder/issues/769) - Users with delete permissions can now delete chat messages.
- [Issue 783](https://github.com/aza547/wow-recorder/issues/783) - Search for common WoW locations on initial install to auto-configure log paths.
- [Issue 783](https://github.com/aza547/wow-recorder/issues/783) - Default storage folder to a sensible location on first time installation.

### Fixed
- [Issue 733](https://github.com/aza547/wow-recorder/issues/733) - Fix row highlighting when sorted.
- [Issue 731](https://github.com/aza547/wow-recorder/issues/731) - Fix an issue where quickly switching between content types could fail to record.
- [Issue 782](https://github.com/aza547/wow-recorder/issues/782) - Make video buttons more friendly in the presence of cloud/disk storage. 

## [7.3.0] - 2025-12-07
### Added
- [Issue 777](https://github.com/aza547/wow-recorder/issues/777) - Adds Midnight M+, raids and new arena.
- [Issue 769](https://github.com/aza547/wow-recorder/issues/769) - Enables chat for Clips and fixes for Manual categories.

## [7.2.1] - 2025-11-29
### Changed
- [Issue 771](https://github.com/aza547/wow-recorder/issues/771) - Record in MKV as an intermediate format for better error handle characteristics.
- [Issue 775](https://github.com/aza547/wow-recorder/issues/755) - Selected player is now sticky when changing between rows.

### Added
- [PR 768](https://github.com/aza547/wow-recorder/pull/768) - Added config for setting classic PTR. 
- [Issue 776](https://github.com/aza547/wow-recorder/issues/776) - Patreon icon in bottom left.

### Fixed
- Improve frontend render performance on upload/download progress re-renders.
- Fix an issue where the temporary recording folder would only get cleared out on restarts of the app.
- [Issue 775](https://github.com/aza547/wow-recorder/issues/775) - Fixes a bug where phyiscally changing from an Nvidia to an AMD GPU or vice versa could cause the app to crash.

## [7.2.0] - 2025-11-12
### Changed
- Moved the viewpoints selection into an expandable drawer.

### Added
- [PR 764](https://github.com/aza547/wow-recorder/pull/764) - Adds the video chat feature for Pro users.
- Classic PTR "support". The app will accept Classic PTR paths.  As usual, PTR support is best effort.

### Fixed
- Take the latest rust-ps executable.
- Make the debounce timer on inputting cloud login details longer so it's less annoying.
- Fix the style of the scrollbar on the filter selection dropdown.
- [Issue 765](https://github.com/aza547/wow-recorder/issues/765) - Allow number settings fields to be temporarily empty while changing them.

## [7.1.1] - 2025-10-31
### Fixed
- [Issue 760](https://github.com/aza547/wow-recorder/issues/760) - Guard against invalid monitor indexes.
- Add the `-movflags +faststart` ffmpeg flags to the final video cut to improve Cloud load speeds.
- Fix some Korean translations that were accidentally in Chinese.
- [Issue 759](https://github.com/aza547/wow-recorder/issues/759) - Fix issue where sleeping windows could trigger a "failed to force stop" error.

## [7.1.0] - 2025-10-26
### Added
- [Issue 719](https://github.com/aza547/wow-recorder/issues/719) - Add the ability to bulk upload/download videos.

### Fixed
- [Issue 748](https://github.com/aza547/wow-recorder/issues/748) - Fix an issue where the auto-installer would fail to close the application.
- [Issue 728](https://github.com/aza547/wow-recorder/issues/728) - Fix an issue where WCR could fail to load videos from disk if many thousands of videos are present.
- Fix an issue where WCR wouldn't launch for some users with modified PATH environment variables.
- Better adhere to Electron security best practices, videos are now served from disk in a more secure manner via a custom protocol.

## [7.0.3] - 2025-10-11
### Fixed
- Fixes some translations and phrases in the audio settings.
- [Issue 746](https://github.com/aza547/wow-recorder/issues/746) - Rewords the "Reset Game" button to "Auto-Fit Game". 
- [Issue 745](https://github.com/aza547/wow-recorder/issues/745) - Fix PTT/Manual hotkeys being overly permissive.
- [Issue 747](https://github.com/aza547/wow-recorder/issues/747) - Better client logout handling on disabled/deleted guild.

## [7.0.2] - 2025-10-01
### Added
- Log electron GPU info on startup.
- Log error messages from OBS signals if available.

### Fixed
- [Issue 740](https://github.com/aza547/wow-recorder/issues/740) - Fix an issue where HDR displays would show a black screen on both the preview and recording.
- [Issue 743](https://github.com/aza547/wow-recorder/issues/743) - Fix a bug where the encoder could auto-default to an invalid selection if recording resolutions higher than 4000.
- [Issue 744](https://github.com/aza547/wow-recorder/issues/744) - Fix a bug where the game source would not move if the overlay source was snapped.
- Fix a bug where a previous clip could be re-used if OBS hit a recording error.

## [7.0.1] - 2025-09-27

### Fixed
- Fix a bug where opening the audio settings page could crash the app.

## [7.0.0] - 2025-09-27
### Changed
- [Issue 697](https://github.com/aza547/wow-recorder/issues/697) & [PR 702](https://github.com/aza547/wow-recorder/pull/702) - Remove the dependency on OSN, OBS bindings are now provided by [noobs](https://github.com/aza547/noobs).
- Buffer recordings are now entirely in memory, removing a timing window that could cause videos to be wrongly cut also reducing disk wear and hopefully user confusion.
- Rework the audio sources page to be easier to understand.
- The `jim_nvenc` and `jim_nvenc_av1` encoders have been replaced by their modern counterparts. Migration is automatic.
- Pro config is now separated from the base config and won't interrupt recording if it goes wrong (e.g. your guild is deleted).

### Added
- Add the ability to manually record via a hotkey configurable in the settings.
- Add the ability to drag and scale video sources on the scene, as well as various other options.
- Split out cloud config from regular config and add an appropriate status card. Cloud settings can be reconfigured while recording.
- Add the ability to force the video sources to SDR.
- Volume can now be configured on a per-source basis.
- [Issue 632](https://github.com/aza547/wow-recorder/issues/632) - Add AV1 support for AMD: there has been no testing of this, please share your experience in Discord!
- Add support for QSV (H264 and AV1) encoding.
- Add a button to refresh the list of guilds on demand.
- On first time setup, automatically set the default the encoder to a sensible default (i.e. pick a hardware encoder).
- Add a button to set the encoder to a sensible default (same as above, but on demand rather than on first time install).

### Fixed
- [Issue 677](https://github.com/aza547/wow-recorder/issues/677) - Resolve issues with select menus hidden behind scene preview.
- [Issue 640](https://github.com/aza547/wow-recorder/issues/640) - Remove a hack relying on moving the preview off-screen when not on display.
- Fix HOA timer.
- Hide the scene preview while select menus are open, so they do not overlap.
- Automatically handle the changing of an audio device ID, if the device is available with a different ID.
- OBS logs now live in the same folder as the WCR logs so should be more obvious.
- OBS logs now have correct timestamps, rather than starting at 00:00:00.
- 
## [6.15.6] - 2025-08-28
### Fixed
- [Issue 725](https://github.com/aza547/wow-recorder/issues/725) - Remove the faders. This is to address crashes reported by several users. This function will come back using the libobs volume setting in 7.0.0 but setting source volume is for now unsupported. Stability is priority.

## [6.15.5] - 2025-08-25
### Fixed
- Fix Streets of Tazavesh timer again.
- [Issue 720](https://github.com/aza547/wow-recorder/issues/720) - Fix record challenge mode toggle.
- [Issue 716](https://github.com/aza547/wow-recorder/issues/716) - Don't allow "#" in storage path.
- [Issue 703](https://github.com/aza547/wow-recorder/issues/703) - Allow "`" as the PTT key.
- [Issue 639](https://github.com/aza547/wow-recorder/issues/639) - Fix key handling when drawing mode is enabled.

## [6.15.4] - 2025-08-16
### Fixed
- [Issue 717](https://github.com/aza547/wow-recorder/issues/717) - Update to OSN `0.25.47` to fix game capture mode.
- Fixed some key timers.
- Fixed a fader release log.

## [6.15.3] - 2025-08-10
### Added
- [PR 713](https://github.com/aza547/wow-recorder/pull/713) - Add switch to Enable/Disable recording of MoP Classic challenge modes. 

### Fixed
- [Issue 708](https://github.com/aza547/wow-recorder/issues/708) - Fix an issue where force stopping classic arena would give the wrong result and category.
- Update timers for TWW season 3 Mythic+.

## [6.15.1] - 2025-08-01
### Fixed
- Add some missing MOP classic arenas.

## [6.15.0] - 2025-07-31
### Changed
- Track the region as part of the combatant now the combat log includes it.

### Added
- [PR 692](https://github.com/aza547/wow-recorder/pull/692/files) - Adds Configurable Push-To-Talk Release Delay.
- Add MOP challenge modes.

### Fixed
- Make wipes overrun a few seconds longerto avoid missing anything.
- [Issue 668](https://github.com/aza547/wow-recorder/issues/668) - Fixes the zoom in hotkey.
- Make the test raid button work even when "record current raid only" is selected.
- Fix an issue where rescaling would not trigger on changing the canvas size.

## [6.14.2] - 2025-06-29
### Changed
- Don't apply current retail encounter filtering to PTR.
- Update OSN to 0.25.34.

### Added
- [Issue 689](https://github.com/aza547/wow-recorder/issues/689) - Add TWW Season 3 new dungeon.

### Fixed
- Fix a bug where the video source wouldn't rescale correctly after a reconfigure sometimes.

## [6.14.1] - 2025-06-15
### Changed
- [Issue 660](https://github.com/aza547/wow-recorder/issues/660) - Re-enable labels on video progress / volume sliders.

### Fixed
- [Issue 650](https://github.com/aza547/wow-recorder/issues/650) - Fix an issue where outside players could appear in the Mythic+ roster. 
- [Issue 687](https://github.com/aza547/wow-recorder/issues/687) - Fix an issue where the sorting of some columns was broken.
- [Issue 686](https://github.com/aza547/wow-recorder/issues/686) - Fix an issue where some keyboard interactions with the video selection table were broken when sorted.
- [Issue 684](https://github.com/aza547/wow-recorder/issues/684) - Fix an issue where Solo Shuffle videos could be grouped in the UI in error.
- [Issue 585](https://github.com/aza547/wow-recorder/issues/585) - Fix some missing translations.

## [6.14.0] - 2025-06-07
### Changed
- [Issue 519](https://github.com/aza547/wow-recorder/issues/519), [PR 676](https://github.com/aza547/wow-recorder/pull/676) - Use OBS's force stop functionality where we don't need a video file. 
- Some style improvements to the video selection table.

### Added
- [Issue 678](https://github.com/aza547/wow-recorder/issues/678) - Add the ability to record/upload current the current raid tier encounters only.
- Added an indicator to show how many videos are queued for upload download in addition to those currently in progress.

### Fixed
- [Issue 594](https://github.com/aza547/wow-recorder/issues/594) - Move the tag button to a more sensible place.

## [6.13.3] - 2025-06-01
### Added
- Add a "hide empty categories" option.
- [Issue 673](https://github.com/aza547/wow-recorder/issues/673) - Improve the delete dialog to allow individual videos to be deleted.
- Add the ability to disable hardware acceleration in the app.

### Fixed
- Stop re-encoding the audio on cutting video.
- [Issue 659](https://github.com/aza547/wow-recorder/issues/650) - Fix a bug where M+ without a boss pull would not record.
- [Issue 671](https://github.com/aza547/wow-recorder/issues/671) - Fix a benign error popping up on installing visual C++ libs.
- [Issue 672](https://github.com/aza547/wow-recorder/issues/672) - Fix a JavaScript error that could appear on quitting.

## [6.13.2] - 2025-05-22

### Added
- Add audio source bars to the audio configuration panel.

### Fixed
- [Issue 663](https://github.com/aza547/wow-recorder/issues/663) - Fix a bug with ghost audio devices not being deselectable.
- Rescale video to fit scene on source callback from OBS rather than a timer.
- Fix a bug where the process audio slider did not apply correctly.

## [6.13.1] - 2025-05-16
### Changed
- Change the polling mechanism to be websocket based, client refreshes are quicker and more efficient on the server side.
- Add a small amount of overrun to raid wipes to alleviate any rounding of the duration cutting into the pull.


## [6.13.0] - 2025-05-11
### Added
- [Issue 610](https://github.com/aza547/wow-recorder/issues/610) - Adds audio source configuration on a per-app basis.

### Fixed
- Fix an issue where 0% wipes were shown as 100% wipes.
- Fix an issue where Gallywix would show as 0% wipe on Mythic if wiping before the shield is broken.

## [6.12.2] - 2025-05-08
### Changed
- [Issue 654](https://github.com/aza547/wow-recorder/issues/654) - Make the colors for the boss %age HP more natural.

### Fixed
- [Issue 651](https://github.com/aza547/wow-recorder/issues/651) - Fixed an issue where deleting wouldn't update the GUI.

## [6.12.1] - 2025-04-28
### Fixed
- Fix an issue where double clicking the storage filter would set undefined.
- [Issue 469](https://github.com/aza547/wow-recorder/issues/649) - Fix an issue where the storage filter could reset to the "no videos" page.
- Fix an issue where video would randomly resize after changing tab.

## [6.12.0] - 2025-04-27
### Added
- [Issue 616](https://github.com/aza547/wow-recorder/issues/616) - Add an upload toggle for Retail and Classic recordings.
- Add a Storage filter toggle, remove the search tags for cloud/disk and the override switch for bypassing cloud videos.

### Fixed
- [Issue 642](https://github.com/aza547/wow-recorder/issues/642) - Check daily for updates not just on startup.
- Fixed an issue where 0% wipes would not show the %.
- Fix an issue where the Log path validation would accept a folder of the same level (e.g Interface).
- [Issue 646](https://github.com/aza547/wow-recorder/issues/646) - Fix an issue with the table page resetting on interacting with the videos.
- Fix an issue where arrow keys would not have consistent behaviour when video progress or volume slider was focused.
- [Issue 643](https://github.com/aza547/wow-recorder/issues/643) - Add missing unlocked filter and fix some icons.
- [Issue 602](https://github.com/aza547/wow-recorder/issues/602) - Reset the video player size on a resize if it's bigger than the window height.

## [6.11.1] - 2025-04-21
### Fixed
- Fix an issue where the scene preview would be misplaced when using Windows scaling.

## [6.11.0] - 2025-04-20
### Changed
- Shortlinks are now permanent, so reflect that in the UI.

### Added
- Add a drawing mode to allow annotation of the video player with Excalidraw.
- [Issue 621](https://github.com/aza547/wow-recorder/issues/621) - Add a delete permission tier and update client to respect it.

### Fixed
- The date range filter now translates correctly.
- Allow key events to propogate while video progress slider is focused.
- [Issue 628](https://github.com/aza547/wow-recorder/issues/628) - Fixes a bug where downloading a video wasn't possible if cloud upload was disabled in the config.
- [Issue 609](https://github.com/aza547/wow-recorder/issues/609) - Fixes a bug where numeric fields in settings would accept text and display NaN.
- [Issue 622](https://github.com/aza547/wow-recorder/issues/622) - Fix a bug where it was not possible to deselect the default audio devices.
- [Issue 625](https://github.com/aza547/wow-recorder/issues/625) - Fix a bug where audio devices would get deselected if they were unrecognized.
- [Issue 638](https://github.com/aza547/wow-recorder/issues/638) - Fix a bug where zooming (CTRL SHIFT + / CTRL -) would mess with the scene preview.

## [6.10.0] - 2025-04-12
### Changed
- Restyle the video table, removing the expandable rows in preference for a more minimal design.
- Delete, tag, and protect/star/lock buttons now apply to the row and not the viewpoint.
- Add the name "Warcraft Recorder" and app icon to the title bar.
- Upgrade obs-studio-node to 0.25.17 (and OBS to 30.2.4). 

### Added
- Added all combatants back to search filter.
- Show boss percentages on wipes.
- Catch render errors and display a refresh button for the user to recover.
- Add a date filter, and range picker.

### Fixed
- Bump packages, including electron, to pick up latest tzdata.
- [Issue 624](https://github.com/aza547/wow-recorder/issues/624) - Fixes an issue where manually deleting log files could cause recording to stop.
- [Issue 606](https://github.com/aza547/wow-recorder/issues/606) - Fixes an issue where bulk delete could cause the app to go blank.
- Add the cage of carnage arena.

## [6.9.3] - 2025-03-24
### Fixed
- Fix an issue introduced in 6.8.0 and then again in 6.9.2 where audio could be desynced on video seeking.
- Fix an issue where bulk deletes could fail due to exceeding the database rate limit.
- Fix an issue where AV1 encoded long videos (Mythic+) could fail to cut due to ffprobe outputting >1MB of stdout.

## [6.9.2] - 2025-03-21
### Fixed
- Fix an issue where clipping videos could fail when clipping from the start of a video.
- Fix an issue where MP4 files were technically not valid (despite still playing), preventing raw video embeds in Discord and flikering playback in VLC.
- Reduce the time to cut videos by reverting to copying the audio stream, and adding more frequent keyframes.
- [Issue 661](https://github.com/aza547/wow-recorder/issues/611) - Updates for some M+ timers that changed. 

## [6.9.1] - 2025-03-16
### Fixed
- [Issue 605](https://github.com/aza547/wow-recorder/issues/605) - Fix an issue where CTRL + Shift modifiers weren't being releases properly sometimes.
- Fix some more M+ timers.

## [6.9.0] - 2025-03-16
### Changed
- Collapse the search bar dropdown on picking something.

### Added
- [Issue 380](https://github.com/aza547/wow-recorder/issues/380) - Add support for the Nvidia and AMD AV1 encoders.
 
### Fixed
- [Issue 608](https://github.com/aza547/wow-recorder/issues/608) - Fix some M+ timers.

## [6.8.2] - 2025-03-07
### Changed
- Clipping mode now assumes a more sensible clip size. 
- Clipping mode labels now don't overlap so poorly.
- Show a more appropriate cloud icon if there isn't a cloud video to view.
- Stop CI builds (but still run the tests), code signing means the build needs to be local to the token.

### Added
- Add the 5760x1080 resolution.
- Fix a bunch of S2 Mythic+ dungeon timers.
- EV code signing!

### Fixed
- [Issue 588](https://github.com/aza547/wow-recorder/issues/588) - Fixes an issue where the client was prone to locking accounts on password change.

## [6.8.1] - 2025-02-23
### Added
- App updates are now automatic, but will still prompt the user before installing.

### Fixed
- Fix an issue introduced in 6.8.0 where audio could be desynced on video seeking.
- Do better validation of the retail PTR log path.
- Fix a bug where PTR recordings were cut short.

## [6.8.0] - 2025-02-21
### Added
- [Issue 593](https://github.com/aza547/wow-recorder/issues/593) - Allow use of arrow keys, enter, backspace to control search tags.
- Add the Wintergrasp zone ID.
- Add the ability to use ctrl / shift modifiers to select videos in the video table.
- [PR 597](https://github.com/aza547/wow-recorder/pull/597) - Add the ability to do multipov playback.
- [PR 598](https://github.com/aza547/wow-recorder/pull/598) - Resolve an issue where the start time of videos could vary by a few seconds due to keyframe snapping.


## [6.7.0] - 2025-02-02
### Changed
- Performance and style improvements for the video player.

### Added
- [Issue 590](https://github.com/aza547/wow-recorder/issues/590) - Add support for TWW S2 Mythic+ dungeons.
- [Issue 591](https://github.com/aza547/wow-recorder/issues/591) - Add a "clips upload" toggle in the settings.
- [Issue 583](https://github.com/aza547/wow-recorder/issues/583) - Add a PTR recording settings, supported on a best-effort basis.

### Fixed
- [Issue 586](https://github.com/aza547/wow-recorder/issues/586) - Fix a bug where we would spam logs with rescaling information.
- Fix a longstanding issue where the status tooltip could overlap the recording preview.
- Allow the default audio device to be selected, and default to it.
- Fix a bug with Game and Window capture modes not working for Beta or PTR clients. 

## [6.6.0] - 2025-01-27
### Changed
- Revamp the search bar to provide a nicer experience.

### Added
- Add the ability to skip individual frames with the "." or the "," hot keys.
- Add some extra details to the video selection table showing if rows contain videos that are starred or tagged.

### Fixed
- [Issue 587](https://github.com/aza547/wow-recorder/issues/587) - Fixes issues with the video player covering title bar.

## [6.5.1] - 2025-01-05
### Fixed
- Fix some missing translations.
- Fix a bug with Window capture mode not correctly setting up the scene.
- [Issue 579](https://github.com/aza547/wow-recorder/issues/579) - Fix a bug where clipped videos were counting towards pull count.

## [6.5.0] - 2025-01-03
### Changed
- Use new API endpoint.
- Replace the guild text field with a dropdown. 

### Added
- Simplified Chinese language support.

### Fixed
- Tidy up some borders in the video table.
- Let video category counters go higher than 999.
- [Issue 571](https://github.com/aza547/wow-recorder/issues/571) - Fix non-english client game/window capture detection.

## [6.4.1] - 2024-12-20
### Added
- German language support.

### Fixed
- Fix a bug where you couldn't configure a custom chat overlay.
- Add pagnation to video lists to avoid performance problems with a large number of videos.

## [6.4.0] - 2024-12-19
### Changed
- [Issue 559](https://github.com/aza547/wow-recorder/issues/559) - Don't group clips in the UI, it's confusing. 
- Fix an issue where Challenger's Peril was being accounted for twice.

### Added
- [Issue 566](https://github.com/aza547/wow-recorder/issues/566) - Add localisation support.
- [Issue 566](https://github.com/aza547/wow-recorder/issues/566) - Add Korean translations.

### Fixed
- [Issue 572](https://github.com/aza547/wow-recorder/issues/572) - Fix upload bug.
- Stop upload/download trackers flickering on 0%. 

## [6.3.0] - 2024-12-12
### Changed
- Improve responsiveness of viewpoint switching, and retain playing state.
- Update Electron from version 24.4.0 to 33.2.0, and other related packages.

### Added
- Add difficulty IDs for Classic Era Phase 6 raids.

## [6.2.1] - 2024-12-08
### Fixed
- Fix a bug where Classic Era was not recording.
- Fix a bug where the status card would not update after a game mode config change.
- Fix a bug where Challenger's Peril wasn't being accounted for in M+ dungeon timers.
- Fix a bug where bulk deleting videos wouldn't delete disk based videos.
- Fix a bug where bulk deleting videos when not a Pro user would crash the app.

## [6.2.0] - 2024-12-06

### Added
- [Issue 488](https://github.com/aza547/wow-recorder/issues/488) - Added a bulk delete option.

### Fixed
- [Issue 558](https://github.com/aza547/wow-recorder/issues/558) - Fix a bug where it was possible to set your storage path and buffer path to the same thing.
- [Issue 558](https://github.com/aza547/wow-recorder/issues/558) - Fix a bug where we would rescale the scene too often under some conditions.

## [6.1.0] - 2024-11-30
### Added
- Redesign the video selection panel to be more performant and useful.
- [Issue 538](https://github.com/aza547/wow-recorder/issues/538) - Pro users can now use a gif as their custom chat overlay.

### Fixed
- Fix an issue where the upload/download icons would flicker.
- Relax pull grouping timer as apparently Windows does a bad job of automatically keeping you in sync with an NTP server. 
- [Issue 550](https://github.com/aza547/wow-recorder/issues/550) - Add the 90s Challenger's Peril correction to M+ chest calculation.
- Fix a bug where deleted videos were sometimes not correctly deleted.
- Fix an issue where the CMAA 2 setting in WoW could cause blurry video. 

## [6.0.4] - 2024-10-27
### Fixed
- [Issue 544](https://github.com/aza547/wow-recorder/issues/544) - Fix the "cannot be closed on upgrade" bug.
- Fix some M+ timers in TWW S1.
- Add raid IDs for MC / BWL / ZG / Onyxia Era raids.

## [6.0.3] - 2024-10-12
### Changed
- Relax the timer we expect OBS to stop in from 30s to 60s. 

### Added
- Add cloud / disk as search filters.
- [Issue 537](https://github.com/aza547/wow-recorder/issues/537) - Space bar can now be used to start/stop the video player.
- [Issue 522](https://github.com/aza547/wow-recorder/issues/522) - Adds chinese client support for Window and Game capture modes.

### Fixed
- [Issue 542](https://github.com/aza547/wow-recorder/issues/542) - Fix a bug with the Devour M+ affix not displaying an image.
- [Issue 539](https://github.com/aza547/wow-recorder/issues/539) - Fix a bug where Mythic+ result search terms were misrepresented by the search bar.
- [Issue 540](https://github.com/aza547/wow-recorder/issues/540) - Clips are now timestamped at the point of clipping and sorted accordingly, rather than inheriting from their parent video.
- [Issue 543](https://github.com/aza547/wow-recorder/issues/543) - Fix a bug where the raid encounter pull counter could be wrong.
- [Issue 457](https://github.com/aza547/wow-recorder/issues/457) - Stop keyboard media keys playing/pausing the video when the app is minimized.
- [Issue 533](https://github.com/aza547/wow-recorder/issues/533) - Fix a bug where Challenger's Peril wasn't included in the keystone uprade level calculation.
- [Issue 535](https://github.com/aza547/wow-recorder/issues/535) - Fix a bug where using multiple audio devices could cause audio to sound terrible.
- Fix an issue where the scene could end up wrongly scaled after multiple settings changes.
- A bug with the 3440x1200 resolution.

## [6.0.2] - 2024-09-21
### Added
- [Issue 526](https://github.com/aza547/wow-recorder/issues/526) - Added the 3360x1440 resolution option.

### Fixed
- [Issue 518](https://github.com/aza547/wow-recorder/issues/518) - Minor UI issues.
- [Issue 529](https://github.com/aza547/wow-recorder/issues/529) - Raid upload difficulty threshold is no longer ignored.
- [Issue 531](https://github.com/aza547/wow-recorder/issues/531) - Selecting a monitor and unplugging it would break the app.
- Improve OBS signal handling to be more robust to timeouts.
- Update TWW season 1 M+ timers.

## [6.0.1] - 2024-09-02
### Fixed
- [Issue 521](https://github.com/aza547/wow-recorder/issues/521) - Missing support for the new Deephaul Ravine battleground.

## [6.0.0] - 2024-08-27
### Changed
- [PR 517](https://github.com/aza547/wow-recorder/pull/517) - Major rework of the UI, big thanks to Stephix for contributing this.
- Upgrade OBS to 29 (and OSN to 0.24.43).
### Fixed
- [Issue 512](https://github.com/aza547/wow-recorder/issues/512) - Fix a bug where the manager would repeatedly retry configuration if the user got the password wrong.
- Fixed an issue where you could not download a video if the cloud upload setting was disabled.
- Fix a bug where downloading the same video twice in a row would fail.
- Improve simultaenous death handling when applying video timeline marks.

## [5.7.2] - 2024-08-04
### Fixed
- The cloud account name field is now labelled user / email.
- [Issue 510](https://github.com/aza547/wow-recorder/issues/510) - Refocus the main window if the users tries to launch the app again.

## [5.7.1] - 2024-08-04
### Fixed
- [Issue 504](https://github.com/aza547/wow-recorder/issues/504) - Reattempt to configure on network failures.
- Another attempt to fix an issue where the rust-ps binary was getting flagged by anti-virus.

## [5.7.0] - 2024-08-03
### Changed
- [Issue 508](https://github.com/aza547/wow-recorder/issues/508) - Shareable links now last up to 30 days.

### Added
- Adds TWW season 1 Mythic+ dungeon support.

### Fixed
- Handle TWW log timestamps which now include the year.
- Attempt to fix an issue where the rust-ps binary was getting flagged by anti-virus.

## [5.6.2] - 2024-07-27
### Fixed
- Fix a regression where PTR and Beta didn't work in 5.6.1.
- [Issue 506](https://github.com/aza547/wow-recorder/issues/506) - Improve disk delete behaviour.
- Fix a bug where window capture did not work on TWW pre-patch as Blizzard changed the window name.
- Stop writing the cloud password to logs. 

## [5.6.1] - 2024-07-08
### Changed
- Make delete and delete all points of view into separate buttons for ease of use.

### Fixed
- Fix a major memory leak when using the AMD hardware encoder.
- Fix a slow memory leak caused by the process polling mechanism. 
- Fix a bug where the upload rate limit field would show when not relevant.
- Fix a bug where we would sometimes fail to cut a video as the clean-up ran mid-cutting.

## [5.6.0] - 2024-06-15
### Added
- [Issue 485](https://github.com/aza547/wow-recorder/issues/485) - Added upload rate limit setting.

### Fixed
- Make the chat overlay scale slider step size smaller.
- Fix the scrollbar width on the scene editor. 

## [5.5.0] - 2024-06-12
### Added
- [Issue 403](https://github.com/aza547/wow-recorder/issues/403) - Allow Pro users to use a custom chat overlay. 
- Access control to allow users to read but not write. Accompanies website changes.

### Fixed
- Fix a bug where TWW beta wouldn't be accepted as a retail log path.
- [Issue 227](https://github.com/aza547/wow-recorder/issues/227) - Fix a bug in classic where arena games sometimes ended too early.

## [5.4.2] - 2024-06-03
### Changed
- Make shareable links readable, and website player enhancements.
### Fixed
- Fix a bug with the disk size monitor not cleaning up correctly.

## [5.4.1] - 2024-05-23
### Changed
- [Issue 502](https://github.com/aza547/wow-recorder/issues/502) - Bring back combatant search filters.

### Fixed
- More M+ timer fixes.
- Better detection of mage specs in classic.
- Ignore the desktop.ini file when running folder checks.

## [5.4.0] - 2024-05-11
### Fixed
- Fix a bug where we would re-use the same stream on a failed upload, instead of a new one.
- Fix a bug where deleting a cloud video would not trigger other clients to update.
- Make the cloud settings more responsive withb a debounce timer.
- [Issue 500](https://github.com/aza547/wow-recorder/issues/500) - Fix some M+ timers.
- [Issue 400](https://github.com/aza547/wow-recorder/issues/400) - Prevent setting a pre-existing storage or buffer path with videos in it to avoid accidental deletions.
- [Issue 499](https://github.com/aza547/wow-recorder/issues/499) - Add a button and hotkey to delete all points of view for an activity.

## [5.3.1] - 2024-05-08
### Fixed
- Improve retry handling in-case of cloud upload failure.
- Fix a bug where two copies of WR were showing in Windows.
- Allow classic beta to be accepted as a valid log path.

## [5.3.0] - 2024-05-05
### Added
- [Issue 498](https://github.com/aza547/wow-recorder/issues/498) - Allows more detailed configuration of what videos to upload.
- Use new API auth endpoint to validate we're authenticated with the cloud.
- Client-side work to match API improvements for scalability.
- Fix a server side bug where long-running uploads would fail after an hour.

### Fixed
- [Issue 497](https://github.com/aza547/wow-recorder/issues/497) - Fix a bug where the upload/download buttons would show up when config wasn't valid, and when the upload button could sometimes cause errors.

## [5.2.5] - 2024-05-02
### Fixed
- [Issue 494](https://github.com/aza547/wow-recorder/issues/494) - Fix a bug where some old videos don't upload correctly due to level/keystoneLevel confusion.
- [Issue 495](https://github.com/aza547/wow-recorder/issues/495) - Fix a bug where old videos didn't show the start time correctly.

## [5.2.4] - 2024-04-28
### Fixed
- [Issue 483](https://github.com/aza547/wow-recorder/issues/483) - Fix a bug where pull count for raid bosses reset over midnight.
- [Issue 490](https://github.com/aza547/wow-recorder/issues/490) - Fix a bug where durations over an hour would wrap.
- [Issue 489](https://github.com/aza547/wow-recorder/issues/489) - Fix a bug where videos larger than 5GB failed to upload.

## [5.2.3] - 2024-04-21
### Fixed
- Fix a bug showing M+ level with old metadata versions.

## [5.2.2] - 2024-04-21
### Changed
- Video button styling.

### Fixed
- Fix a status icon bug.

## [5.2.1] - 2024-04-21
### Fixed
- Various search bar fixes.
- Remove app updater code, it doesn't work without a certificate.

## [5.2.0] - 2024-04-20
### Changed
- Cloud size monitor now runs server side.

### Added
- Add a reconfiguring status and animation to the status icon.

### Fixed
- Max cloud storage size is now variable.
- Fix a bug where the wrong video would show on startup/category change with multipov.

## [5.1.3] - 2024-04-17
### Fixed
- Fix a deplete timer in DOTI.
- Fix a bug where we could try dereference an undefined video.
- Fix a bug where search text was retained when changing categories.

## [5.1.2] - 2024-04-16
### Fixed
- A bug where the show more button would show in error.
- A bug where the cloud size monitor would delete protected videos.

## [5.1.1] - 2024-04-14
### Fixed
- Fix a bug where hitting play/pause was slightly slow to respond.

## [5.1.0] - 2024-04-14
### Fixed
- Bring back auto-updater.

## [5.0.1] - 2024-04-14
### Fixed
- Fix the cloud size monitor so it deletes from the database.
- Fix to download button not working.

## [5.0.0] - 2024-04-13
### Changed
- Use D1 for storing cloud video state, instead of JSON files in R2.

### Fixed
- Fix to include new SOD difficulty for Sunken Temple.

## [4.1.4] - 2024-04-12
### Fixed
- Fix pull counter for cloud videos.

## [4.1.3] - 2024-04-07
### Fixed
- Improve the responsiveness of setting reconfigures by only validating what has changed.
- Make the video player resizing more responsive.
- Remove deaths from unique hashing as it seems they can vary.
- Cloud size monitor running in wrong direction & test for this.
- Significant frontend performance improvements.

## [4.1.2] - 2024-04-04
### Fixed
- Cloud size monitor running in wrong direction & add a test for this.

## [4.1.1] - 2024-04-02
### Fixed
- Fix size monitor to not stop at 1000 keys.
- Reset number of videos displayed on category change.
- Fix a leaky event listener on the video button download function.
- Improve some cloud logging.
- Reset the videos shown on changing category.

## [4.1.0] - 2024-04-01
### Changed
- Let badges go higher than 99. 

### Added
- Classic era raid support.


## [4.0.9] - 2024-04-01
### Changed
- Change the test icon to be more intiuative. 
- Order video POVs alphabetically. 
- Fix a bug where we would forget the player size.


## [4.0.8] - 2024-03-31
### Fixed
- POV styling improvements.
- Cloud access bug with hardcoded bucket name.
- Make settings scrollbar wider.
- More cloud access logging.

## [4.0.7] - 2024-03-30
### Changed
- Make the POV selection group cloud and disk videos.

## [4.0.6] - 2024-03-30
### Fixed
- Fix ripple effect on video buttons when selecting sub-buttons.
- Fix button ripple effect radius.

## [4.0.5] - 2024-03-30
### Fixed
- Fix the UI button around the download spinner. 
- Fix some margins around the video buttons.

## [4.0.4] - 2024-03-30
### Changed
- Add some borders to UI buttons.

### Fixed
- Fix a bug where special characters in character names could break some functionality.

## [4.0.3] - 2024-03-30
### Fixed
- Fix a bug where frontend resource URLs could expire and fail to load.
- Improve logging for cloud function.
- Fix video marker buttons not reacting correctly.

## [4.0.2] - 2024-03-29
### Fixed
- Fix a bug where deleteing a POV could cause a blank screen.

## [4.0.1] - 2024-03-29
### Fixed
- Fix a bug where uploads would buffer the entire file into memory.
- Fix a bug where the progress bars maths was wonky.

## [4.0.0] - 2024-03-29
### Changed
- Change the CQP values for recording, they were too high resulting in large video files.

### Added
- Add cloud storage support.

## [3.25.3] - 2024-03-05
### Fixed
- Fix a bug where we would fail to detect wow running due to fastlist missing dependencies.

## [3.25.2] - 2024-03-04
### Fixed
- [Issue 482](https://github.com/aza547/wow-recorder/issues/482) - Fix a bug where leaving a Mythic+ and re-entering would cut it wrongly.
- [Issue 317](https://github.com/aza547/wow-recorder/issues/317) - Remove dependency on tasklist.
- Bring back the avoid_negative_ts make_zero to the cut command.
- Make the selected video more obvious.

## [3.25.1] - 2024-02-26
### Fixed
- [Issue 226](https://github.com/aza547/wow-recorder/issues/226) - Fix a bug where classic arena could be tagged with the wrong category.
- [Issue 252](https://github.com/aza547/wow-recorder/issues/252) - Fix a bug where hunter's feign death would end a classic arena game early.
- [Issue 481](https://github.com/aza547/wow-recorder/issues/481) - Improve classic arena spec detection.
- Cut videos more accurately by dropping the no-negative-ts flag from the cut call to ffmpeg.
- Show durations in the UI including overrun.
- Fix the color of unidentified specs in the UI.

## [3.25.0] - 2024-02-13
### Changed
- Remove combatant specs and classes from filter queries, class and spec querys now only apply to the player.
- Restyle the video delete prompt as a dialog option.
### Added
- [Issue 421](https://github.com/aza547/wow-recorder/issues/421) - Tagging feature.
### Fixed
- [Issue 388](https://github.com/aza547/wow-recorder/issues/388) - Pause video playback on minimize to system tray.
- Prevent spellchecking on the search bar text field giving annoying squiggles.
- [Issue 434](https://github.com/aza547/wow-recorder/issues/434) - Fix abandoned/deplete marking on Mythic+ dungeons.

## [3.24.0] - 2024-02-10
### Changed
- [Issue 474](https://github.com/aza547/wow-recorder/issues/474) - Use CQP/CRF encoder modes rather than VBR.
- Removed support for ffmpeg_nvenc encoder, as jim_nvenc is always preferable.
### Added
- [Issue 475](https://github.com/aza547/wow-recorder/issues/475) - Make overrun times for raid and dungeons configurable.
### Fixed
- [Issue 478](https://github.com/aza547/wow-recorder/issues/478) - Fix an issue with config validation sometimes failing when it shouldn't.

## [3.23.2] - 2024-02-03
### Fixed
- [Issue 462](https://github.com/aza547/wow-recorder/issues/462) - Fix a bug where you could not delete the selected video.
- Fix a bug where we were using the day of the week instead of day of the month in clipped file names.

## [3.23.1] - 2024-01-27
### Changed
- Improvements to the python integration test infrastructure.
- Improvements to video player controls aesthetics and overlapping of sliders in clipping mode.

### Added
- [Issue 470](https://github.com/aza547/wow-recorder/issues/470) - Add the 5120x2160 resolution.

### Fixed
- [Issue 311](https://github.com/aza547/wow-recorder/issues/311) - Ensure there is enough disk space on application of storage config.
- [Issue 477](https://github.com/aza547/wow-recorder/issues/477) - Prevent mic showing as listening when WoW is closed.
- [Issue 476](https://github.com/aza547/wow-recorder/issues/476) - Fix some buttons getting shunted off the screen on small monitors.
- Fix a bug where month numbers in clipped file names were off by one. 

## [3.23.0] - 2023-12-30
### Added
- [Issue 463](https://github.com/aza547/wow-recorder/issues/463) - Video clipping feature, includes a rework to the video player controls and timeline markers.

### Fixed
- [Issue 459](https://github.com/aza547/wow-recorder/issues/459) - Fix a bug where we didn't respect the content type settings.

## [3.22.1] - 2023-12-17
### Added
- Add the ability to drag to resize the video player without going fullscreen. 

### Fixed
- Fix some issues with the status icon occasionally showing the wrong status.

## [3.22.0] - 2023-12-10
### Added
- Add badges to the video buttons to show how many videos in each category.
- [Issue 115](https://github.com/aza547/wow-recorder/issues/115) - Add option to suppress background microphone noise.
- [Issue 448](https://github.com/aza547/wow-recorder/issues/448) - Allow naked modifier key use as the push to talk hotkey.

### Changed
- Improve responsiveness on startup.

### Fixed
- [Issue 458](https://github.com/aza547/wow-recorder/issues/458) - Fixed a bug where videos could be cut way shorter than intended.

## [3.21.0] - 2023-12-04
### Changed
- Make the video button more concise.
- Don't include "Unknown Raid" in the video file name.

### Fixed
- [Issue 455](https://github.com/aza547/wow-recorder/issues/455) - Fix the first write of the combat log being ignored.
- [Issue 453](https://github.com/aza547/wow-recorder/issues/453) - Fix erroneously holding an audio device on app starting.
- [Issue 454](https://github.com/aza547/wow-recorder/issues/454) - Improve error handling around OBS including automatic recovery from OBS misbehaviour.
- [Issue 456](https://github.com/aza547/wow-recorder/issues/456) - Fix issue with search bar remembering query but not text.

## [3.20.2] - 2023-11-17
### Fixed
- Add missing endboss in Waycrest to avoid "undefined" showing on the video timeline.
- Make text for dungeon names a bit smaller as new dungeons have long names.

## [3.20.1] - 2023-11-14
### Fixed
- Fix some bugs with Dragonflight season 3 Mythic+ dungeons.

## [3.20.0] - 2023-11-14
### Added
- [Issue 451](https://github.com/aza547/wow-recorder/issues/451) - Add Dragonflight season 3 Mythic+ dungeons.

## [3.19.4] - 2023-11-07
### Fixed
- Fix a bug where deleting a video when the first video in a category is selected breaks things.

## [3.19.3] - 2023-11-07
### Fixed
- Fix a bug where deleting a video when the last video in a category is selected breaks things.
- [Issue 447](https://github.com/aza547/wow-recorder/issues/447) - Fix a bug where could end up in an error state after sleeping Windows/closing WoW.
- [Issue 401](https://github.com/aza547/wow-recorder/issues/401) - Fix a bug where the selected video delete button shows but doesn't work.
- Pre-emptively increase the buffer time to 15 mins in anticipation of combat log changes.

## [3.19.2] - 2023-10-23
### Fixed
- Improve rejected promise handling by removing blanket rejected promise handling.
- Revert some color format changes breaking compatiblity with some platforms/players.

## [3.19.1] - 2023-10-21
### Added
- Add a CTRL override to the delete video confirmation prompt.
- Add retail / classic queries to the search bar.

### Changed
- Improve the look of some settings while a recording is active.

### Fixed
- [Issue 446](https://github.com/aza547/wow-recorder/issues/446) - Fix to darkness in AMD encodings, and improvements for other encoders.
- [Issue 443](https://github.com/aza547/wow-recorder/issues/443) - Back out initial fix and handle F5 refresh properly.
- Fixed an issue with some encounters not working as search bar queries.
- Hide the "Unknown Raid" text to make app maintenance easier.
- Fixed issue where we tried to delete some non-existent files noisy ENOENT errors in logs.
- Improve the search bar behaviour for existing queries when new videos are recorded.

## [3.19.0] - 2023-10-03
### Added
- Add the 3840 x 1200 resolution.
- [Issue 125](https://github.com/aza547/wow-recorder/issues/125) - Push to talk for microphone recording.
- Window capture support.

### Fixed
- [Issue 443](https://github.com/aza547/wow-recorder/issues/443) - Fix to Ctrl + R breaking the app.
- Fix PTR log path validation.

## [3.18.1] - 2023-09-03
### Fixed
- [Issue 440](https://github.com/aza547/wow-recorder/issues/440) - Fix a bug preventing settings being configured for the first time.

## [3.18.0] - 2023-09-03
### Added
- [Issue 425](https://github.com/aza547/wow-recorder/issues/425) - Add death counter to the video button for raids and mythic+.

### Fixed
- [Issue 435](https://github.com/aza547/wow-recorder/issues/435) - Only allow the software encoder for resolutions over 4000 pixels.
- [Issue 437](https://github.com/aza547/wow-recorder/issues/437) - Replace some sync logic with async logic.

## [3.17.0] - 2023-08-05
### Added
- [Issue 415](https://github.com/aza547/wow-recorder/issues/415) - Add buttons for easily toggling video markers, and other video marker improvements.

### Fixed
- Fix a bug where the coloring of the video tracker bar was slightly wrong.
- Fix a bug where the app didn't remember the last selected category on starting up.

## [3.16.1] - 2023-07-28
### Fixed
- Fix a bug where if no matches found with a filter query then the app would forever show the no videos message.

## [3.16.0] - 2023-07-23
### Changed
- Revamp the UI to be more intuative.

## [3.15.2] - 2023-07-16
### Fixed
- [Issue 310](https://github.com/aza547/wow-recorder/issues/310) - React to Windows sleep events better to avoid problems on Windows waking up.
### Changed
- Start building and packaging with the latest version of NodeJS (20.4.0).

## [3.15.1] - 2023-07-12
### Added
- Add the augmentation spec for evokers.

## [3.15.0] - 2023-07-08
### Added
- [Issue 407](https://github.com/aza547/wow-recorder/issues/407) - Record unrecognised encounters. This will enable WR to record legacy, beta and ptr raid bosses.
- [Issue 428](https://github.com/aza547/wow-recorder/issues/428) - Add a daily pull counter to raid video buttons.

### Changed
- Improve home page aesthetics.
- [Issue 427](https://github.com/aza547/wow-recorder/issues/427) - Include the player name in the video file name.

### Fixed
- Fix category selection chip which would do nothing when used on the settings/scene editor pages.
- Default max storage to zero (unlimited) instead of 200GB.

## [3.14.2] - 2023-06-24
### Added
- Add encounters for Trial of the Crusader classic. 

## [3.14.1] - 2023-06-21
### Fixed
- Revert the version of OBS studio node to 0.23.71 as the upgrade cause a bug preventing the chat overlay from showing.

## [3.14.0] - 2023-06-20
### Added
- [Issue 423](https://github.com/aza547/wow-recorder/issues/423) - Add affixes and some other UI improvements.
- [Issue 353](https://github.com/aza547/wow-recorder/issues/353) - Add overrun icon to the status indicator.

### Changed
- Bump the version of OBS studio node to 0.23.82.

## [3.13.1] - 2023-06-04
### Changed
- [Issue 416](https://github.com/aza547/wow-recorder/issues/416) - Automatically scale to canvas size.
- [Issue 420](https://github.com/aza547/wow-recorder/issues/420) - Convert to using thumbnails instead of fixed images.

### Fixed
- [Issue 417](https://github.com/aza547/wow-recorder/issues/417) - Fix a bug where sometimes recordings were missed.
- Split out the chat overlay settings from the game settings so it's more responsive.
- [Issue 418](https://github.com/aza547/wow-recorder/issues/418) - Improve the test button UX.
- [Issue 419](https://github.com/aza547/wow-recorder/issues/419) - Fix some misnamed boss encounters.

## [3.13.0] - 2023-05-21
### Added
- [Issue 216](https://github.com/aza547/wow-recorder/issues/216) - Add volume controls for audio sources.

### Changed
- [Issue 404](https://github.com/aza547/wow-recorder/issues/404) - Revamp settings so they can be configured live.
- [Issue 406](https://github.com/aza547/wow-recorder/issues/406) - Show death markers in all content types.

### Fixed
- [Issue 387](https://github.com/aza547/wow-recorder/issues/387) - Fix to Mythic+ video markers UX.
- [Issue 395](https://github.com/aza547/wow-recorder/issues/395) - Fix Dragonflight S2 dungeon timings for +2 and +3 chests.
- [Issue 405](https://github.com/aza547/wow-recorder/issues/405) - Guard against setting retail and classic log path to the same value.
- [Issue 410](https://github.com/aza547/wow-recorder/issues/410) - Fix preview dissapearing if recording while player is fullscreen.
- [Issue 393](https://github.com/aza547/wow-recorder/issues/393) - Improve some clipping issues with the preview. 

## [3.12.0] - 2023-05-03
### Added
- [Issue 386](https://github.com/aza547/wow-recorder/issues/386) - Option to disable minimize to tray.
- [Issue 394](https://github.com/aza547/wow-recorder/issues/394) - Updates for Dragonflight season 2 content.

### Fixed
- [Issue 397](https://github.com/aza547/wow-recorder/issues/397) - Fix issue where scene preview may not position correctly.

## [3.11.0] - 2023-04-30
### Added
- [Issue 354](https://github.com/aza547/wow-recorder/issues/354) - Add a scene preview to the home page.
- [Issue 354](https://github.com/aza547/wow-recorder/issues/354) - Add a scene editor page.
- [Issue 46](https://github.com/aza547/wow-recorder/issues/46) - Add the ability to use a chat overlay.

### Changed
- Restyle some checkboxes in the settings as switches, for continuity. 

### Fixed
- [Issue 384](https://github.com/aza547/wow-recorder/issues/384) - Fix Balakar Khan encounter ID.
- [Issue 391](https://github.com/aza547/wow-recorder/issues/391) - Bump electron version to ^24.0.0 to fix Mexico timezone bug.

## [3.10.4] - 2023-04-26
### Added
- [Issue 381](https://github.com/aza547/wow-recorder/issues/381) - Add "bookmarked" as a filter option.

### Fixed
- [Issue 381](https://github.com/aza547/wow-recorder/issues/381) - Fix a bug where the search bar query isn't cleared.
- [Issue 383](https://github.com/aza547/wow-recorder/issues/383) - Remove some options from the installer that didn't work. 
- [Issue 382](https://github.com/aza547/wow-recorder/issues/383) - Fix a bug where toggling bookmark on a video could make it vanish from the UI.

## [3.10.3] - 2023-04-24
### Fixed
- [Issue 328](https://github.com/aza547/wow-recorder/issues/328) - Fix a bug where the installer didn't automatically install the Visual C++ Redistributable package from Microsoft.

## [3.10.2] - 2023-04-23
### Changed
- [Issue 370](https://github.com/aza547/wow-recorder/issues/370) - Show more than the most recent video on home page.
- [Issue 371](https://github.com/aza547/wow-recorder/issues/371) - Include Battleground names in the UI.
- [Issue 352](https://github.com/aza547/wow-recorder/issues/352) - Change the home page to be less fancy and more functional.
- [Issue 359](https://github.com/aza547/wow-recorder/issues/359) - Add lots of support querys to the filter bar.
- [Issue 366](https://github.com/aza547/wow-recorder/issues/366) - Delete button now has a confirmation prompt.

### Fixed
- [Issue 376](https://github.com/aza547/wow-recorder/issues/376) - Change seeking so clicking a video marker won't go to the start but to where the user clicked.

## [3.10.1] - 2023-04-11
### Fixed
- [Issue 373](https://github.com/aza547/wow-recorder/issues/373) - Fixed an issue where the Mythic+ UI didn't display correctly due to combatant bleed.
- [Issue 372](https://github.com/aza547/wow-recorder/issues/372) - Improve the help text next to the force stop button.

## [3.10.0] - 2023-04-10
### Added
- [Issue 358](https://github.com/aza547/wow-recorder/issues/358) - Option to set threshold for raid difficulty recordings.
- [Issue 177](https://github.com/aza547/wow-recorder/issues/177) - Allow picking a category when using the test button.
- [Issue 359](https://github.com/aza547/wow-recorder/issues/359) - Add a search bar for filtering videos.

### Changed
- [Issue 352](https://github.com/aza547/wow-recorder/issues/352) - Improvements to the home page aesthetics.
- [Issue 347](https://github.com/aza547/wow-recorder/issues/347) - Only overrun in raids on kills.

### Fixed
- [Issue 355](https://github.com/aza547/wow-recorder/issues/355) - Fixed an issue where swapping characters can confuse the parser.
- [Issue 355](https://github.com/aza547/wow-recorder/issues/355) - Fixed an issue where we were incorrectly marking abandoned M+ as completed.
- [Issue 356](https://github.com/aza547/wow-recorder/issues/356) - Fixed an issue where adding too many audio devices wasn't handled well.
- [Issue 365](https://github.com/aza547/wow-recorder/issues/365) - Fixed an issue where an unknown specID would crash the app.
- [Issue 367](https://github.com/aza547/wow-recorder/issues/367) - Fixed an issue where Mythic+ COMBATANT_INFO events weren't getting handled appropriately. 
- [Issue 368](https://github.com/aza547/wow-recorder/issues/368) - Fixed an issue where comps don't display correctly in some retail content.

## [3.9.0] - 2023-04-07
### Added
- [Issue 334](https://github.com/aza547/wow-recorder/issues/334) - Add JKL, arrows and space hotkeys to video player for seeking.

### Changed
- [Issue 352](https://github.com/aza547/wow-recorder/issues/352) - Improvements to the home page aesthetics.
- Adjusted M+ markers to be based on segment duration.
- Adjusted M+ marker mouseover tips to be boss names instead of just 'Boss'.

### Fixed
- [NO-ISSUE] Fixed a bug where the app would sometimes crash on selecting a category with no videos.
- [Issue 362](https://github.com/aza547/wow-recorder/issues/362) - Include the M+ keystone level in the GUI. 

## [3.8.0] - 2023-04-04
### Changed
- [Issue 352](https://github.com/aza547/wow-recorder/issues/352) - Totally redesign the user interface.
- [Issue 348](https://github.com/aza547/wow-recorder/issues/348) - Changed CSS for Seek Bar to make it taller.

### Fixed
- [Issue 350](https://github.com/aza547/wow-recorder/issues/350) - Fix a bug where videos could be cut wrongly after using the stop recording button.
- Corrected first boss name in Court of Stars.
- [Issue 144](https://github.com/aza547/wow-recorder/issues/144) - Hide markers for some categories/flavours.

## [3.7.0] - 2023-03-24
### Added
- [Issue 340](https://github.com/aza547/wow-recorder/issues/340) - Option to minimize on clicking quit button.
- [Issue 144](https://github.com/aza547/wow-recorder/issues/144) - Add video timeline markers for solo shuffle and mythic+.
- [NO-ISSUE](https://github.com/aza547/wow-recorder/issues/144) - Add 5120x1440 resolution.

### Changed
- [Issue 144](https://github.com/aza547/wow-recorder/issues/144) - Use the Video JS player for playback.

### Fixed
- [Issue 334](https://github.com/aza547/wow-recorder/issues/344) - Fix bitrate for AMD GPUs, signficantly improving video quality.
- [Issue 334](https://github.com/aza547/wow-recorder/issues/344) - Remove some unsupported encoders.

## [3.6.2] - 2023-03-12
### Changed
- [NO-ISSUE] Upgrade OSN from 0.23.59 to 0.23.71. 
### Fixed
- [Issue 287](https://github.com/aza547/wow-recorder/issues/287) - Fix some ugly icons to look better. 
- [Issue 325](https://github.com/aza547/wow-recorder/issues/325) - Fix the OBS process not closing correctly on quitting.
- [Issue 338](https://github.com/aza547/wow-recorder/issues/338) - Resolve a problem when upgrading the app wouldn't shutdown OBS. 

## [3.6.1] - 2023-03-08
### Fixed
- [Issue 332](https://github.com/aza547/wow-recorder/issues/332) - Disable hardware accelerated rendering of the app.
- [Issue 336](https://github.com/aza547/wow-recorder/issues/336) - Fix a bug where we sometimes didn't refresh the GUI after a video was recorded. 
- [Issue 337](https://github.com/aza547/wow-recorder/issues/337) - Fix a spammy log if there is an empty WoW log dir. 

## [3.6.0] - 2023-03-04
### Added
- [Issue 329](https://github.com/aza547/wow-recorder/issues/329) - Option to hide cursor. 
- [Issue 326](https://github.com/aza547/wow-recorder/issues/326) - Option to ignore M+ below a certain level.

### Fixed
- [Issue 323](https://github.com/aza547/wow-recorder/issues/329) - Fix bug where size monitor was deleting protected videos.

## [3.5.1] - 2023-02-07
### Fixed
- [Issue 321](https://github.com/aza547/wow-recorder/issues/321) - Fix so that bitrate settings are remembered after first recording.

## [3.5.0] - 2023-02-03
### Added
- [Issue 34](https://github.com/aza547/wow-recorder/issues/34) - Add unit test infrastructure.
- [Issue 312](https://github.com/aza547/wow-recorder/issues/312) - Add a bookmark icon for protected videos.

### Changed
- [Issue 272](https://github.com/aza547/wow-recorder/issues/272) - Revert request for elevated permissions preventing running on startup. 

### Fixed
- [Issue 293](https://github.com/aza547/wow-recorder/issues/293) - Fix a backend bug where reconfiguring would leak audio device references.
- [Issue 303](https://github.com/aza547/wow-recorder/issues/303) - Fix error handling so that we don't get a blank screen if something goes wrong.
- [Issue 291](https://github.com/aza547/wow-recorder/issues/291) - Improve activity and recorder logic to prevent classic double stop issue. 
- [Issue 314](https://github.com/aza547/wow-recorder/issues/314) - Make size monitor more async to avoid app lag on game ending.

## [3.4.0] - 2023-01-22
### Added
- [Issue 296](https://github.com/aza547/wow-recorder/issues/296) - Add Ulduar classic support.
- [Issue 300](https://github.com/aza547/wow-recorder/issues/300) - Add difficulty to raid file names.

### Fixed
- [Issue 285](https://github.com/aza547/wow-recorder/issues/285) - Fix bug that prevented retail recording of retail war games. 
- [Issue 288](https://github.com/aza547/wow-recorder/issues/288) - Fix bug that prevented changing the FPS setting.
- [Issue 275](https://github.com/aza547/wow-recorder/issues/275) - Increase retail log timeout for better handling of M+.
- [Issue 251](https://github.com/aza547/wow-recorder/issues/251) - Fix text overflow clipping in video selection buttons.
- [Issue 293](https://github.com/aza547/wow-recorder/issues/293) - Fix to prevent adding too many audio devices in the settings.
- [Issue 294](https://github.com/aza547/wow-recorder/issues/294) - Remove a bunch of encoders that don't work with WR. 

## [3.3.3] - 2023-01-14
### Fixed
- Fix a bug where we didn't respect the overrun.
- [Issue 279](https://github.com/aza547/wow-recorder/issues/279) - Improve signalling robustness.
- [Issue 276](https://github.com/aza547/wow-recorder/issues/276) - Reconfiguring settings doesn't result in a blank screen with game capture.
- [Issue 280](https://github.com/aza547/wow-recorder/issues/280) - Handle unplugged audio devices better in the config.

## [3.3.2] - 2023-01-08
### Fixed
- [Issue 273](https://github.com/aza547/wow-recorder/issues/273) - Fix a bug where raid resets could crash the app.
- [Issue 271](https://github.com/aza547/wow-recorder/issues/271) - Allow OBS more time to signal.
- [Issue 274](https://github.com/aza547/wow-recorder/issues/274) - Fix bug when sometimes an internal arena zone change would crash the app.

## [3.3.1] - 2023-01-02
### Fixed
- [NO-ISSUE]- Fix crass default resolution bug.

## [3.3.0] - 2023-01-01
### Added
- [Issue 245](https://github.com/aza547/wow-recorder/issues/245) - Ability to pick and chose any combination of audio devices to record.

### Changed
- Upgrade obs-studio-node to 0.23.59. 

### Fixed
- [Issue 264](https://github.com/aza547/wow-recorder/issues/264) - Attempt to fix some permissions problems on Windows 11.
- [Issue 223](https://github.com/aza547/wow-recorder/issues/223) - Make resolutions hardcoded so there can be no weird disappearing of options. 
- [Issue 256](https://github.com/aza547/wow-recorder/issues/256) - Fix bug where resolution was sometimes flipped. 
- [Issue 57](https://github.com/aza547/wow-recorder/issues/57) - Fix a bug preventing windows from sleeping with WR open. 

## [3.2.0] - 2022-12-23
### Added
- [Issue 247](https://github.com/aza547/wow-recorder/issues/247) - Better handling for Solo Shuffle.

### Fixed
- [Issue 257](https://github.com/aza547/wow-recorder/issues/257) - Improve right click menu responsiveness. 

## [3.1.2] - 2022-12-17
### Added
- [Issue 246](https://github.com/aza547/wow-recorder/issues/246) - Config check that storage path and buffer path are different.
- [Issue 282](https://github.com/aza547/wow-recorder/issues/282) - Added config toggle switch to force input audio to mono.

### Changed
- Autoplay videos on selection.
- Display errors in a neater manner with suggestions on how to get help.
- Improve clipping of classic arenas to skip waiting room.

### Fixed
- Fix a bug where closing wow didn't stop the recorder if mid activity.
- Fix a problem when saving videos to NFS mounts. 
- [Issue 187](https://github.com/aza547/wow-recorder/issues/187) - Add Dragonflight M+ timings.

## [3.1.1] - 2022-12-09
### Fixed
- [Issue 239](https://github.com/aza547/wow-recorder/issues/239) - Fix app crashing when WoW closes if both log paths (retail and classic) are not configured. 
- [Issue 238](https://github.com/aza547/wow-recorder/issues/238) - Don't crash on unrecognised video category, just don't record.
- Fix to log watching to make the UI more responsive.
- Fix Nokhun Proving Grounds image and shorten name.
- Update video poster to look better.

## [3.1.0] - 2022-12-03
### Added
- [Issue 187](https://github.com/aza547/wow-recorder/issues/187) - Added the new M+ dungeons and arena for Dragonflight S1.
- [Issue 237](https://github.com/aza547/wow-recorder/issues/237) - Show specifically what config is wrong when config is invalid. 

### Fixed
- [Issue 236](https://github.com/aza547/wow-recorder/issues/236) - Fix to ignore normal, heroic and m0 dungeon bosses, as well as unknown encounters.  

## [3.0.4] - 2022-11-27
### Fixed
- [Issue 235](https://github.com/aza547/wow-recorder/issues/235) - Fix a bug where abandoned M+ runs caused the app to crash. 
- [Issue 229](https://github.com/aza547/wow-recorder/issues/229) - Fix a bug where the test button didn't work without a retail log path configured.
- Fix a bug where closing WoW while in an activity could crash the app.

## [3.0.3] - 2022-11-24
### Fixed
- Fix a bug where overrun isn't working as intended. Broke this in 3.0.1.

## [3.0.2] - 2022-11-20
### Fixed
- Fix a bug where videos were sometimes cut to wrong sizes.
- Fix a bug where Evoker class color wasn't displayed in the UI. 

## [3.0.1] - 2022-11-14
### Changed
- [Issue 228](https://github.com/aza547/wow-recorder/issues/228) - Clip activities better by not assuming buffer time is end of video.

### Fixed
- [Issue 224](https://github.com/aza547/wow-recorder/issues/224) - Make settings window taller to avoid clipping content settings.
- [Issue 230](https://github.com/aza547/wow-recorder/issues/230) - Fix a bug where recordings after saving settings were broken. 

## [3.0.0] - 2022-11-12

### Added
- [Issue 50](https://github.com/aza547/wow-recorder/issues/50) - Classic arena and battleground support. 
- Functionality to have a good estimate at if a battleground is a win or loss.
- Spec detection for all categories that lacked it. 
- Initial Evoker class handling in preperation for Dragonflight.

### Changed
- [Issue 224](https://github.com/aza547/wow-recorder/issues/224) - Improve main window styling. Bbreaks backwards compatbility with previously recorded videos.

### Fixed
- [Issue 221](https://github.com/aza547/wow-recorder/issues/221) - Fix a bug where on some setups only a subsection of the game was recorded. 

## [2.10.2] - 2022-11-04
### Fixed
- [Issue 220](https://github.com/aza547/wow-recorder/issues/220) - Revert audio sources muting to fix black screen recording bug. 

## [2.10.1] - 2022-11-02
### Fixed
- [Issue 57](https://github.com/aza547/wow-recorder/issues/57) - Only enable audio sources when recording buffer to avoid Windows not being able to go into sleep mode.
- [Issue 218](https://github.com/aza547/wow-recorder/issues/218) - Fix solo shuffle on DF pre-patch.

## [2.10.0] - 2022-10-22
### Added
- [Issue 211](https://github.com/aza547/wow-recorder/issues/211) - Validate combat log paths to avoid mistakes.
- [Issue 2](https://github.com/aza547/wow-recorder/issues/2) - Add Game Capture mode.
- [Issue 207](https://github.com/aza547/wow-recorder/issues/207) - Suggest some bitrates in the settings help text.

### Fixed
- [Issue 168](https://github.com/aza547/wow-recorder/issues/168) - Fix player combatant not being saved properly when a recording is forcibly ended.
- [Issue 205](https://github.com/aza547/wow-recorder/issues/205) - Expose encoder in Advanced Settings.
- [Issue 206](https://github.com/aza547/wow-recorder/issues/206) - Bitrate label corrected say to Mbps. 
- [Issue 208](https://github.com/aza547/wow-recorder/issues/208) - Fix to Warsong Gulch image.
- [Issue 213](https://github.com/aza547/wow-recorder/issues/213) - Fix the application occasionally crashing when WoW is closed.

## [2.9.0] - 2022-10-11
### Added
- [Issue 50](https://github.com/aza547/wow-recorder/issues/50) - Add WOTLK classic raid support for Naxx, EOE, OS and VOA. 
- [Issue 191](https://github.com/aza547/wow-recorder/issues/191) - Recording FPS, output resolution, and video bit rate now adjustable in video settings.
- [Issue 187](https://github.com/aza547/wow-recorder/issues/187) - Added Vault of the Incarnates raid IDs. 
- [Issue 192](https://github.com/aza547/wow-recorder/issues/192) - Accept Beta, PTR and classic processes as reason to move to ready state. 

### Changed
- [Issue 194](https://github.com/aza547/wow-recorder/issues/194) - Change to variable bitrate recording. This will drastically reduce video sizes. 


### Fixed
- [Issue 194](https://github.com/aza547/wow-recorder/issues/194) - Cut videos in a queue and don't block the recorder.
- [Issue 193](https://github.com/aza547/wow-recorder/issues/193) - Add some guards so we don't start recording in an invalid state. 
- [Issue 199](https://github.com/aza547/wow-recorder/issues/199) - Fix a bug where clicking test button several times would do bad things. 

## [2.8.2] - 2022-10-02

### Added
- [Issue 184](https://github.com/aza547/wow-recorder/issues/184) - Option to start-up to the system tray.

### Fixed 
- [Issue 164](https://github.com/aza547/wow-recorder/issues/164) - Expose the settings help text in the UI.
- [Issue 178](https://github.com/aza547/wow-recorder/issues/178) - Fix bufferStoragePath defaulting to an empty string.
- [Issue 186](https://github.com/aza547/wow-recorder/issues/186) - Prevent running multiple copies of WR. 

## [2.8.1] - 2022-09-27
### Fixed
- [Issue 175](https://github.com/aza547/wow-recorder/issues/175) - Fix test button on non en-GB locales. 
- [Issue 176](https://github.com/aza547/wow-recorder/issues/176) - Fix app crashing when recording is force stopped. 
- [Issue 177](https://github.com/aza547/wow-recorder/issues/177) - Let test run regardless of 2v2 config setting.

## [2.8.0] - 2022-09-26
### Added
- [Issue 81](https://github.com/aza547/wow-recorder/issues/81) - Better monitor selection in settings UI.
- [Issue 52](https://github.com/aza547/wow-recorder/issues/52) - Video files are now named more human friendly.
- [Issue 134](https://github.com/aza547/wow-recorder/issues/134) - Only handle UNIT_DIED when a recording activity is in progress.
- [Issue 142](https://github.com/aza547/wow-recorder/issues/142) - Make it possible to stop recording by clicking the 'rec' icon.
- [Issue 166](https://github.com/aza547/wow-recorder/issues/166) - Remember the selected category across application restarts.
- [Issue 150](https://github.com/aza547/wow-recorder/issues/50) - Add infrastructure for future classic support.
- [Issue 168](https://github.com/aza547/wow-recorder/issues/168) - Add a timeout feature that will end a recording after 2 minutes of combatlog inactivity. 

### Changed
- [Issue 165](https://github.com/aza547/wow-recorder/issues/165) - Now loads videos asynchronously to improve application reponsiveness on start up with many videos.
- [Issue 164](https://github.com/aza547/wow-recorder/issues/164) - Entirely revamp the settings to be more responsive and modern. Will reset user settings.

### Fixed
- [Issue 124](https://github.com/aza547/wow-recorder/issues/234) - Make buffering dir configurable. This setting is optional and will sensibly default.
- [Issue 123](https://github.com/aza547/wow-recorder/issues/123) - More robust monitor selection.
- [Issue 128](https://github.com/aza547/wow-recorder/issues/128) - Guard against multiple recording buffer restarts.
- [Issue 130](https://github.com/aza547/wow-recorder/issues/130) - Fix invalid default audio input/output device.
- [Issue 139](https://github.com/aza547/wow-recorder/issues/139) - Give OBS longer to recover, but crash the app if it doesn't signal.
- [Issue 155](https://github.com/aza547/wow-recorder/issues/155) - Fix periodic lag spike every 1 second while using app. 
- [Issue 167](https://github.com/aza547/wow-recorder/issues/167) - Fix Iron Docks M+ timer. 
- [Issue 133](https://github.com/aza547/wow-recorder/pull/133) - Fix bug that audio device would sometimes record when set to none. 

## [2.7.0] - 2022-09-19
### Added
- [Issue 47](https://github.com/aza547/wow-recorder/issues/48) - Add Mythic+ recording support.
- [Issue 74](https://github.com/aza547/wow-recorder/issues/74) - Added version check from github releases page.
- [Issue 99](https://github.com/aza547/wow-recorder/issues/99) - Remember video sound settings when changing videos.
- [Issue 107](https://github.com/aza547/wow-recorder/issues/107) - Add a config setting for minimum raid duration, to avoid saving boss resets. 
- [Issue 17](https://github.com/aza547/wow-recorder/issues/17) - Allow the selection of input/output audio devices for recording in settings.

### Changed
- [Issue 66](https://github.com/aza547/wow-recorder/issues/66) - Store buffer recordings in a better location. 

### Fixed
- [Issue 96](https://github.com/aza547/wow-recorder/issues/96) - Fixed windows resolution scaling resulting in OBS Resolutions not being set properly.
- [Issue 78](https://github.com/aza547/wow-recorder/issues/78) - Gracefully fail if a video can't be deleted, rather than giving an uncaught exception error.
- [Issue 75](https://github.com/aza547/wow-recorder/issues/75) - Fix to size monitor blocking saving of videos.
- [Issue 86](https://github.com/aza547/wow-recorder/issues/86) - Fix various event listener leaks.
- [Issue 112](https://github.com/aza547/wow-recorder/issues/112) - Crash the app if OBS gets into a bad state. 

## [2.6.1] - 2022-09-05
### Fixed
- [Issue 70](https://github.com/aza547/wow-recorder/issues/70) - Double clicking test button no longer breaks the test.
- [Issue 77](https://github.com/aza547/wow-recorder/issues/77) - Don't expect hyphen in WoWCombatLog.txt. 
- [Issue 82](https://github.com/aza547/wow-recorder/issues/82) - Don't fall over if a 5v5 wargame recording is made.
- Update various NPM packages to resolve various dependabot security issues.

## [2.6.0] - 2022-08-29
### Added
- [Issue 50](https://github.com/aza547/wow-recorder/issues/50) - Add some plumbing for future when we support classic.
- [Issue 2](https://github.com/aza547/wow-recorder/issues/2) - Add a monitor selection config option. Defaults to first monitor.
- [Issue 9](https://github.com/aza547/wow-recorder/issues/9) - Add a test button to the GUI. 

### Changed
- Assert that OBS behaves as expected or crash the app, previously we would just continue and get into god knows what error states.  
- No longer require the application to be restarted on a config change.
- Take OSN `0.22.10`, previously was on `0.10.10`.

### Fixed
- Rename window from "Arena Recorder" to "Warcraft Recorder". 
- [Issue 23](https://github.com/aza547/wow-recorder/issues/23) - Fix clean-up buffer issue on app close. 
- [Issue 64](https://github.com/aza547/wow-recorder/issues/64), [Issue 60](https://github.com/aza547/wow-recorder/issues/60) - Overhaul async logic causing problems. 
- [Issue 54](https://github.com/aza547/wow-recorder/issues/54) - Fix to stop recording when leaving arena games with /afk. 
- [Issue 23](https://github.com/aza547/wow-recorder/issues/23) - Fix bug where app would fail to start if there were no logs in the WoW logs directory. 
- [Issue 69](https://github.com/aza547/wow-recorder/issues/69) - Fix cleanup buffer JS error. 

## [2.5.2] - 2022-08-29
### Fixed
- Fix issue where ZONE_CHANGE can crash the app.

## [2.5.1] - 2022-08-29
### Fixed
- Fix ID for Sun King's Salvation encounter.
- Fix resolution hardcoded regression. 
- Fix issue where raid encounters don't save the result correctly if quickly followed by a zone change. 

## [2.5.0] - 2022-08-29
### Added
- [Issue 29](https://github.com/aza547/wow-recorder/issues/29) - Add all shadowlands raid encounters.
- [Issue 44](https://github.com/aza547/wow-recorder/issues/44) - Auto-stop recording if WoW is closed. 
- [Issue 26](https://github.com/aza547/wow-recorder/issues/26) - Buffer recording to always capture the beginning of games/encounters. 
- Add a button to open the application log path for debugging. 
- Add a link to Discord in the application.
- Small improvements improvements to tests.

### Fixed
- Clean-up handling of images, it was really messy.

## [2.4.1] - 2022-08-20
### Fixed
- Fix BG recording that was regressed in 2.4.0. 
- Fix Warsong Gulch zone ID.

## [2.4.0] - 2022-08-20
### Added
- Write more useful information to metadata files, including player name and spec. Thanks again to ericlytle for the contribution. 
- [Issue 19](https://github.com/aza547/wow-recorder/issues/19) - Display spec and name on arena and raid videos. 
- MMR hover text for arenas.

### Changed
- Remove hardcoded aspect ratio of application only appropriate for 1080p recordings. 

### Fixed
- [Issue 40](https://github.com/aza547/wow-recorder/issues/40) - Fix to AMD AMF encoder. 
- [Issue 42](https://github.com/aza547/wow-recorder/issues/42) - Fix to Deepwind Gorge button image.
- [Issue 42](https://github.com/aza547/wow-recorder/issues/42) - Fix issue where internal BG zone changes stop the recording.

## [2.3.0] - 2022-08-14
### Added
- Resources directory and better test scripts, although they still suck.
- [Issue 10](https://github.com/aza547/wow-recorder/issues/10) - Add logging infrastructure. 
- [Issue 33](https://github.com/aza547/wow-recorder/issues/33) - Add tray icon and menu. Make minimizing now hide in system tray.
- [Issue 32](https://github.com/aza547/wow-recorder/issues/32) - Add setting to run on start-up. 
- [Issue 6](https://github.com/aza547/wow-recorder/issues/6) - Battlegrounds is now a supported category.

### Changed
- Record at 60 FPS instead of 30. 

### Fixed
- Clean-up of react UI code. 

## [2.2.0] - 2022-08-07
### Added
- [Issue 28](https://github.com/aza547/wow-recorder/issues/28) - Add open file in system explorer option when right clicking videos.
- [Issue 28](https://github.com/aza547/wow-recorder/issues/28) - Add delete video option when right clicking videos.
- [Issue 27](https://github.com/aza547/wow-recorder/issues/27) - Add save video option when right clicking videos.

### Changed
- [Issue 37](https://github.com/aza547/wow-recorder/issues/37) - Remove bitrate cap, drastically increasing recording quality (and file size). Probably should make this configurable in the future. 

### Fixed
- [Issue 22](https://github.com/aza547/wow-recorder/issues/22) - Make app less fragile to missing metadata files. 

## [2.1.0] - 2022-08-05
### Added
- Add some color to outcome indicator. 

### Changed

### Fixed
- [Issue 5](https://github.com/aza547/wow-recorder/issues/5) - Fix arena win/loss indicator. Thanks to ericlytle for the code contribution. 

## [2.0.1] - 2022-07-31

### Fixed
- Fix minimize button.
- [Issue 21](https://github.com/aza547/wow-recorder/issues/21) - Handle people /afking out of content gracefully by stopping recording on ZONE_CHANGE for most categories.

## [2.0.0] - 2022-07-07
### Added
- Backdrops for SOFO raid bosses.

### Changed
- Use libobs for recording.
  - Removal of the python code for screen recording.
  - Removal of ffmpeg binary for screen capture. 
- Refactor of most internal logic.
- Disable BG/Mythic+ modes in the GUI for now. 

### Fixed

## [1.0.3] - 2022-07-03
### Added
- Better logs for GPU detection.

### Changed
- Move output.log to a fixed relative location. 

### Fixed
- Fix for AMD hardware encoding.

## [1.0.2] - 2022-06-28
### Changed
- Rename python.log to ffmpeg.log.
- Use hardware encoding on NVIDIA or AMD GPUs.
- Change app icon so not using the electron default. 

### Fixed
- Fix size monitor so it actually works. 

## [1.0.1] - 2022-06-26
### Fixed
- Fixed up README and CHANGELOG. 
- Remove some hardcoded paths.
- Fix bug that recorder doesn't start on a dir without logs in it.
- Create required directories in storage path if they don't exist. 
- Stop/start recorder process on config change.
- Add some extremely basic console logs for python recorder controller. 

## [1.0.0] - 2022-06-21
### Added
- Initial drop of project. 
