# Room Forty addon changelog

Addon-only releases (`addon-v<version>`, built by **Actions › Addon Release**). Toolkit releases include the newest addon too; their notes are in `CHANGELOG.md`.

To release the addon on its own:
1. One PR bumps the version in all six `.toc` files (`RoomForty`, `RoomForty_Auras`, `RoomForty_Loot`, `RoomForty_QoL`, `RoomForty_Reminders`, `RoomForty_Timers`) and `RF.VERSION` in `RoomForty/Init.lua`, runs `node tools/addon/build-manifest.mjs`, and adds a section below. Raise `## X-RoomForty-MinToolkit` in `RoomForty.toc` when the addon needs a newer Toolkit (for example a new `Data.lua` field).
2. Merge it, then run **Actions › Addon Release** on `main`. It goes live at once: Toolkits 1.9.194+ check at startup and every 30 minutes, install it, and tell the raider to `/reload` (or restart WoW when files were added or removed).

A bad release can't be pulled back: release a higher version with the fix or the previous code.

## [0.2.15] - 2027-01-02
Comes with Toolkit 1.9.203. **Restart WoW once:** there are new files.
### Added
- **Pace (`/tk` > Fight counters), off until you switch it on:** the boss's health against the same second of our last kill, or our best pull. Only for fights with one boss. `/tk pace test` shows it on any enemy, `/tk pace` lists the pulls it uses.
- **Auras for healers (`/tk` > Auras), off until you switch them on:** a glow on the raid frame of everyone with a debuff you can dispel, and a list with the debuffs of the raid. When the game hides names in a fight, everyone keeps their glow.
- **Guild pictures:** with Auras on, the debuffs officers picked show an icon, a bar, big text, a ring or a glow on raid frames. Hide is yours only and stays. Each kind has its place in **Move on screen**.
- Two new fonts: **Outfit**, the new default, and **Urbanist**. A font you picked yourself stays.
### Changed
- **The windows look better:** buttons fit their text, switches are round, nothing shines through, and text in the timeline, loot and boss windows is one size bigger.
- With "Highlight the last 3 seconds" off, nothing turns red or amber, in any style.
### Fixed
- **Loot:** a leader who is saved to a boss is warned, and raiders on this version wait for the leader before they pass. What was held back in the raid waits for the raid and never goes to a party. Only one officer rolls when the leader's name doesn't load.
- **In a fight:** less work in the background, and no tooltips from Blizzard's hidden timeline.
- The Adventure Guide keeps the raid and boss you had open.

## [0.2.14] - 2026-12-31
Comes with Toolkit 1.9.202. **Restart WoW once:** there are new files.
### Added
- **Auras (`/tk` > Auras), off until you switch it on:** debuffs on me, debuffs on my co-tank (for tanks in a raid) and my defensives, as icons or bars. Place them with **Move on screen**. A look you change in a fight waits until the fight is over.
- **Guild sounds:** with Auras on, the debuffs officers picked play a sound. The list on the Auras page has Play and Mute for each; a mute is yours only and stays.
- **Ready for patch 12.2:** not called out of date on patch day, and boss timers keep their icons.
### Changed
- **A ready check sends every changed plan of this week,** the loaded boss's first, so the next boss's first pull has the right plan too. Whoever joined late gets the loaded boss's plan at the next ready check.
- **The raid leader picks the next boss for everyone:** after `/tk boss`, a ready check or `/tk push` moves the whole raid to that boss's note and pre-pull lines. Another officer's plan no longer changes it.
### Fixed
- **Flex Mythic raids (Kith'ix)** count as Mythic: plans, your own edits, boss timers, the combat log and loot rolls work there. For loot, the leader and the raiders need this version.
- `/tk` stays open and says why when a button can't open its window. The bags button works right after a promotion, and Escape closes the window on top first.
- Half-typed text is dropped when the profile switches, not saved to the other profile.

## [0.2.13] - 2026-12-30
**Restart WoW once:** there are new files. Until then the icons in `/tk` are blank or green and `/tk loot bags` isn't known.
### Added
- **A new `/tk` window.** Every page is in the menu all the time and nothing folds or jumps, with an icon, a plain name and "Off" beside what is off. Your settings stay as they are; search also finds them by their old names.
- **Overview:** the main switches, this week's plan with your number of reminders, a test and the timeline.
- **Version check is a page** (`/tk ver`): whoever needs something is on top, and it says what.
- **Move on screen** (`/tk move`) replaces Preview and Unlock: everything we show in a fight, as a sample you can drag, with its size and look. Done or Escape brings you back to `/tk` if you came from there.
- **The Reminders page shows a preview** that changes with your settings.
- **`/tk loot bags`** (loot council, with lead or assist): lists the drops in your bags you can still trade, and one click asks the raid about them. For a split night, or a drop that was missed. Also a button on the Loot council page.

## [0.2.12] - 2026-12-30
A `/reload` is enough after 0.2.10. **Turn RCLootCouncil off:** both at once would roll on the same drops.
### Changed
- **Our loot council is on for everyone.** On a raid drop in Normal, Heroic or Mythic, the loot leader's addon rolls for the guild, yours passes at once so there is nothing to click, and a window asks what you want. `/tk loot off` turns it off for you; then you press Pass yourself. `/tk loot test` shows it with made-up loot.
- **Leading loot?** Don't do it on a character already saved to the boss: you may get no roll, while everyone else passes. Hand over loot first.
- **You're asked about armor you can't wear too,** with Tmog and Pass. The council can award a drop to anyone in the raid.
- **Awards are said in raid chat:** who gets what, never your answer or note. Whoever awards can turn it off with **Say Awards in Raid Chat** (`/tk`, Loot).
- **Trading:** everything a raider won goes into one trade, up to 6 items, also what they win while it is open.
- **`/tk loot open`** brings back the loot window: the council's, or yours to answer in.
- **Pugs are left alone:** the leader's addon only rolls when more than half of the raid is in the guild. `/tk loot` says whether it does.
- The loot leader is told at a ready check, and by `/tk loot`, while RCLootCouncil is still on.

## [0.2.11] - 2026-12-29
A `/reload` is enough after 0.2.10.
### Changed
- **Our sounds have short names:** the sound first, then `-Toolkit`, in gold in every list, so nothing is cut off. Typing "toolkit" shows only ours. Sounds picked under the old names keep playing in our addon; in other addons (WeakAuras, for example) pick them again.
- **Sound lists open wider.**

## [0.2.10] - 2026-12-29
Comes with Toolkit 1.9.201. **Restart WoW once:** there are new files, and the new sounds come from the Toolkit.
### Added
- **Recorded countdown** with a sound at zero (**Sound at Zero** changes it or turns it off), **Callout Voice** to use the Toolkit voice for callouts, and 175 alert sounds in every sound list. Without the sound files everything sounds as before.
- **Boss timers, off until `/tk timers on`:** bars, big text for the last seconds and boss warnings. Move them with `/tk unlock`. `/tk timers bosses` sets bar, big text, message, color, sounds, countdown and name for each ability, also for a boss we never pulled. With BigWigs or DBM loaded, Blizzard's own timers stay as they are.
- **Timer lengths are noted** in raid boss pulls, so the server can learn which ability a timer is. Numbers only, no names. `/tk timers check` shows how many timers were known.
- **Phases without BigWigs or DBM:** reminders can follow a phase the server has learned.
- **Combat Log page** (`/tk`, QoL): on by itself in Heroic and Mythic raids, with a list to tick other raids, dungeons, delves and PvP.
- **`/pull` and `/break`**, unless BigWigs, DBM or another addon has them, and optional victory and wipe sounds.
### Changed
- Settings with several choices are a list you tick, and it stays open while you do.

## [0.2.9] - 2026-12-28
Comes with Toolkit 1.9.200. A `/reload` is enough after 0.2.8.
### Added
- **`/tk timeline` shows how long a boss ability lasts:** a lighter bar after the cast, a line for each tick when you zoom in, and the length in the tooltip. Real bosses need the guild server on 1.9.200; `/tk timeline test` shows it right away (Shard Storm).

## [0.2.8] - 2026-12-27
**Restart WoW once:** the fonts are new files. Needs Toolkit 1.9.199, like 0.2.7.
### Added
- **The addon is called Toolkit now, and `/tk` opens it.** `/rf` still works, and your settings stay.
- **Sixteen fonts,** with two settings instead of one: On-Screen Font for reminders and Window Font for the windows. The list shows each name in its own font. A font you had picked stays on both.
- **Simulate at 1x, 2x, 5x or 10x** in `/tk timeline`, also while it runs. The voice speaks up to 2x and countdown numbers only at 1x; sound files always play.
### Changed
- **Loot windows stay open on trash,** and your answer reaches the council right away. They hide during a boss pull and come back after it.
- **One Audio section** in the reminder editor: sound, voice, words, how early it plays and the countdown, with a sentence that says what you will hear.
- **One "My reminders" section** in the timeline, for your lines from the plan and the ones you added.
- **Windows can be dragged off the screen:** settings, timeline, version check and paste. Opening them again or a `/reload` brings them back.
- When combat starts while you type in one of our text boxes, your keys go back to the game.
### Fixed
- A loot test left open no longer pops up after a `/reload`.

## [0.2.7] - 2026-12-27
**Restart WoW once:** there is a new file. Needs Toolkit 1.9.199, like 0.2.6.
### Added
- **`/rf timeline` can be resized:** drag the bottom-right corner. The size is remembered; double-click the corner for the usual one.
- **Search in long lists:** type part of a name to find a sound, in the timeline's editor and in `/rf`. Enter takes the first match.
- **`/rf timeline test`:** a made-up fight to try the timeline, its editor and Simulate on. Changes there are gone after `/reload` and never touch your real reminders.
### Changed
- **Spoken countdowns are off** unless a line has a countdown of its own. "Count Down Every Reminder" in `/rf` turns them on for all. The numbers on screen and the warning sound (if you picked one) stay as they were.

## [0.2.6] - 2026-12-27
Comes with Toolkit 1.9.199 and needs it. **Restart WoW once:** there are new folders.
### Added
- **`/rf timeline`:** view, edit and simulate the plan and your own reminders. Undo with Ctrl+Z, hide or mute a line, reset it to the plan, pick spells from your spellbook and items from your bags, choose color, style, voice, countdown, sound and glow.
- **Big Text + Icon** is a new reminder style and the new default.
- **Raid-wide settings:** plan lines play with the look and sound an officer gave them. You can turn off a sound or a glow for yourself.
- **Loot council, off by default:** `/rf loot test` to look at it alone, `/rf loot on` to use it. `/rf ver` shows who can pass by themselves.
- **Boss timers, off by default:** groundwork without bars yet. Keep BigWigs or DBM.
- **Auto-repair, battle res tracker, combat timer** in `/rf`, off by default.
### Fixed
- Reminders after an intermission play in the right phase, and go on after a `/reload` in the middle of a fight.
- Plan pushes arrive whole, and a pull timer goes ahead of them. A push from last week no longer beats this week's plan.
- Auto-accept no longer declines the invite it accepted. Whispered addon messages from strangers are ignored, and a leader's message is only taken from the real leader.
- Muted boss dialogue comes back when you leave a fight early. `/rf test` stops when combat starts.
- Two warnings at almost the same moment play the warning sound once.
- Less work in combat for features that are switched off.

## [0.2.5] - 2026-12-22
A `/reload` is enough.
### Fixed
- **Moved reminders:** one from before the pull no longer jumps to 0:00 when you move it, and a phase reminder can't slip in front of its phase.
- **Pasted notes:** moving, renaming or hiding a plan reminder no longer brings its pasted copy back, and the two never play together.
- **Bosses without a plan:** your own reminders and a pasted note now both play. Before, the note could switch your own off.
- **Raid note:** reminders for a phase the saved log never reached are listed at their real time instead of near the start.
- `/rf boss` also lists bosses that only have your own reminders.

## [0.2.4] - 2026-12-21
It adds a new texture, so **restart WoW** once instead of a `/reload`.
### Added
- **Every test can be stopped:** `/rf test` and `/rf qol test` stop with Escape, the new Stop bar, `cancel`, or by running the command again. The voice stops too.
- **Escape closes `/rf preview` and `/rf unlock`** instead of opening the game menu.
- **`/rf personal test cancel`** takes back exactly what the test changed.
### Changed
- **Circle reminders** are now a thin ring that empties clockwise, with the icon, name and time above it. New circles stack downwards; a direction you picked yourself is kept.
### Fixed
- Auto-invite's "Guild Members Only" and auto-accept now recognize your guildmates.
- Consumable drop notices are no longer cut off.

## [0.2.3] - 2026-12-21
Shipped inside Toolkit 1.9.195. It adds a new file, so **restart WoW** once instead of a `/reload`.
### Added
- **Your personal edits follow you:** pasted notes and muted, hidden or retimed reminders sync through the Toolkit and come back after a reinstall or on another PC. Needs Toolkit 1.9.195 and an updated guild server; without them, edits stay on this PC as before.
- **`/rf personal`** lists your edits, `/rf personal test` makes two sample edits, and `/rf personal clear <encounter ID>` clears one boss.

## [0.2.2] - 2026-12-20
First addon-only release. It adds a new addon folder, so **restart WoW** once instead of a `/reload`.
### Added
- **Room Forty QoL** (new module, **Settings › QoL**):
  - **Auto-invite:** whisper a keyword (default `inv`) to the raid leader or an assist to get an invite. Off by default. It can be limited to guild members, and it turns a full party into a raid.
  - **Auto-accept guild invites:** joins a group when a guildmate invites you, out of combat and outside LFG. Off by default.
  - **Auto-promote:** when you lead a raid, officers at or above a guild rank you pick, and any names you list, get raid assist. Off by default.
  - **Consumable drop notices:** a banner (and optional voice) when someone drops a Soulwell, a feast, a cauldron or a repair bot. Covers Midnight and The War Within. `/rf qol test` shows a sample.
  - **Spell IDs in tooltips:** spell, aura and item IDs at the bottom of tooltips.
### Fixed
- Pressing Escape in a settings text box now cancels the edit instead of saving it.

## [0.2.1] - 2026-12-18
Shipped inside Toolkit 1.9.194. A `/reload` is enough.
### Added
- **Warning Style:** before each of your reminders, hear the spoken countdown (default) or one sound at the warning time. Choose it in **Settings › Core › Audio & Muter** (Warning Style, Warning Sound). Sounds come from WoW or from BigWigs, DBM and media packs.
### Fixed
- No more "Font not set" Lua errors from `/rf preview`, Big Text reminders or the settings sidebar.
- Reminders that reach their warning at the same moment play the warning sound once, not stacked.

## [0.2.0] - 2026-12-16
Shipped inside Toolkit 1.9.193.
